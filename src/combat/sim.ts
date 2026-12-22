import { Matrix4, Quaternion, Vector3 } from 'three';
import { ATTACKS, COMBAT, LAST_ERA, PLAYER_POS, PLAYER_SCALE, STEP, type Attack } from '../config';
import * as T from './poses';
import { Cape, DIM, J, makeJoints, P, POSE_SIZE, solveRig, type Pose } from './rig';

export type BossState = 'idle' | 'attack' | 'recoil' | 'fall' | 'finish' | 'dead';
export type PlayerState = 'guard' | 'parry' | 'whiff' | 'riposte' | 'cut' | 'hurt' | 'down' | 'finish';

export interface SimEvents {
  cue(attack: Attack): void;
  swing(): void;
  parry(attack: Attack, contact: Vector3): void;
  whiff(): void;
  hurt(): void;
  down(): void;
  /** A cut landed: 0-2 is the combo step. A guarded boss turns it aside. */
  cut(step: number, clean: boolean, at: Vector3): void;
  slash(): void;
  /** Beaten in this year, with more years to go. */
  defeat(at: Vector3): void;
  finisher(): void;
  finishHit(at: Vector3): void;
  victory(): void;
}

/** Where blades meet for each attack, in world space. */
export const CONTACT: Record<Attack, Vector3> = {
  sweep: new Vector3(-0.3, 1.7, 3.95),
  slam: new Vector3(0.0, 1.95, 3.95),
  lunge: new Vector3(-0.15, 1.75, 3.95),
};

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), a | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Joint matrices for one actor, kept for the last two steps so rendering can interpolate. */
export class Actor {
  readonly now = makeJoints();
  readonly before = makeJoints();
  readonly shown = makeJoints();

  interpolate(alpha: number): void {
    for (let i = 0; i < this.now.length; i++) {
      const a = this.before[i].elements, b = this.now[i].elements, o = this.shown[i].elements;
      for (let k = 0; k < 16; k++) o[k] = a[k] + (b[k] - a[k]) * alpha;
    }
  }
}

/** Demo cues on the wall clock: an attack to start (always parried), or a cut to throw. */
export interface ScriptStep { at: number; attack?: Attack }

/** Owns combat and the master pose. Nothing outside this class moves a fighter. */
export class Sim {
  readonly boss = new Actor();
  readonly player = new Actor();
  time = 0;
  bossState: BossState = 'idle';
  playerState: PlayerState = 'guard';
  attack: Attack = 'sweep';
  bossT = 0;
  playerT = 0;
  freeze = 0;
  playerHits: number = COMBAT.playerHits;
  era = 0;
  hp: number = COMBAT.bossHealth[0];
  /** 0..1: how far the player has dashed in to strike. */
  reach = 0;
  score = 0;
  combo = 0;
  won = false;
  /** Attacks are held back while something else (scrubbing, the demo hero shot) owns the scene. */
  suspended = false;
  hero = false;
  /** 0..1 brightness of the attack tell. */
  glint = 0;
  /** 0..1 white-hot flash through the boss after a parry. */
  flash = 0;
  finishGlow = 0;
  readonly tip = new Vector3();

  private armed = false;
  private struck = false;
  private swung = false;
  private gap: number = COMBAT.firstGap;
  private last: Attack | null = null;
  private repeat = 0;
  private rand = rng(1986);
  private script: ScriptStep[] | null = null;
  private scriptAt = 0;
  private autoParry = false;
  private queuedParry = false;
  private queuedCut = false;
  cutStep = 0;
  private landed = false;
  private flinch = 0;
  /** Counts every step, including hit-stop, so the demo stays on the beat. */
  private clock = 0;
  /** Where the last cut landed. */
  readonly contact = new Vector3();

  private readonly bossPose: Pose = new Float32Array(POSE_SIZE);
  private readonly bossFrom: Pose = new Float32Array(POSE_SIZE);
  private readonly playerPose: Pose = new Float32Array(POSE_SIZE);
  private readonly playerFrom: Pose = new Float32Array(POSE_SIZE);
  private readonly live: Pose = new Float32Array(POSE_SIZE);
  private readonly bossCape = new Cape(5, DIM.capeSeg, 0.78, new Vector3(0, 0.72, -0.62));
  private readonly scarf = new Cape(2, 0.66, 0.24, new Vector3(0, 0.92, -0.66));
  private readonly playerRoot = new Matrix4();
  readonly playerAt = new Vector3();
  private readonly playerJoints = makeJoints();

  constructor(private readonly on: SimEvents) {
    this.reset();
  }

  reset(script: ScriptStep[] | null = null, era = 0): void {
    this.time = this.clock = this.reach = this.flinch = this.cutStep = 0;
    this.bossState = 'idle';
    this.playerState = 'guard';
    this.bossT = this.playerT = this.freeze = 0;
    this.playerHits = COMBAT.playerHits;
    this.score = this.combo = 0;
    this.era = era;
    this.hp = COMBAT.bossHealth[era];
    this.won = this.armed = this.struck = this.swung = false;
    this.suspended = this.hero = this.queuedParry = this.queuedCut = this.landed = false;
    this.glint = this.flash = this.finishGlow = 0;
    this.gap = COMBAT.firstGap;
    this.last = null;
    this.repeat = 0;
    this.rand = rng(1986);
    this.script = script;
    this.scriptAt = 0;
    this.autoParry = script !== null;
    this.bossPose.set(T.BOSS.idle);
    this.bossFrom.set(T.BOSS.idle);
    this.playerPose.set(T.PLAYER.guard);
    this.playerFrom.set(T.PLAYER.guard);
    this.playerAt.set(...PLAYER_POS);
    this.bossCape.reset();
    this.scarf.reset();
    this.solve();
    for (const actor of [this.boss, this.player])
      actor.now.forEach((m, i) => actor.before[i].copy(m));
  }

  /** 0..1 of this year's health. */
  get bossHealth(): number {
    if (this.won || this.bossState === 'finish' || this.bossState === 'dead') return 0;
    return Math.max(0, this.hp / COMBAT.bossHealth[this.era]);
  }

  /** Off balance after a parry: cuts do full damage. */
  get open(): boolean {
    return this.bossState === 'recoil' && this.bossT < COMBAT.open;
  }

  get over(): boolean {
    return this.playerState === 'down' || this.won;
  }

  setEra(era: number): void {
    if (era === this.era) return;
    // Every year is a fresh fight for both sides.
    this.era = era;
    this.hp = COMBAT.bossHealth[era];
    if (this.playerState !== 'down') this.playerHits = COMBAT.playerHits;
  }

  endScript(): void {
    this.script = null;
    this.autoParry = false;
    this.hero = false;
    this.gap = 0.9;
    this.bossT = 0;
  }

  pressParry(): void {
    if (this.over || this.bossState === 'finish' || this.suspended || this.script) return;
    // Presses made in hit-stop wait for control to return.
    if (this.freeze > 0) {
      this.queuedParry = true;
      return;
    }
    // A landed cut can be dropped for a parry, so pressing the attack is never a trap.
    if (this.bossState === 'recoil' || this.bossState === 'fall' || !(this.playerState === 'guard' || (this.playerState === 'cut' && this.landed))) return;
    this.queuedCut = false;
    const toImpact = this.bossState === 'attack' ? COMBAT.windup[this.attack] - this.bossT : Infinity;
    const clean = !this.struck && toImpact <= COMBAT.parryEarly + 1e-6 && toImpact >= -COMBAT.parryLate - 1e-6;
    this.setPlayer(clean ? 'parry' : 'whiff');
    if (clean) this.armed = true;
    else {
      this.combo = 0;
      this.on.whiff();
    }
  }

  pressAttack(): void {
    if (this.over || this.bossState === 'finish' || this.suspended || this.script) return;
    if (this.freeze > 0 || !this.canCut) {
      this.queuedCut = this.playerState !== 'hurt' && this.playerState !== 'whiff';
      return;
    }
    this.startCut();
  }

  private get canCut(): boolean {
    return this.playerState === 'guard' || this.playerState === 'riposte' || (this.playerState === 'cut' && this.playerT >= COMBAT.cutChain);
  }

  private startCut(): void {
    this.cutStep = this.playerState === 'cut' ? (this.cutStep + 1) % 3 : 0;
    this.queuedCut = this.landed = false;
    this.setPlayer('cut');
    this.on.slash();
  }

  private land(): void {
    this.landed = true;
    const clean = this.open, heavy = this.cutStep === 2;
    this.contact.set([0.25, -0.2, 0.05][this.cutStep], heavy ? 1.8 : 2.1, 2.05);
    const hurt = this.script ? COMBAT.bossHealth[this.era] / 2 : clean ? COMBAT.cuts[this.cutStep] : this.bossState === 'fall' ? 0 : COMBAT.chip;
    this.hp = Math.max(0, this.hp - hurt);
    if (clean) {
      this.score += 100 * (this.cutStep + 1);
      this.flinch = heavy ? 1.4 : 1;
      this.flash = Math.max(this.flash, 0.45);
    }
    this.freeze = clean ? COMBAT.cutStop * (heavy ? 1.6 : 1) : 0;
    this.on.cut(this.cutStep, clean, this.contact);
    if (this.hp > 0 || this.bossState === 'fall') return;
    this.score += 5000;
    this.flash = 1;
    this.flinch = 0;
    this.freeze = COMBAT.fallStop;
    this.glint = 0;
    this.queuedCut = this.queuedParry = false;
    if (this.era === LAST_ERA) {
      this.struck = false;
      this.setBoss('finish');
      this.setPlayer('finish');
      this.on.finisher();
    } else {
      this.setBoss('fall');
      this.on.defeat(this.contact);
    }
  }

  step(): void {
    this.clock += STEP;
    this.flash = Math.max(0, this.flash - STEP * 3.2);
    for (const actor of [this.boss, this.player])
      for (let i = 0; i < actor.now.length; i++) actor.before[i].copy(actor.now[i]);
    if (this.freeze > 0) {
      this.freeze -= STEP;
      return;
    }
    this.time += STEP;
    this.bossT += STEP;
    this.playerT += STEP;
    this.stepBoss();
    this.stepPlayer();
    this.solve();
  }

  private setBoss(state: BossState): void {
    this.bossFrom.set(this.bossPose);
    this.bossState = state;
    this.bossT = 0;
  }

  private setPlayer(state: PlayerState): void {
    this.playerFrom.set(this.playerPose);
    this.playerState = state;
    this.playerT = 0;
  }

  private begin(attack: Attack): void {
    this.attack = attack;
    this.repeat = attack === this.last ? this.repeat + 1 : 0;
    this.last = attack;
    this.armed = this.struck = this.swung = false;
    this.setBoss('attack');
    this.on.cue(attack);
  }

  private pick(): Attack {
    let a = ATTACKS[Math.floor(this.rand() * 3)];
    if (a === this.last && this.repeat >= 1) a = ATTACKS[(ATTACKS.indexOf(a) + 1) % 3];
    return a;
  }

  private stepBoss(): void {
    const t = this.bossT;
    if (this.script && this.bossState !== 'attack' && this.scriptAt < this.script.length && this.clock >= this.script[this.scriptAt].at - 1e-6) {
      const { attack } = this.script[this.scriptAt++];
      if (attack) {
        this.begin(attack);
        return;
      }
      this.startCut();
    }
    switch (this.bossState) {
      case 'idle':
        this.glint = Math.max(0, this.glint - STEP * 5);
        T.sample(this.bossFrom, [this.idleKey()], t, this.bossPose);
        if (!this.script && !this.suspended && !this.over && t >= this.gap) this.begin(this.pick());
        break;
      case 'attack': {
        const hit = COMBAT.windup[this.attack];
        T.sample(this.bossFrom, T.BOSS_ATTACK[this.attack], t, this.bossPose);
        // The tell pops on at once, settles, then peaks as the swing starts.
        const pop = Math.max(0, 1 - Math.abs(t - 0.1) / 0.1);
        this.glint = t < hit ? Math.min(1, 0.45 * Math.min(1, t / 0.12) + pop * 0.55 + Math.max(0, 1 - (hit - t) / 0.2) * 0.5) : Math.max(0, this.glint - STEP * 6);
        if (!this.swung && t >= hit - 0.17) {
          this.swung = true;
          this.on.swing();
        }
        if (this.autoParry && !this.armed && t >= hit - 0.06) {
          this.armed = true;
          this.setPlayer('parry');
        }
        if (this.armed && !this.struck && t >= hit - 1e-6) {
          this.resolveParry();
          break;
        }
        if (!this.struck && t > hit + COMBAT.parryLate + STEP) {
          this.struck = true;
          if (!this.over && !this.suspended) this.damage();
        }
        if (t >= T.ATTACK_END[this.attack]) this.rest();
        break;
      }
      case 'recoil':
        this.glint = 0;
        T.sample(this.bossFrom, T.BOSS_RECOIL[this.attack], t, this.bossPose);
        if (t >= COMBAT.recoil) this.rest();
        break;
      case 'fall':
        this.glint = 0;
        T.sample(this.bossFrom, T.BOSS_FALL, t, this.bossPose);
        if (t >= T.FALL_END) {
          this.rest();
          this.gap = 0.6;
        }
        break;
      case 'finish':
        this.glint = 0;
        T.sample(this.bossFrom, T.BOSS_FINISH, t, this.bossPose);
        this.finishGlow = t < T.FINISH_STRIKE ? Math.min(1, t / 0.7) * 0.6 : Math.max(0, 2.6 - (t - T.FINISH_STRIKE) * 2.0);
        if (!this.struck && t >= T.FINISH_STRIKE) {
          this.struck = true;
          this.freeze = 0.16;
          this.flash = 1;
          this.on.finishHit(new Vector3().setFromMatrixPosition(this.boss.now[J.chest]).add(new Vector3(0, 0.3, 0.6)));
        }
        if (t >= 3.0) {
          this.won = true;
          this.setBoss('dead');
          this.on.victory();
        }
        break;
      case 'dead':
        this.finishGlow = 0;
        break;
    }
  }

  private rest(): void {
    this.setBoss('idle');
    this.gap = COMBAT.gap[0] + this.rand() * (COMBAT.gap[1] - COMBAT.gap[0]);
  }

  private readonly idleKeyValue: T.Key = { t: 0.5, pose: T.BOSS.idle, ease: 'io' };
  private idleKey(): T.Key {
    this.idleKeyValue.pose = this.hero ? T.BOSS.hero : T.BOSS.idle;
    this.idleKeyValue.t = this.hero ? 1.1 : 0.5;
    return this.idleKeyValue;
  }

  private resolveParry(): void {
    this.struck = true;
    this.freeze = COMBAT.hitStop;
    this.flash = 1;
    this.combo++;
    this.score += 1000 * this.combo;
    const contact = CONTACT[this.attack];
    this.setBoss('recoil');
    this.setPlayer('riposte');
    this.on.parry(this.attack, contact);
  }

  private damage(): void {
    this.playerHits--;
    this.queuedCut = this.queuedParry = false;
    this.combo = 0;
    if (this.playerHits <= 0) {
      this.setPlayer('down');
      this.on.down();
    } else {
      this.setPlayer('hurt');
      this.on.hurt();
    }
  }

  private stepPlayer(): void {
    const t = this.playerT, from = this.playerFrom, out = this.playerPose;
    let done = false;
    // Dash in for the cut, spring back out as soon as it is over.
    const inside = this.playerState === 'cut' && t < 0.34;
    this.reach += ((inside ? 1 : 0) - this.reach) * (1 - Math.exp(-STEP * (inside ? 26 : 9)));
    this.playerAt.set(PLAYER_POS[0], 0, PLAYER_POS[2] - REACH * this.reach);
    switch (this.playerState) {
      case 'guard':
        T.sample(from, [GUARD_KEY], t, out);
        break;
      case 'parry':
        T.sample(from, T.PLAYER_PARRY[this.attack], t, out);
        done = t > COMBAT.parryEarly + COMBAT.whiff && !this.armed;
        break;
      case 'whiff':
        T.sample(from, T.PLAYER_PARRY.none, t, out);
        done = t >= COMBAT.whiff;
        break;
      case 'riposte':
        T.sample(from, T.PLAYER_RIPOSTE, t, out);
        done = t >= 0.9;
        break;
      case 'cut':
        T.sample(from, T.PLAYER_CUTS[this.cutStep], t, out);
        if (!this.landed && t >= COMBAT.cutAt - 1e-6) this.land();
        if (this.playerState !== 'cut') return;
        done = t >= COMBAT.cutEnd;
        break;
      case 'hurt':
        T.sample(from, T.PLAYER_HURT, t, out);
        done = t >= 0.62;
        break;
      case 'down':
        T.sample(from, T.PLAYER_DOWN, t, out);
        break;
      case 'finish': {
        T.sample(from, T.PLAYER_FINISH, t, out);
        const run = smooth((t - 0.75) / 0.6), back = smooth((t - 1.75) / 0.55);
        this.playerAt.set(PLAYER_POS[0], 1.55 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.8) / 1.12))) * (t < 1.92 ? 1 : 0), PLAYER_POS[2] - REACH * this.reach - 3.05 * run + 2.4 * back);
        break;
      }
    }
    if (done) this.setPlayer('guard');
    if (this.queuedParry && (this.playerState === 'guard' || this.playerState === 'cut')) {
      this.queuedParry = false;
      this.pressParry();
    }
    if (this.queuedCut && this.canCut) this.startCut();
  }

  private solve(): void {
    const t = this.time;
    // Breathing and weight shift ride on top of whatever the state machine asks for.
    const p = this.live;
    p.set(this.bossPose);
    const calm = this.bossState === 'idle' ? 1 : this.bossState === 'dead' ? 0.15 : 0.35;
    const b = Math.sin(t * 2.1) * calm, w = Math.sin(t * 1.05 + 0.6) * calm;
    p[P.hip] += w * 0.09;
    p[P.hip + 1] += b * 0.045;
    p[P.spPitch] += b * 0.05;
    p[P.hdPitch] -= b * 0.03;
    p[P.hdYaw] += w * 0.06;
    p[P.handR + 1] += b * 0.09;
    p[P.handL + 1] += b * 0.07;
    this.flinch *= Math.exp(-STEP * 9);
    p[P.spPitch] -= this.flinch * 0.32;
    p[P.spYaw] += this.flinch * (this.cutStep === 1 ? 0.3 : -0.3);
    p[P.hip + 2] -= this.flinch * 0.22;
    p[P.hdPitch] -= this.flinch * 0.25;
    solveRig(p, this.boss.now);
    this.bossCape.step(this.boss.now, t, STEP);
    this.tip.set(0, 4.3, 0).applyMatrix4(this.boss.now[J.blade]);

    p.set(this.playerPose);
    const c = this.playerState === 'guard' ? 1 : 0.25;
    p[P.hip + 1] += Math.sin(t * 3.1) * 0.05 * c;
    p[P.handR + 1] += Math.sin(t * 3.1 - 0.5) * 0.07 * c;
    p[P.spYaw] += Math.sin(t * 1.3) * 0.04 * c;
    solveRig(p, this.playerJoints);
    this.scarf.step(this.playerJoints, t + 5, STEP);
    this.playerRoot.makeRotationFromQuaternion(HALF_TURN).scale(SCALE).setPosition(this.playerAt);
    for (let i = 0; i < this.playerJoints.length; i++) this.player.now[i].multiplyMatrices(this.playerRoot, this.playerJoints[i]);
  }
}

/** How far the dash carries the player toward the boss. */
const REACH = 2.15;
const HALF_TURN = new Quaternion(0, 1, 0, 0);
const SCALE = new Vector3(PLAYER_SCALE, PLAYER_SCALE, PLAYER_SCALE);
const GUARD_KEY: T.Key = { t: 0.35, pose: T.PLAYER.guard, ease: 'io' };
const smooth = (x: number) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };
