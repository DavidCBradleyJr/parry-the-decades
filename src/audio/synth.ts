/** Small helpers over Web Audio nodes. Everything runs inside an OfflineAudioContext at boot. */
export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

let seed = 7;
const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

export function noiseBuffer(c: BaseAudioContext): AudioBuffer {
  let b = noiseCache.get(c);
  if (!b) {
    b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = rand();
    noiseCache.set(c, b);
  }
  return b;
}

export interface Env { a?: number; d: number; s?: number; r?: number; hold?: number }

export class Voice {
  constructor(readonly c: BaseAudioContext, readonly out: AudioNode) {}

  gain(t: number, peak: number, e: Env, to: AudioNode = this.out): GainNode {
    const g = this.c.createGain(), a = e.a ?? 0.002, s = e.s ?? 0, hold = e.hold ?? 0, r = e.r ?? 0.02;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    if (s > 0) {
      g.gain.setTargetAtTime(peak * s, t + a, e.d / 3);
      g.gain.setTargetAtTime(0, t + a + hold, r / 3);
    } else g.gain.exponentialRampToValueAtTime(Math.max(1e-5, peak * 1e-4), t + a + e.d);
    g.connect(to);
    return g;
  }

  osc(type: OscillatorType | PeriodicWave, f: number, t: number, dur: number, to: AudioNode, detune = 0): OscillatorNode {
    const o = this.c.createOscillator();
    if (typeof type === 'string') o.type = type as OscillatorType;
    else o.setPeriodicWave(type);
    o.frequency.setValueAtTime(f, t);
    o.detune.value = detune;
    o.connect(to);
    o.start(t);
    o.stop(t + dur);
    return o;
  }

  noise(t: number, dur: number, to: AudioNode, rate = 1): AudioBufferSourceNode {
    const n = this.c.createBufferSource();
    n.buffer = noiseBuffer(this.c);
    n.loop = true;
    n.playbackRate.value = rate;
    n.connect(to);
    n.start(t, (t * 0.37) % 1.5);
    n.stop(t + dur);
    return n;
  }

  filter(type: BiquadFilterType, f: number, q: number, to: AudioNode = this.out): BiquadFilterNode {
    const b = this.c.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(to);
    return b;
  }

  /** Two-operator FM. */
  fm(f: number, ratio: number, index: number, t: number, dur: number, to: AudioNode, decay = dur): void {
    const car = this.osc('sine', f, t, dur, to), g = this.c.createGain();
    g.gain.setValueAtTime(index * f, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.01, index * f * 0.02), t + decay);
    g.connect(car.frequency);
    this.osc('sine', f * ratio, t, dur, g);
  }

  drive(amount: number, to: AudioNode = this.out): WaveShaperNode {
    const w = this.c.createWaveShaper(), n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) curve[i] = Math.tanh(((i / (n - 1)) * 2 - 1) * amount) / Math.tanh(amount);
    w.curve = curve;
    w.connect(to);
    return w;
  }

  pan(p: number, to: AudioNode = this.out): StereoPannerNode {
    const s = this.c.createStereoPanner();
    s.pan.value = p;
    s.connect(to);
    return s;
  }

  /** Reverb from a synthesised impulse: exponentially decaying, progressively darker noise. */
  reverb(seconds: number, dark: number, wet: number, to: AudioNode = this.out): GainNode {
    const c = this.c, n = Math.floor(c.sampleRate * seconds), ir = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const k = i / n;
        lp += (rand() - lp) * (1 - dark * Math.min(1, 0.35 + k));
        d[i] = lp * (1 - k) ** 2.4 * (i < c.sampleRate * 0.012 ? i / (c.sampleRate * 0.012) : 1);
      }
    }
    const send = c.createGain(), conv = c.createConvolver(), g = c.createGain();
    conv.buffer = ir;
    g.gain.value = wet;
    send.connect(conv).connect(g).connect(to);
    return send;
  }
}
