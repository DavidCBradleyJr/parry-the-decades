import { Color, Vector2, Vector3 } from 'three';
import type { AudioEngine } from './audio/engine';
import { BOSS_HEIGHT, type BossModel, type ClipName } from './boss/model';
import { CameraRig } from './camera/rig';
import { CONTACT, Sim, type ScriptStep } from './combat/sim';
import { COMBAT, GLINT, LAST_ERA, MORPH, STEP, TOUCH, type Attack } from './config';
import type { HudState } from './hud/hud';
import type { Frame } from './render/frame';
import { Wave, waveCurve } from './transition/shockwave';

type Queued = { kind: 'advance' } | { kind: 'era'; era: number } | { kind: 'scrub' };

/** Each year takes two seconds: a parry on the off-beat, a cut, and the killing cut on the half-note at 2, 4, 6 and 8 seconds. */
const DEMO: ScriptStep[] = (['sweep', 'slam', 'lunge', 'sweep'] as const).flatMap((attack, i) => {
  const kill = 2 * (i + 1);
  return [{ attack, at: kill - 0.5 - COMBAT.windup[attack] }, { at: kill - 0.375 }, { at: kill - COMBAT.cutAt - STEP }];
});
export const DEMO_LENGTH = 12;

/** Ties combat, the shockwave, the camera and audio together on one fixed clock. */
export class Game {
  readonly sim: Sim;
  readonly wave = new Wave();
  readonly rig = new CameraRig();
  era = 0;
  cinema = false;
  hud = true;
  demo = false;
  demoT = 0;
  scrub = false;
  /** 0..4 across the five eras while scrubbing. */
  scrubValue = 0;
  private settle: number | null = null;
  private readonly queue: Queued[] = [];
  private fx = 0;
  private acc = 0;
  private yearT = -1;
  /** What the outgoing HUD keeps showing while the wave wipes it away. */
  private leftHealth = 1;
  private readonly center = CONTACT.sweep.clone();
  private readonly frame: Frame;
  private readonly hudState: HudState;
  onMorph: ((from: number, to: number) => void) | null = null;
  onMorphEnd: (() => void) | null = null;

  constructor(private readonly audio: AudioEngine, private readonly model: BossModel | null) {
    const sfx = () => (this.wave.active ? this.wave.to : this.era);
    this.sim = new Sim({
      cue: (a) => audio.hit(a, sfx()),
      swing: () => audio.hit('swing', sfx()),
      whiff: () => audio.hit('whiff', sfx()),
      hurt: () => {
        audio.hit('hurt', sfx());
        this.rig.jolt(0.22);
        this.frame.hurt = 1;
      },
      down: () => {
        audio.hit('hurt', sfx());
        this.rig.jolt(0.34);
        this.frame.hurt = 1;
      },
      parry: (attack, contact) => this.parried(attack, contact),
      slash: () => {
        this.frame.slashAge = 0;
        this.frame.slashStep = this.sim.cutStep;
        audio.hit('swing', sfx(), 0, 0.7);
      },
      cut: (step, clean, at) => {
        this.burst(at, step === 1 ? CUT_BACK : CUT_ACROSS, clean ? 0.75 : 0.3);
        this.frame.impact = clean ? 0.55 : 0.2;
        this.rig.punch(clean ? (step === 2 ? 0.55 : 0.32) : 0.1);
        if (clean) audio.hit('hit', sfx(), 0, step === 2 ? 1.2 : 0.9);
        else audio.hit('clang', sfx(), 0, 0.3);
      },
      defeat: (at) => this.defeated(at),
      finisher: () => {
        this.rig.cut('finish', 2.6);
        this.rig.punch(1);
        this.burst(this.sim.contact, UP, 1.2);
        this.audio.parry(LAST_ERA);
        this.center.copy(this.sim.contact);
        this.startWave(LAST_ERA, LAST_ERA);
      },
      finishHit: (at) => {
        this.burst(at, new Vector3(0, 0.35, 0.85), 1.7);
        this.rig.punch(1.4);
        this.audio.parry(LAST_ERA, true);
        this.center.copy(at);
        this.startWave(LAST_ERA, LAST_ERA);
      },
      victory: () => {},
    });
    this.frame = {
      time: 0, fx: 0, camera: this.rig.camera, boss: this.sim.boss.shown, player: this.sim.player.shown, tip: this.sim.tip, glint: 0, glintColor: new Color(), flash: 0, finishGlow: 0,
      bossHealth: 1, open: 0, playerHits: 5, hurt: 0, slashAge: 9, slashStep: 0, slashAt: this.sim.playerAt, sparkAt: new Vector3(0, 1.8, 4), sparkDir: new Vector3(0, 0.6, 0.4), sparkAge: 99, sparkSeed: 0, sparkPower: 1, impact: 0, hud: true,
    };
    this.hudState = { score: 0, combo: 0, boss: 1, call: 'PARRY', hits: 5, hitsMax: COMBAT.playerHits, prompt: 0, attack: 'sweep', message: '', hint: '', year: -1, yearFor: MORPH.yearFor, time: 0, hurt: 0 };
  }

  // ------------------------------------------------------------ input

  parry(): void {
    if (this.ready()) this.sim.pressParry();
  }

  attack(): void {
    if (this.ready()) this.sim.pressAttack();
  }

  /** False when the press only skips past the demo or an end screen. */
  private ready(): boolean {
    if (this.demo) {
      if (this.demoT >= DEMO_LENGTH - STEP) this.endDemo();
      return false;
    }
    if (!this.sim.over) return true;
    if (this.sim.won ? this.sim.bossT > 0.8 : this.sim.playerT > 0.9) this.sim.won ? this.restart() : this.reset(null, this.wave.active ? this.wave.to : this.era);
    return false;
  }

  /** Jump through the shockwave. Presses made during a morph line up behind it. */
  jump(era: number): void {
    this.endDemo();
    if (this.scrub) {
      this.settle = era;
      return;
    }
    if (this.queue.length < 8) this.queue.push({ kind: 'era', era });
    this.drain();
  }

  nudge(by: number): void {
    let from = this.scrub ? Math.round(this.settle ?? this.scrubValue) : this.wave.active ? this.wave.to : this.era;
    for (const q of this.queue) from = q.kind === 'era' ? q.era : q.kind === 'advance' ? Math.min(LAST_ERA, from + 1) : from;
    const to = Math.min(LAST_ERA, Math.max(0, from + by));
    if (to !== from) this.jump(to);
  }

  toggleScrub(): void {
    this.endDemo();
    if (this.scrub) {
      this.settle = Math.round(this.scrubValue);
      return;
    }
    if (this.wave.active && !this.wave.pulse) {
      this.queue.push({ kind: 'scrub' });
      return;
    }
    this.scrub = true;
    this.wave.t = 1;
    this.settle = null;
    this.scrubValue = this.era;
    this.center.copy(CONTACT.sweep);
    this.sim.suspended = true;
  }

  setScrub(v: number): void {
    if (!this.scrub) return;
    this.settle = null;
    this.scrubValue = Math.min(LAST_ERA, Math.max(0, v));
  }

  toggleCinema(): void {
    this.cinema = !this.cinema;
    this.rig.cut(this.cinema ? 'cinema' : this.demo && this.demoT > 8.9 ? 'hero' : 'play', 2.2);
  }

  restart(): void {
    this.reset(null);
  }

  playDemo(): void {
    this.cinema = false;
    this.reset(DEMO);
    this.demo = true;
  }

  private reset(script: ScriptStep[] | null, era = 0): void {
    this.sim.reset(script, era);
    this.wave.t = 1;
    this.onMorphEnd?.();
    this.queue.length = 0;
    this.era = era;
    this.scrub = this.demo = false;
    this.settle = null;
    this.demoT = this.fx = this.acc = 0;
    this.yearT = -1;
    this.rig.reset();
    if (this.cinema) this.rig.cut('cinema', 60);
    const f = this.frame;
    f.sparkAge = 99;
    f.slashAge = 9;
    f.sparkSeed = f.impact = f.hurt = 0;
    this.audio.mix(era, era, 1);
    this.audio.restart();
  }

  private endDemo(): void {
    if (!this.demo) return;
    this.demo = false;
    this.sim.endScript();
    this.rig.cut(this.cinema ? 'cinema' : 'play', 2.4);
  }

  // ------------------------------------------------------------ morphs

  private startWave(from: number, to: number): void {
    this.leftHealth = this.sim.bossHealth;
    this.wave.start(from, to);
    if (from !== to) {
      this.sim.setEra(to);
      this.yearT = 0;
      this.onMorph?.(from, to);
    }
  }

  private drain(): void {
    while (this.queue.length && (!this.wave.active || this.wave.pulse) && !this.scrub) {
      const q = this.queue.shift()!;
      if (q.kind === 'scrub') this.toggleScrub();
      else {
        const to = q.kind === 'era' ? q.era : Math.min(LAST_ERA, this.era + 1);
        if (to === this.era) continue;
        if (q.kind === 'era') {
          this.center.copy(CONTACT.sweep);
          this.burst(this.center, UP, 0.8);
          this.rig.punch(0.6);
          this.audio.parry(to);
        }
        this.startWave(this.era, to);
      }
    }
  }

  /** Sparks from one point. */
  private burst(at: Vector3, dir: Vector3, power: number): void {
    const f = this.frame;
    f.sparkAt.copy(at);
    f.sparkDir.copy(dir);
    f.sparkAge = 0;
    f.sparkSeed += 1;
    f.sparkPower = power;
    f.impact = 1;
  }

  /** Turns the blow aside and opens him up. The ring of force bends the picture but the year holds. */
  private parried(attack: Attack, contact: Vector3): void {
    this.burst(contact, SPARK[attack], 1);
    this.rig.punch(1);
    this.audio.parry(this.wave.active ? this.wave.to : this.era);
    if (this.wave.active && !this.wave.pulse) return;
    this.center.copy(contact);
    this.startWave(this.era, this.era);
  }

  /** The killing cut breaks him out of this year and into the next. */
  private defeated(at: Vector3): void {
    this.burst(at, UP, 1.5);
    this.rig.punch(1.2);
    const base = this.wave.active ? this.wave.to : this.era, to = Math.min(LAST_ERA, base + 1);
    this.audio.parry(to);
    this.audio.hit('finish', to, 0.05, 0.55);
    if (this.wave.active && !this.wave.pulse) {
      this.queue.push({ kind: 'advance' });
      return;
    }
    this.center.copy(at);
    this.startWave(this.era, to);
  }

  // ------------------------------------------------------------ clock

  /** Advances by real time in fixed steps and returns the interpolation factor for rendering. */
  advance(seconds: number): number {
    this.acc += Math.min(seconds, 0.1);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.step();
    }
    return this.acc / STEP;
  }

  step(): void {
    this.fx += STEP;
    this.sim.step();
    this.rig.follow = this.sim.reach;
    this.rig.step(STEP);
    const f = this.frame;
    f.sparkAge += STEP;
    if (this.sim.freeze <= 0) f.slashAge += STEP;
    f.impact = Math.max(0, f.impact - STEP * 2.2);
    f.hurt = Math.max(0, f.hurt - STEP * 2);
    if (this.yearT >= 0 && (this.yearT += STEP) > MORPH.yearFrom + MORPH.yearFor) this.yearT = -1;
    if (this.wave.step(STEP)) {
      this.era = this.wave.to;
      if (!this.wave.pulse) this.onMorphEnd?.();
      this.drain();
    }
    if (this.scrub && this.settle !== null) {
      const d = this.settle - this.scrubValue, s = STEP * 3.2;
      if (Math.abs(d) <= s) {
        this.scrubValue = this.era = this.settle;
        this.scrub = this.sim.suspended = false;
        this.settle = null;
        this.sim.setEra(this.era);
        this.drain();
      } else this.scrubValue += Math.sign(d) * s;
    }
    if (this.demo) {
      this.demoT += STEP;
      if (this.demoT > 8.3) this.sim.hero = true;
      if (this.demoT > 8.9 && !this.cinema) this.rig.cut('hero', 1.9);
    }
  }

  // ------------------------------------------------------------ what to draw

  /** Which one or two eras are visible, and how far the wipe has travelled. */
  mix(out: { from: number; to: number; k: number; wave: boolean; energy: number }): void {
    if (this.scrub) {
      const from = Math.min(LAST_ERA - 1, Math.floor(this.scrubValue)), k = this.scrubValue - from;
      out.wave = k > 0.0005 && k < 0.9995;
      out.from = k >= 0.9995 ? from + 1 : from;
      out.to = k <= 0.0005 ? from : from + 1;
      out.k = k;
      out.energy = Math.min(1, k * 12, (1 - k) * 12);
    } else if (this.wave.active) {
      out.wave = true;
      out.from = this.wave.from;
      out.to = this.wave.to;
      out.k = waveCurve(this.wave.t);
      out.energy = this.wave.pulse ? (1 - this.wave.t) ** 1.2 : 1;
    } else {
      out.wave = false;
      out.from = out.to = this.era;
      out.k = 1;
      out.energy = 0;
    }
    this.audio.mix(out.from, out.to, out.from === out.to ? 1 : out.k);
  }

  snapshot(alpha: number, aspect: number): Frame {
    const f = this.frame, s = this.sim;
    s.boss.interpolate(s.freeze > 0 ? 1 : alpha);
    s.player.interpolate(s.freeze > 0 ? 1 : alpha);
    this.rig.apply(alpha, aspect);
    f.time = s.time;
    f.fx = this.fx;
    f.glint = s.glint;
    f.glintColor.setRGB(...GLINT[s.attack]);
    f.flash = s.flash;
    f.finishGlow = s.finishGlow;
    f.bossHealth = s.bossHealth;
    f.open = s.open && !s.hero ? 1 : 0;
    f.playerHits = s.playerHits;
    f.hud = this.hud;
    if (this.model) {
      this.cueModel(this.model);
      // A clip-driven model swings its own blade, so its tell flares at the helm instead.
      if (this.model.hasClips) f.tip.set(0, BOSS_HEIGHT * 0.78, 0.8);
    }
    return f;
  }

  private cueModel(m: BossModel): void {
    const s = this.sim;
    let clip: ClipName = 'idle', time = s.time, impact = 0;
    if (s.bossState === 'attack') {
      clip = s.attack;
      time = s.bossT;
      impact = COMBAT.windup[s.attack];
    } else if (s.bossState === 'recoil') {
      clip = 'stagger';
      time = s.bossT;
    } else if (s.bossState === 'finish') {
      clip = s.bossT < 1.4 ? 'stagger' : 'death';
      time = s.bossT < 1.4 ? s.bossT : s.bossT - 1.4;
    } else if (s.bossState === 'dead') {
      clip = 'death';
      time = 1.6 + s.bossT;
    }
    m.cue.clip = clip;
    m.cue.time = time;
    m.cue.impact = impact;
  }

  hudFor(incoming: boolean): HudState {
    const h = this.hudState, s = this.sim;
    h.score = s.score;
    h.combo = s.combo;
    const morph = this.wave.active && !this.wave.pulse;
    // The year being wiped away keeps its beaten bar; the next one fills as it arrives.
    h.boss = this.scrub ? 1 : morph && !incoming ? this.leftHealth : morph ? Math.min(s.bossHealth, this.wave.t * 1.6) : s.bossHealth;
    h.hits = s.playerHits;
    h.attack = s.attack;
    const hit = COMBAT.windup[s.attack];
    h.prompt = s.bossState === 'attack' && s.bossT < hit ? Math.min(1, Math.max(0, (s.bossT - (hit - 0.36)) / 0.2)) : 0;
    h.call = 'PARRY';
    if (s.open && !this.demo) {
      h.call = 'ATTACK';
      h.prompt = Math.min(1, Math.max(0, s.bossT * 6)) * Math.min(1, (COMBAT.open - s.bossT) * 6);
    }
    h.message = s.won ? 'VICTORY' : s.playerState === 'down' ? 'DEFEATED' : '';
    if (h.message) h.hint = s.won ? (TOUCH ? 'TAP TO PLAY AGAIN' : 'R - PLAY AGAIN') : TOUCH ? 'TAP TO RETRY' : 'SPACE - RETRY';
    else h.hint = !TOUCH && !this.demo && !this.scrub && s.time < 6 && this.era === 0 && !morph ? 'SPACE PARRY   CLICK ATTACK' : '';
    h.year = this.yearT >= MORPH.yearFrom && incoming ? this.yearT - MORPH.yearFrom : -1;
    h.time = this.fx;
    h.hurt = this.frame.hurt;
    return h;
  }

  /** The parry contact point on screen, 0..1 with y up. */
  project(out: Vector2): Vector2 {
    v.copy(this.center).project(this.rig.camera);
    return out.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5);
  }
}

const v = new Vector3();
const UP = new Vector3(0, 0.9, 0.2);
/** Sparks leave along the deflected blade: across, up, or back over the player's shoulder. */
const CUT_ACROSS = new Vector3(0.8, 0.35, 0.6), CUT_BACK = new Vector3(-0.8, 0.4, 0.6);
const SPARK = { sweep: new Vector3(0.95, 0.45, 0.35), slam: new Vector3(0, 0.95, 0.35), lunge: new Vector3(-0.7, 0.55, 0.6) };
