import type { Color, Matrix4, PerspectiveCamera, Vector3 } from 'three';

/** Everything a view may read about the current moment. Views never see the simulation itself. */
export interface Frame {
  /** Simulation clock (stops during hit-stop). */
  time: number;
  /** Effects clock (never stops). */
  fx: number;
  camera: PerspectiveCamera;
  boss: readonly Matrix4[];
  player: readonly Matrix4[];
  tip: Vector3;
  glint: number;
  glintColor: Color;
  flash: number;
  finishGlow: number;
  /** 0..1 of this year's health. */
  bossHealth: number;
  /** 1 while the boss is off balance and can be hurt. */
  open: number;
  playerHits: number;
  hurt: number;
  /** Seconds since the player's last cut began, which of the three it is, and where the player stands. */
  slashAge: number;
  slashStep: number;
  slashAt: Vector3;
  sparkAt: Vector3;
  sparkDir: Vector3;
  sparkAge: number;
  sparkSeed: number;
  sparkPower: number;
  /** 1 at contact, decaying to 0 over about half a second. */
  impact: number;
  hud: boolean;
}

/** Direction from the arena toward the great disc in the sky: every era's key light. */
export const SKY_DIR = [-0.1, 0.44, -1] as const;
