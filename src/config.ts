export const STEP = 1 / 120;
export const YEARS = [1986, 1996, 2006, 2016, 2026] as const;
export const ERA_COUNT = YEARS.length;
export const LAST_ERA = ERA_COUNT - 1;

export type Attack = 'sweep' | 'slam' | 'lunge';
export const ATTACKS: readonly Attack[] = ['sweep', 'slam', 'lunge'];

export const COMBAT = {
  /** Seconds from the first tell to the moment of impact. */
  windup: { sweep: 0.7, slam: 0.9, lunge: 0.6 } as Record<Attack, number>,
  parryEarly: 0.18,
  parryLate: 0.06,
  whiff: 0.3,
  hitStop: 0.12,
  /** A clean parry leaves the boss open for this long; the guard comes back up just before the end. */
  recoil: 1.9,
  open: 1.65,
  playerHits: 5,
  /** Boss health in each year. Two parries' worth of cuts for the first four, three for the last. */
  bossHealth: [26, 28, 30, 32, 50] as const,
  /** The three-cut combo: damage to an open boss. A guarded boss only takes a chip. */
  cuts: [4, 4, 6] as const,
  chip: 1,
  /** Seconds from the press to the cut landing, to the next cut being allowed, and to standing back on guard. */
  cutAt: 0.14,
  cutChain: 0.19,
  cutEnd: 0.5,
  cutStop: 0.05,
  fallStop: 0.16,
  firstGap: 1.5,
  gap: [0.55, 1.15] as const,
};

export const MORPH = { duration: 1.1, yearFrom: 0.22, yearFor: 0.6 };

export const BPM = 120;

/** Tell colours, shared by every era so an attack always reads the same way. Linear RGB. */
export const GLINT: Record<Attack, readonly [number, number, number]> = {
  sweep: [1.0, 0.62, 0.08],
  slam: [1.0, 0.09, 0.05],
  lunge: [0.12, 0.75, 1.0],
};

/** Phones and tablets: a finger is the main pointer. */
export const TOUCH = matchMedia('(pointer: coarse)').matches;

export const RENDER = {
  /** "Native" eras render at device resolution up to this many pixels: 1440p, or a phone's starting budget. */
  maxPixels: TOUCH ? 1_150_000 : 2560 * 1440,
  minPixels: 330_000,
  shadowSize: TOUCH ? 1024 : 2048,
  textureSize: TOUCH ? 1024 : 2048,
  reflect: TOUCH ? 0.45 : 0.6,
  fogSteps: TOUCH ? 16 : 28,
};

/** Fits a period resolution to the screen. Desktop keeps the original frame; phones keep square pixels in either orientation. */
const period = (w: number, h: number, wide: readonly [number, number], short: number): [number, number] => {
  if (!TOUCH) return [...wide];
  const even = (n: number) => 2 * Math.round(Math.min(short * 2.2, Math.max(short, n)) / 2);
  return w < h ? [short, even((short * h) / w)] : [even((short * w) / h), short];
};
/** 1986 and 1996. */
export const lowSize = (w: number, h: number) => period(w, h, [320, 240], 240);
/** 2006. */
export const midSize = (w: number, h: number) => period(w, h, [1280, 720], 640);

/** World layout. The boss stands at the origin facing +Z, toward the player and camera. */
export const PLAYER_POS = [0, 0, 4.7] as const;
export const PLAYER_SCALE = 1 / 3.5;
