import type { Attack } from '../config';
import { arp, bass, chords, drums, lead, STEP_S, type Hit } from './score';
import { hz, Voice } from './synth';

export type Sfx = Attack | 'swing' | 'clang' | 'hit' | 'boom' | 'hurt' | 'whiff' | 'finish';
export const SFX: readonly Sfx[] = ['sweep', 'slam', 'lunge', 'swing', 'clang', 'hit', 'boom', 'hurt', 'whiff', 'finish'];
const T = (step: number) => step * STEP_S;

/** What every era must provide: the score on its own instruments, and its own set of hits. */
export interface EraSound {
  music(v: Voice): void;
  sfx(v: Voice, name: Sfx): void;
}

function pulse(c: BaseAudioContext, duty: number): PeriodicWave {
  const n = 32, re = new Float32Array(n), im = new Float32Array(n);
  for (let k = 1; k < n; k++) re[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
  return c.createPeriodicWave(re, im);
}

const sweepTo = (p: AudioParam, a: number, b: number, t: number, d: number) => {
  p.setValueAtTime(a, t);
  p.exponentialRampToValueAtTime(b, t + d);
};

// ---------------------------------------------------------------- 1986: square, triangle, simple FM

const e1986: EraSound = {
  music(v) {
    const p25 = pulse(v.c, 0.25), p12 = pulse(v.c, 0.125);
    for (const n of lead) v.osc(p25, hz(n.midi), T(n.step), T(n.len), v.gain(T(n.step), 0.2 * n.vel, { d: 0.2, s: 0.65, hold: T(n.len) - 0.03, r: 0.02 }));
    for (const n of bass) v.osc('triangle', hz(n.midi), T(n.step), T(n.len), v.gain(T(n.step), 0.42, { d: 0.1, s: 0.8, hold: T(n.len) - 0.03, r: 0.01 }));
    for (const n of arp) v.osc(p12, hz(n.midi), T(n.step), T(1), v.gain(T(n.step), 0.07 * n.vel, { d: 0.09 }));
    for (const h of drums) chipDrum(v, h);
  },
  sfx(v, name) {
    const p = pulse(v.c, 0.5);
    const beep = (f0: number, f1: number, t: number, d: number, g = 0.35) => sweepTo(v.osc(p, f0, t, d, v.gain(t, g, { d })).frequency, f0, f1, t, d);
    switch (name) {
      case 'sweep': [0, 0.07, 0.14, 0.21].forEach((t, i) => beep(330 * 1.26 ** i, 330 * 1.26 ** i, t, 0.07)); break;
      case 'slam': beep(420, 70, 0, 0.42, 0.42); break;
      case 'lunge': [0, 0.06, 0.12].forEach((t) => beep(1320, 1320, t, 0.045)); break;
      case 'swing': v.noise(0, 0.12, v.filter('bandpass', 2400, 1, v.gain(0, 0.3, { a: 0.05, d: 0.08 })), 0.4); break;
      case 'clang':
        v.fm(1175, 1.41, 2.2, 0, 0.45, v.gain(0, 0.55, { d: 0.42 }));
        beep(2093, 2093, 0, 0.06); beep(2637, 2637, 0.06, 0.12);
        v.noise(0, 0.07, v.gain(0, 0.4, { d: 0.07 }), 0.5);
        break;
      case 'hit': beep(990, 180, 0, 0.1, 0.4); v.noise(0, 0.09, v.gain(0, 0.35, { d: 0.09 }), 0.35); break;
      case 'boom': beep(1400, 60, 0, 0.7, 0.3); v.noise(0, 0.5, v.gain(0, 0.35, { d: 0.5 }), 0.12); break;
      case 'hurt': beep(240, 60, 0, 0.3, 0.5); v.noise(0, 0.2, v.gain(0, 0.3, { d: 0.2 }), 0.2); break;
      case 'whiff': beep(180, 120, 0, 0.09, 0.25); break;
      case 'finish': [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => beep(hz(62 + s), hz(62 + s), i * 0.07, 0.16)); v.noise(0, 0.9, v.gain(0, 0.4, { d: 0.9 }), 0.1); break;
    }
  },
};
function chipDrum(v: Voice, h: Hit): void {
  const t = T(h.step);
  if (h.drum === 'kick' || h.drum === 'tom') {
    const f = h.drum === 'kick' ? 160 : 320;
    sweepTo(v.osc('triangle', f, t, 0.12, v.gain(t, 0.6 * h.vel, { d: 0.12 })).frequency, f, 45, t, 0.1);
  } else v.noise(t, 0.4, v.gain(t, (h.drum === 'hat' ? 0.07 : 0.24) * h.vel, { d: h.drum === 'hat' ? 0.03 : h.drum === 'crash' ? 0.35 : 0.12 }), h.drum === 'hat' ? 1 : 0.35);
}

// ---------------------------------------------------------------- 1996: dry samples; the live bus adds sample-hold and bitcrush

const e1996: EraSound = {
  music(v) {
    const room = v.reverb(0.5, 0.6, 0.25);
    for (const n of lead) {
      const t = T(n.step), d = T(n.len), g = v.gain(t, 0.2 * n.vel, { a: 0.015, d: 0.3, s: 0.6, hold: d - 0.03, r: 0.12 });
      g.connect(room);
      const f = v.filter('lowpass', 2300, 2, g);
      v.osc('sawtooth', hz(n.midi), t, d + 0.15, f);
      v.osc('square', hz(n.midi), t, d + 0.15, f, 9);
    }
    for (const n of bass) v.fm(hz(n.midi), 2, 2.6 * n.vel, T(n.step), 0.26, v.gain(T(n.step), 0.5, { d: 0.25 }), 0.09);
    for (const c of chords) for (const m of c.notes) {
      const g = v.gain(T(c.step), 0.085, { a: 0.12, d: 0.4, s: 0.8, hold: T(15), r: 0.3 });
      g.connect(room);
      v.osc('sawtooth', hz(m + 12), T(c.step), T(18), v.filter('lowpass', 1100, 1, g), (m % 3) * 7 - 7);
    }
    for (const h of drums) crunchDrum(v, h);
    // Ghost hits turn the plain beat into a break.
    for (let bar = 0; bar < 8; bar++) for (const s of [7, 9, 15]) crunchDrum(v, { step: bar * 16 + s, drum: 'snare', vel: 0.32 });
  },
  sfx(v, name) {
    const room = v.reverb(0.35, 0.5, 0.3);
    const wash = (f0: number, f1: number, d: number, g: number, q = 3) => {
      const f = v.filter('bandpass', f0, q, v.gain(0, g, { a: d * 0.4, d: d * 0.6 }));
      sweepTo(f.frequency, f0, f1, 0, d);
      v.noise(0, d, f);
    };
    const stab = (m: number, t: number, d: number, g = 0.3) => { const o = v.gain(t, g, { d }); o.connect(room); v.fm(hz(m), 1.5, 3, t, d, o); };
    switch (name) {
      case 'sweep': wash(500, 3600, 0.34, 0.9); stab(62, 0, 0.2); stab(69, 0.1, 0.25); break;
      case 'slam': stab(38, 0, 0.6, 0.7); stab(39, 0, 0.6, 0.5); wash(1400, 180, 0.5, 0.7); break;
      case 'lunge': [0, 0.055, 0.11].forEach((t) => stab(86, t, 0.08, 0.45)); break;
      case 'swing': wash(700, 2600, 0.17, 1.2); break;
      case 'clang':
        for (const [f, d] of [[620, 0.5], [1490, 0.4], [2370, 0.3], [3310, 0.2]]) v.fm(f, 1.73, 1.4, 0, d, v.gain(0, 0.3, { d }));
        v.noise(0, 0.1, v.filter('highpass', 1800, 1, v.gain(0, 0.9, { d: 0.09 })));
        crunchDrum(v, { step: 0, drum: 'snare', vel: 1 });
        break;
      case 'hit': wash(5200, 700, 0.15, 1.1, 1.2); stab(45, 0, 0.12, 0.6); crunchDrum(v, { step: 0, drum: 'snare', vel: 0.9 }); break;
      case 'boom': crunchDrum(v, { step: 0, drum: 'kick', vel: 1.5 }); wash(3000, 120, 0.8, 1.1, 1); break;
      case 'hurt': crunchDrum(v, { step: 0, drum: 'kick', vel: 1.3 }); stab(44, 0, 0.3, 0.5); break;
      case 'whiff': wash(1600, 700, 0.12, 0.5); break;
      case 'finish': stab(50, 0, 1.2, 0.6); stab(57, 0, 1.2, 0.5); stab(62, 0, 1.2, 0.5); wash(4000, 90, 1.2, 1.2, 1); break;
    }
  },
};
function crunchDrum(v: Voice, h: Hit): void {
  const t = T(h.step), d = v.drive(3.2);
  if (h.drum === 'kick' || h.drum === 'tom') {
    const f = h.drum === 'kick' ? 190 : 260;
    sweepTo(v.osc('sine', f, t, 0.22, v.gain(t, 0.55 * h.vel, { d: 0.2 }, d)).frequency, f, 48, t, 0.12);
    v.noise(t, 0.02, v.gain(t, 0.2 * h.vel, { d: 0.02 }, d));
  } else if (h.drum === 'snare') {
    v.noise(t, 0.18, v.filter('bandpass', 2100, 0.6, v.gain(t, 0.5 * h.vel, { d: 0.16 }, d)));
    v.osc('triangle', 205, t, 0.1, v.gain(t, 0.32 * h.vel, { d: 0.09 }, d));
  } else v.noise(t, 0.5, v.filter('highpass', 6000, 1, v.gain(t, (h.drum === 'hat' ? 0.13 : 0.3) * h.vel, { d: h.drum === 'hat' ? 0.045 : 0.45 })));
}

// ---------------------------------------------------------------- 2006: detuned saw walls and a generated hall

const e2006: EraSound = {
  music(v) {
    const hall = v.reverb(2.2, 0.72, 0.42), wall = v.drive(2.4);
    const saws = (m: number, t: number, d: number, g: number, cut: number, to: AudioNode, spread = 13) => {
      const amp = v.gain(t, g, { a: 0.008, d: 0.25, s: 0.75, hold: d, r: 0.14 }, to), f = v.filter('lowpass', cut, 1.6, amp);
      amp.connect(hall);
      for (const det of [-spread, -spread * 0.4, spread * 0.45, spread]) v.osc('sawtooth', hz(m), t, d + 0.2, f, det);
    };
    for (const n of lead) { saws(n.midi, T(n.step), T(n.len) - 0.02, 0.07 * n.vel, 4200, v.pan(0.15)); saws(n.midi - 12, T(n.step), T(n.len) - 0.02, 0.05, 2600, v.pan(-0.2)); }
    for (const n of bass) saws(n.midi, T(n.step), T(1.5), 0.13 * n.vel, 760, wall, 9);
    for (const c of chords) for (const [k, p] of [[c.root + 12, -0.5], [c.root + 19, 0.5]] as const) saws(k, T(c.step), T(15), 0.055, 1500, v.pan(p), 17);
    for (const h of drums) bigDrum(v, h, hall);
  },
  sfx(v, name) {
    const hall = v.reverb(1.6, 0.7, 0.6);
    const riser = (f0: number, f1: number, d: number, g: number) => {
      const amp = v.gain(0, g, { a: d * 0.7, d: d * 0.4 }), f = v.filter('lowpass', f0 * 6, 3, amp);
      amp.connect(hall);
      sweepTo(f.frequency, f0 * 4, f1 * 6, 0, d);
      for (const x of [-20, 0, 20]) sweepTo(v.osc('sawtooth', f0, 0, d * 1.1, f, x).frequency, f0, f1, 0, d);
    };
    switch (name) {
      case 'sweep': riser(146, 440, 0.4, 0.3); break;
      case 'slam': riser(110, 36, 0.6, 0.5); bigDrum(v, { step: 0, drum: 'tom', vel: 1 }, hall); break;
      case 'lunge': [0, 0.07].forEach((t) => { const g = v.gain(t, 0.4, { d: 0.12 }); g.connect(hall); for (const x of [-12, 12]) v.osc('sawtooth', 1174, t, 0.13, v.filter('lowpass', 5200, 4, g), x); }); break;
      case 'swing': { const f = v.filter('bandpass', 500, 1.4, v.gain(0, 1.1, { a: 0.09, d: 0.12 })); sweepTo(f.frequency, 400, 3200, 0, 0.18); v.noise(0, 0.22, f); break; }
      case 'clang': {
        for (const [f, d] of [[415, 0.9], [987, 0.8], [1710, 0.6], [2690, 0.45], [4100, 0.3]]) { const g = v.gain(0, 0.24, { d }); g.connect(hall); v.fm(f, 1.41, 0.9, 0, d, g); }
        const g = v.gain(0, 0.9, { d: 0.1 }, v.drive(3)); g.connect(hall); v.noise(0, 0.1, g);
        bigDrum(v, { step: 0, drum: 'kick', vel: 1.2 }, hall);
        break;
      }
      case 'hit': bigDrum(v, { step: 0, drum: 'snare', vel: 0.8 }, hall); riser(170, 55, 0.14, 0.5); v.noise(0, 0.09, v.filter('highpass', 3800, 1, v.gain(0, 0.5, { d: 0.08 }))); break;
      case 'boom': bigDrum(v, { step: 0, drum: 'kick', vel: 1.6 }, hall); riser(60, 30, 0.8, 0.7); break;
      case 'hurt': bigDrum(v, { step: 0, drum: 'snare', vel: 1 }, hall); riser(90, 40, 0.3, 0.6); break;
      case 'whiff': v.noise(0, 0.12, v.filter('bandpass', 900, 1, v.gain(0, 0.5, { a: 0.03, d: 0.09 }))); break;
      case 'finish': bigDrum(v, { step: 0, drum: 'kick', vel: 1.6 }, hall); bigDrum(v, { step: 0, drum: 'crash', vel: 1.6 }, hall); riser(73, 146, 1.2, 0.6); break;
    }
  },
};
function bigDrum(v: Voice, h: Hit, hall: AudioNode): void {
  const t = T(h.step);
  if (h.drum === 'kick' || h.drum === 'tom') {
    const f = h.drum === 'kick' ? 150 : 210, g = v.gain(t, 0.75 * h.vel, { d: 0.32 });
    sweepTo(v.osc('sine', f, t, 0.35, g).frequency, f, 42, t, 0.11);
    if (h.drum === 'tom') g.connect(hall);
    v.noise(t, 0.012, v.gain(t, 0.4 * h.vel, { d: 0.012 }));
  } else if (h.drum === 'snare') {
    const g = v.gain(t, 0.5 * h.vel, { d: 0.22 });
    g.connect(hall);
    v.noise(t, 0.24, v.filter('highpass', 900, 0.7, g));
    v.osc('triangle', 188, t, 0.14, v.gain(t, 0.45 * h.vel, { d: 0.13 }));
  } else {
    const g = v.gain(t, (h.drum === 'hat' ? 0.1 : 0.26) * h.vel, { d: h.drum === 'hat' ? 0.05 : 1.1 });
    if (h.drum === 'crash') g.connect(hall);
    v.noise(t, 1.2, v.filter('highpass', 7000, 0.7, g));
  }
}

// ---------------------------------------------------------------- 2016: hybrid trailer percussion and wide pads

const e2016: EraSound = {
  music(v) {
    const hall = v.reverb(3, 0.78, 0.5);
    for (const c of chords) c.notes.forEach((m, i) => {
      for (const side of [-1, 1]) {
        const g = v.gain(T(c.step), 0.06, { a: 0.35, d: 0.5, s: 0.9, hold: T(14), r: 0.9 }, v.pan(side * (0.55 + 0.15 * i)));
        g.connect(hall);
        const f = v.filter('lowpass', 520, 0.8, g);
        f.frequency.setValueAtTime(420, T(c.step));
        f.frequency.linearRampToValueAtTime(1500, T(c.step + 10));
        f.frequency.linearRampToValueAtTime(500, T(c.step + 16));
        v.osc('sawtooth', hz(m + 12), T(c.step), T(20), f, side * 11 + i * 3);
      }
    });
    for (const n of lead) {
      const t = T(n.step), g = v.gain(t, 0.17 * n.vel, { a: 0.01, d: T(n.len) + 0.5 });
      g.connect(hall);
      v.fm(hz(n.midi), 1, 1.1, t, T(n.len) + 0.5, g, 0.3);
      v.osc('triangle', hz(n.midi - 12), t, T(n.len) + 0.5, g);
    }
    for (const n of bass) {
      const t = T(n.step), g = v.gain(t, 0.36 * n.vel, { d: 0.2 }), f = v.filter('lowpass', 900, 5, g);
      sweepTo(f.frequency, 900, 140, t, 0.16);
      v.osc('sawtooth', hz(n.midi), t, 0.22, f);
      v.osc('sine', hz(n.midi - 12), t, 0.22, g);
    }
    for (const h of drums) hybridDrum(v, h, hall);
    for (let bar = 0; bar < 8; bar++) for (const s of [3, 10, 14]) hybridDrum(v, { step: bar * 16 + s, drum: 'tom', vel: 0.5 }, hall);
  },
  sfx(v, name) {
    const hall = v.reverb(2.2, 0.75, 0.6);
    const braam = (m: number, d: number, g: number) => {
      const amp = v.gain(0, g, { a: 0.03, d }, v.drive(2)), f = v.filter('lowpass', 1800, 2, amp);
      amp.connect(hall);
      sweepTo(f.frequency, 2200, 180, 0, d);
      for (const x of [-14, -5, 6, 15]) v.osc('sawtooth', hz(m), 0, d, f, x);
    };
    const air = (f0: number, f1: number, d: number, g: number) => { const amp = v.gain(0, g, { a: d * 0.6, d: d * 0.4 }), f = v.filter('bandpass', f0, 1.8, amp); amp.connect(hall); sweepTo(f.frequency, f0, f1, 0, d); v.noise(0, d, f); };
    switch (name) {
      case 'sweep': air(300, 4200, 0.45, 1.1); braam(50, 0.4, 0.2); break;
      case 'slam': braam(26, 0.8, 0.75); break;
      case 'lunge': [0, 0.08].forEach((t) => { const g = v.gain(t, 0.4, { d: 0.35 }); g.connect(hall); v.fm(2349, 2.76, 0.6, t, 0.35, g); }); break;
      case 'swing': air(260, 2400, 0.2, 1.4); break;
      case 'clang':
        for (const [f, d, g] of [[523, 1.3, 0.2], [1123, 1.1, 0.2], [1877, 0.9, 0.17], [2914, 0.6, 0.14], [4722, 0.35, 0.12]]) { const o = v.gain(0, g, { d }); o.connect(hall); v.osc('sine', f, 0, d, o); v.osc('sine', f * 1.006, 0, d, o); }
        v.noise(0, 0.05, v.filter('highpass', 3000, 1, v.gain(0, 0.8, { d: 0.05 })));
        hybridDrum(v, { step: 0, drum: 'kick', vel: 1.3 }, hall);
        break;
      case 'hit': hybridDrum(v, { step: 0, drum: 'tom', vel: 1 }, hall); air(5200, 700, 0.18, 1.1); v.fm(1310, 1.73, 1.2, 0, 0.22, v.gain(0, 0.28, { d: 0.2 })); break;
      case 'boom': hybridDrum(v, { step: 0, drum: 'kick', vel: 1.7 }, hall); braam(26, 1.4, 0.7); break;
      case 'hurt': hybridDrum(v, { step: 0, drum: 'tom', vel: 1.4 }, hall); air(1400, 200, 0.3, 0.7); break;
      case 'whiff': air(900, 500, 0.12, 0.6); break;
      case 'finish': braam(26, 2, 0.8); hybridDrum(v, { step: 0, drum: 'kick', vel: 1.7 }, hall); hybridDrum(v, { step: 0, drum: 'crash', vel: 1.5 }, hall); break;
    }
  },
};
function hybridDrum(v: Voice, h: Hit, hall: AudioNode): void {
  const t = T(h.step);
  if (h.drum === 'kick' || h.drum === 'tom') {
    const f = h.drum === 'kick' ? 120 : 96 + (h.step % 3) * 22, d = h.drum === 'kick' ? 0.5 : 0.34;
    const g = v.gain(t, (h.drum === 'kick' ? 0.8 : 0.55) * h.vel, { d });
    g.connect(hall);
    sweepTo(v.osc('sine', f, t, d, g).frequency, f, f * 0.36, t, 0.14);
    v.noise(t, 0.05, v.filter('lowpass', 1400, 1, v.gain(t, 0.3 * h.vel, { d: 0.05 })));
  } else if (h.drum === 'snare') {
    const g = v.gain(t, 0.45 * h.vel, { d: 0.3 });
    g.connect(hall);
    v.noise(t, 0.3, v.filter('bandpass', 1500, 0.5, g));
    for (const o of [0.012, 0.025]) v.noise(t + o, 0.04, v.filter('bandpass', 1900, 0.8, v.gain(t + o, 0.3 * h.vel, { d: 0.04 })));
  } else {
    const g = v.gain(t, (h.drum === 'hat' ? 0.07 : 0.2) * h.vel, { d: h.drum === 'hat' ? 0.035 : 1.6 }, v.pan(h.step % 4 ? 0.3 : -0.3));
    v.noise(t, 1.7, v.filter('highpass', 8500, 0.7, g));
  }
}

// ---------------------------------------------------------------- 2026: sub, space and struck metal

/** Partials of a struck free bar, slightly detuned per plate so every hit beats against itself. */
const BAR = [1, 2.756, 5.404, 8.933, 13.34];
function metal(v: Voice, f: number, t: number, d: number, g: number, sends: AudioNode[]): void {
  BAR.forEach((r, i) => {
    if (f * r > 15000) return;
    for (const beat of [0.9985, 1.0021]) {
      const amp = v.gain(t, (g * 0.62) / (1 + i * 0.75), { a: 0.0008, d: d / (1 + i * 0.7) }, v.pan((i % 2 ? 1 : -1) * 0.14 * i));
      for (const s of sends) amp.connect(s);
      v.osc('sine', f * r * beat, t, d, amp);
    }
  });
}
const e2026: EraSound = {
  music(v) {
    const space = v.reverb(4, 0.8, 0.75);
    for (const c of chords) {
      const t = T(c.step), g = v.gain(t, 0.24, { a: 0.05, d: 1.2, s: 0.6, hold: T(14), r: 0.5 });
      v.osc('sine', hz(c.root - 12), t, T(20), g);
      v.osc('triangle', hz(c.root), t, T(20), v.filter('lowpass', 220, 0.7, g));
      c.notes.forEach((m, i) => {
        for (const side of [-1, 1]) {
          const p = v.gain(t, 0.035, { a: 0.8, d: 1, s: 0.95, hold: T(13), r: 1.6 }, v.pan(side * 0.8));
          p.connect(space);
          v.osc('sawtooth', hz(m + 12), t, T(26), v.filter('lowpass', 900 + i * 240, 0.6, p), side * 7 + i * 4);
        }
      });
    }
    for (const n of lead) metal(v, hz(n.midi), T(n.step), 0.6 + T(n.len) * 1.6, 0.085 * n.vel, [space]);
    for (const n of bass) if (n.vel === 1) {
      const t = T(n.step), g = v.gain(t, 0.3, { d: 0.42 });
      sweepTo(v.osc('sine', 88, t, 0.45, g).frequency, 88, hz(n.midi - 12), t, 0.09);
    }
    for (const n of arp) if (n.step % 2 === 0) {
      const g = v.gain(T(n.step), 0.032 * n.vel, { a: 0.004, d: 0.24 }, v.pan(n.step % 4 ? 0.5 : -0.5));
      g.connect(space);
      v.osc('sine', hz(n.midi + 12), T(n.step), 0.26, g);
    }
    for (const h of drums) {
      const t = T(h.step);
      if (h.drum === 'snare') metal(v, 311, t, 0.5, 0.1, [space]);
      if (h.drum === 'crash') metal(v, 87, t, 3.4, 0.16, [space]);
      if (h.drum === 'tom') { const g = v.gain(t, 0.4 * h.vel, { d: 0.5 }); g.connect(space); sweepTo(v.osc('sine', 104, t, 0.5, g).frequency, 104, 40, t, 0.2); }
      if (h.drum === 'hat') v.noise(t, 0.04, v.filter('highpass', 9500, 0.7, v.gain(t, 0.045 * h.vel, { d: 0.03 }, v.pan(h.step % 4 ? 0.4 : -0.4))));
    }
  },
  sfx(v, name) {
    const space = v.reverb(3.4, 0.76, 0.7);
    const sub = (f0: number, f1: number, d: number, g: number) => sweepTo(v.osc('sine', f0, 0, d, v.gain(0, g, { a: 0.004, d })).frequency, f0, f1, 0, d * 0.4);
    const air = (f0: number, f1: number, d: number, g: number) => { const amp = v.gain(0, g, { a: d * 0.65, d: d * 0.35 }), f = v.filter('bandpass', f0, 2.4, amp); amp.connect(space); sweepTo(f.frequency, f0, f1, 0, d); v.noise(0, d, f); };
    switch (name) {
      case 'sweep': air(240, 5200, 0.5, 1.2); metal(v, 392, 0, 0.9, 0.2, [space]); break;
      case 'slam': sub(72, 26, 1.0, 0.95); metal(v, 98, 0, 1.4, 0.25, [space]); break;
      case 'lunge': metal(v, 1568, 0, 0.5, 0.3, [space]); metal(v, 1661, 0.075, 0.6, 0.3, [space]); break;
      case 'swing': air(180, 2600, 0.22, 1.7); break;
      case 'clang':
        metal(v, 517, 0, 2.6, 0.5, [space]);
        metal(v, 1339, 0, 1.7, 0.3, [space]);
        v.noise(0, 0.03, v.filter('highpass', 4200, 0.8, v.gain(0, 0.9, { a: 0.0005, d: 0.03 })));
        sub(130, 34, 0.7, 0.85);
        break;
      case 'hit': sub(150, 42, 0.3, 0.9); metal(v, 587, 0, 0.35, 0.3, [space]); air(5600, 600, 0.17, 1.2); break;
      case 'boom': sub(96, 22, 2.0, 1); air(3000, 70, 1.4, 0.7); break;
      case 'hurt': sub(110, 30, 0.5, 0.9); metal(v, 233, 0, 0.6, 0.25, [space]); break;
      case 'whiff': air(700, 420, 0.13, 0.7); break;
      case 'finish': sub(120, 20, 2.8, 1); metal(v, 130.8, 0, 4, 0.5, [space]); metal(v, 349, 0.02, 3, 0.35, [space]); air(5000, 60, 2.2, 0.7); break;
    }
  },
};

export const ERA_SOUND: readonly EraSound[] = [e1986, e1996, e2006, e2016, e2026];