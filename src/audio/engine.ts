import { ERA_COUNT } from '../config';
import { ERA_SOUND, SFX, type Sfx } from './eras';
import { LOOP } from './score';
import { Voice } from './synth';

const RATE = 48000;
const TAIL = 4;

const CRUSHER = `
class Crusher extends AudioWorkletProcessor {
  constructor(){ super(); this.phase=1; this.hold=[0,0]; }
  process(inputs,outputs){
    const a=inputs[0],b=outputs[0]; if(!a.length)return true;
    const step=11025*1.5/sampleRate,levels=48;
    for(let i=0;i<b[0].length;i++){
      this.phase+=step;
      const take=this.phase>=1; if(take)this.phase-=1;
      for(let c=0;c<b.length;c++){ if(take)this.hold[c]=Math.round((a[c]||a[0])[i]*levels)/levels; b[c][i]=this.hold[c]; }
    }
    return true;
  }
}
registerProcessor('crusher',Crusher);`;

/** Renders the shared score once per era. The stems loop sample-locked, so changing instruments cannot shift time. */
async function renderMusic(era: number): Promise<AudioBuffer> {
  const c = new OfflineAudioContext(2, Math.ceil((LOOP + TAIL) * RATE), RATE);
  ERA_SOUND[era].music(new Voice(c, c.destination));
  const full = await c.startRendering();
  const n = Math.round(LOOP * RATE), out = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: RATE });
  let sum = 0, peak = 0;
  for (let ch = 0; ch < 2; ch++) {
    const src = full.getChannelData(ch), dst = out.getChannelData(ch);
    dst.set(src.subarray(0, n));
    // Notes ringing past the loop point wrap onto its start.
    for (let i = n; i < src.length; i++) dst[i - n] += src[i];
    // Match loudness on what small speakers can play, or the sub-heavy eras would sound quiet.
    let low = 0;
    for (let i = 0; i < n; i++) {
      low += (dst[i] - low) * 0.02;
      sum += (dst[i] - low) ** 2;
      peak = Math.max(peak, Math.abs(dst[i]));
    }
  }
  scale(out, Math.min(0.105 / Math.sqrt(sum / (2 * n)), 0.92 / peak));
  return out;
}

async function renderSfx(era: number, name: Sfx): Promise<AudioBuffer> {
  const c = new OfflineAudioContext(2, RATE * 5, RATE);
  ERA_SOUND[era].sfx(new Voice(c, c.destination), name);
  const full = await c.startRendering();
  const l = full.getChannelData(0), r = full.getChannelData(1);
  let end = 0, peak = 1e-4;
  for (let i = 0; i < l.length; i++) {
    const m = Math.max(Math.abs(l[i]), Math.abs(r[i]));
    peak = Math.max(peak, m);
    if (m > 0.0008) end = i;
  }
  const out = new AudioBuffer({ length: end + 1, numberOfChannels: 2, sampleRate: RATE });
  out.copyToChannel(l.subarray(0, end + 1), 0);
  out.copyToChannel(r.subarray(0, end + 1), 1);
  scale(out, LEVEL[name] / peak);
  return out;
}
const LEVEL: Record<Sfx, number> = { sweep: 0.42, slam: 0.5, lunge: 0.4, swing: 0.34, clang: 0.9, hit: 0.6, boom: 0.62, hurt: 0.7, whiff: 0.25, finish: 0.95 };

function scale(b: AudioBuffer, k: number): void {
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < d.length; i++) d[i] *= k;
  }
}

/** One transport, five warm buses. All of them always play; the shockwave only moves their gains. */
export class AudioEngine {
  private music: AudioBuffer[] = [];
  private sfx: Record<Sfx, AudioBuffer>[] = [];
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private duck!: GainNode;
  private readonly bus: GainNode[] = [];
  private readonly sfxIn: AudioNode[] = [];
  private playing: { node: AudioBufferSourceNode; gain: GainNode }[] = [];
  private from = 0;
  private to = 0;
  private k = 1;
  private origin = 0;
  muted = false;

  /** Safe before any user gesture: offline contexts are not subject to autoplay rules. */
  async prepare(): Promise<void> {
    const eras = Array.from({ length: ERA_COUNT }, (_, i) => i);
    this.music = await Promise.all(eras.map(renderMusic));
    this.sfx = await Promise.all(eras.map(async (e) => Object.fromEntries(await Promise.all(SFX.map(async (n) => [n, await renderSfx(e, n)] as const))) as Record<Sfx, AudioBuffer>));
  }

  get running(): boolean {
    return this.ctx !== null;
  }

  /** Called from the first input. */
  start(): void {
    // iOS only unlocks sound when a finger lifts, and pauses it for calls and alarms, so later touches retry.
    if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume();
    if (this.ctx || !this.music.length) return;
    // Without this, an iPhone's silent switch mutes the game.
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    const glue = c.createDynamicsCompressor();
    glue.threshold.value = -10;
    glue.ratio.value = 5;
    glue.attack.value = 0.003;
    glue.release.value = 0.16;
    this.master.connect(glue).connect(c.destination);
    this.duck = c.createGain();
    this.duck.connect(this.master);
    for (let i = 0; i < ERA_COUNT; i++) {
      const g = c.createGain();
      g.gain.value = i === this.to ? 1 : 0;
      g.connect(this.duck);
      this.bus.push(g);
      this.sfxIn.push(this.master);
    }
    this.installCrusher(c).catch((e: unknown) => console.warn('1996 bitcrusher is unavailable, playing it clean:', e));
    this.restart();
    void c.resume();
  }

  /** The 1996 music and hits run through a real sample-hold and bit reducer. */
  private async installCrusher(c: AudioContext): Promise<void> {
    if (!c.audioWorklet) return;
    const url = URL.createObjectURL(new Blob([CRUSHER], { type: 'text/javascript' }));
    try {
      await c.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const make = (to: AudioNode) => {
      const n = new AudioWorkletNode(c, 'crusher', { outputChannelCount: [2] });
      n.connect(to);
      return n;
    };
    this.bus[1].disconnect();
    this.bus[1].connect(make(this.duck));
    this.sfxIn[1] = make(this.master);
  }

  /** Restarts all five stems together from bar one. */
  restart(): void {
    const c = this.ctx;
    if (!c) return;
    const at = c.currentTime + 0.03;
    for (const p of this.playing) {
      p.gain.gain.setTargetAtTime(0, c.currentTime, 0.008);
      p.node.stop(c.currentTime + 0.06);
    }
    this.playing = this.music.map((buffer, i) => {
      const node = c.createBufferSource(), gain = c.createGain();
      node.buffer = buffer;
      node.loop = true;
      node.connect(gain).connect(this.bus[i]);
      node.start(at);
      return { node, gain };
    });
    this.origin = at;
  }

  /** Bars and beats since the last restart; independent of era. */
  get position(): number {
    return this.ctx ? Math.max(0, this.ctx.currentTime - this.origin) : 0;
  }

  /** Crossfades between two buses with equal power; `k` follows the shockwave radius. */
  mix(from: number, to: number, k: number): void {
    if (from === this.from && to === this.to && k === this.k) return;
    this.from = from;
    this.to = to;
    this.k = k;
    const c = this.ctx;
    if (!c) return;
    for (let i = 0; i < ERA_COUNT; i++) {
      const g = from === to ? (i === to ? 1 : 0) : i === to ? Math.sin((k * Math.PI) / 2) : i === from ? Math.cos((k * Math.PI) / 2) : 0;
      this.bus[i].gain.setTargetAtTime(g, c.currentTime, 0.012);
    }
  }

  hit(name: Sfx, era: number, delay = 0, level = 1): void {
    const c = this.ctx;
    if (!c) return;
    const n = c.createBufferSource(), g = c.createGain();
    n.buffer = this.sfx[era][name];
    g.gain.value = level;
    n.connect(g).connect(this.sfxIn[era]);
    n.start(c.currentTime + delay);
  }

  /** Pulls the music down, then lands the clang in the era the parry just opened. */
  parry(era: number, big = false): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime, d = this.duck.gain;
    d.cancelScheduledValues(t);
    d.setTargetAtTime(0.08, t, 0.007);
    d.setTargetAtTime(1, t + (big ? 0.7 : 0.26), big ? 0.5 : 0.24);
    this.hit(big ? 'finish' : 'clang', era, 0.03);
    this.hit('boom', era, 0.05, 0.8);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.015);
  }

  setAsleep(asleep: boolean): void {
    if (this.ctx) void (asleep ? this.ctx.suspend() : this.ctx.resume());
  }
}
