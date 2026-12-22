import { BPM } from '../config';

/** One 8-bar loop in D minor. Every era plays exactly these notes on this grid. */
export const STEP_S = 60 / BPM / 4;
export const BARS = 8;
export const STEPS = BARS * 16;
export const LOOP = STEPS * STEP_S;

export interface Note { step: number; midi: number; len: number; vel: number }
export interface Hit { step: number; drum: 'kick' | 'snare' | 'hat' | 'tom' | 'crash'; vel: number }

const ROOTS = [38, 38, 34, 36, 38, 41, 43, 45];
const THIRD = [3, 3, 4, 4, 3, 4, 3, 4];

export const chords = ROOTS.map((root, bar) => ({ step: bar * 16, root, notes: [root + 12, root + 12 + THIRD[bar], root + 19] }));

const RIFF = [0, 0, 12, 0, 0, 10, 0, 7];
export const bass: Note[] = ROOTS.flatMap((root, bar) => RIFF.map((o, i) => ({ step: bar * 16 + i * 2, midi: root + o, len: 1.8, vel: i % 4 === 0 ? 1 : 0.75 })));

/** The motif: a falling fourth answered by a climb, restated a third higher. */
const PHRASE: [number, number, number][] = [
  [0, 74, 6], [6, 69, 2], [8, 72, 4], [12, 70, 4], [16, 69, 8], [24, 65, 4], [28, 67, 4],
  [32, 70, 6], [38, 65, 2], [40, 69, 4], [44, 70, 4], [48, 72, 10], [58, 67, 3], [61, 72, 3],
  [64, 77, 6], [70, 74, 2], [72, 76, 4], [76, 74, 4], [80, 72, 8], [88, 69, 4], [92, 72, 4],
  [96, 74, 6], [102, 70, 2], [104, 74, 4], [108, 77, 4], [112, 76, 8], [120, 73, 4], [124, 76, 4],
];
export const lead: Note[] = PHRASE.map(([step, midi, len]) => ({ step, midi, len, vel: step % 16 === 0 ? 1 : 0.8 }));

export const arp: Note[] = chords.flatMap((c) => Array.from({ length: 16 }, (_, i) => ({ step: c.step + i, midi: c.notes[[0, 1, 2, 1][i % 4]] + (i % 8 > 3 ? 24 : 12), len: 0.9, vel: i % 4 === 0 ? 0.9 : 0.6 })));

export const drums: Hit[] = ROOTS.flatMap((_, bar) => {
  const at = bar * 16, out: Hit[] = [];
  for (const s of [0, 6, 8, 11]) out.push({ step: at + s, drum: 'kick', vel: s % 8 === 0 ? 1 : 0.7 });
  for (const s of [4, 12]) out.push({ step: at + s, drum: 'snare', vel: 1 });
  for (let s = 0; s < 16; s += 2) out.push({ step: at + s, drum: 'hat', vel: s % 4 === 2 ? 0.9 : 0.55 });
  if (bar % 4 === 3) for (const s of [13, 14, 15]) out.push({ step: at + s, drum: 'tom', vel: 0.7 + (s - 13) * 0.15 });
  if (bar % 4 === 0) out.push({ step: at, drum: 'crash', vel: 0.8 });
  return out;
});
