import { Quaternion, Vector3 } from 'three';
import type { Attack } from '../config';
import { bladeQuat, blendPose, P, POSE_SIZE, type Pose } from './rig';

type V3 = readonly [number, number, number];
interface PoseSpec {
  hip?: V3; hipRot?: V3; spine?: V3; head?: V3;
  hand?: V3; blade?: V3; edge?: V3; left?: V3; grip?: number;
  footR?: V3; footL?: V3; yawR?: number; yawL?: number; elbowR?: number; elbowL?: number;
}

function pose(base: Pose | null, o: PoseSpec): Pose {
  const p = base ? base.slice() : new Float32Array(POSE_SIZE);
  const put = (v: V3 | undefined, at: number) => { if (v) p.set(v, at); };
  put(o.hip, P.hip);
  put(o.hipRot, P.hipYaw);
  put(o.spine, P.spYaw);
  put(o.head, P.hdYaw);
  put(o.hand, P.handR);
  put(o.left, P.handL);
  put(o.footR, P.footR);
  put(o.footL, P.footL);
  if (o.blade) {
    const q = bladeQuat(new Vector3(...o.blade), new Vector3(...(o.edge ?? [0, 0, 1])), new Quaternion());
    q.toArray(p, P.bladeQ);
  }
  if (o.grip !== undefined) p[P.grip] = o.grip;
  if (o.yawR !== undefined) p[P.footRYaw] = o.yawR;
  if (o.yawL !== undefined) p[P.footLYaw] = o.yawL;
  if (o.elbowR !== undefined) p[P.elbowR] = o.elbowR;
  if (o.elbowL !== undefined) p[P.elbowL] = o.elbowL;
  return p;
}

export interface Key { t: number; pose: Pose; ease: Ease }
type Ease = 'out' | 'in' | 'io' | 'lin' | 'snap';
const EASE: Record<Ease, (x: number) => number> = {
  out: (x) => 1 - (1 - x) ** 3,
  in: (x) => x * x * x,
  io: (x) => x * x * (3 - 2 * x),
  lin: (x) => x,
  snap: (x) => 1 - (1 - x) ** 5,
};
const key = (t: number, ease: Ease, p: Pose): Key => ({ t, ease, pose: p });

/** Samples a key track that begins from an arbitrary starting pose. */
export function sample(from: Pose, keys: readonly Key[], t: number, out: Pose): void {
  let prev = from, t0 = 0;
  for (const k of keys) {
    if (t < k.t) {
      blendPose(prev, k.pose, EASE[k.ease]((t - t0) / (k.t - t0)), out);
      return;
    }
    prev = k.pose;
    t0 = k.t;
  }
  out.set(prev);
}

// ------------------------------------------------------------------ boss

const idle = pose(null, {
  hip: [0, 2.82, 0], hipRot: [0.18, 0.05, 0], spine: [-0.05, 0.16, 0], head: [-0.12, 0.05, 0],
  hand: [-2.0, 3.0, 1.15], blade: [-0.36, 0.92, -0.12], edge: [0.2, 0, 1],
  left: [1.75, 2.6, 0.75], grip: 0,
  footR: [-0.95, 0, -0.35], footL: [0.85, 0, 0.55], yawR: -0.45, yawL: 0.3,
});

const sweepWind = pose(idle, {
  hip: [-0.25, 2.6, -0.1], hipRot: [-0.35, 0.08, 0], spine: [-0.75, 0.16, -0.12], head: [0.75, 0.05, 0],
  hand: [-2.75, 3.75, -0.35], blade: [-0.93, 0.3, -0.12], edge: [0, 0.1, 1],
  left: [1.2, 3.4, 1.7], footR: [-1.25, 0, -0.5], footL: [0.95, 0, 0.7],
});
const sweepHit = pose(idle, {
  hip: [0.05, 2.5, 0.45], hipRot: [0.25, 0.16, 0], spine: [0.5, 0.3, 0.05], head: [-0.4, 0.08, 0],
  hand: [-0.75, 2.35, 2.35], blade: [0.12, -0.3, 0.95], edge: [1, 0.05, 0],
  left: [1.9, 3.0, -0.3], footR: [-1.15, 0, -0.45], footL: [0.95, 0, 0.95],
});
const sweepThrough = pose(sweepHit, {
  hipRot: [0.6, 0.14, 0], spine: [0.95, 0.25, 0.08], head: [-0.9, 0.05, 0],
  hand: [1.7, 2.5, 1.7], blade: [0.95, -0.1, 0.25], edge: [0.2, 0, -1], left: [2.0, 3.2, -0.9],
});

const slamWind = pose(idle, {
  hip: [0, 2.92, -0.15], hipRot: [0, -0.1, 0], spine: [0, -0.32, 0], head: [0, 0.38, 0],
  hand: [-0.15, 6.7, 0.35], blade: [0.05, 0.9, -0.42], edge: [0, 0.5, 1], grip: 1,
  footR: [-1.05, 0, -0.25], footL: [0.95, 0, 0.45], elbowR: -0.9, elbowL: -0.9,
});
const slamHit = pose(slamWind, {
  hip: [0, 2.3, 0.6], hipRot: [0, 0.3, 0], spine: [0, 0.75, 0], head: [0, -0.6, 0],
  hand: [-0.05, 2.75, 2.35], blade: [0.0, -0.4, 0.92], edge: [0, -1, -0.2], footL: [0.95, 0, 0.95],
  elbowR: 0, elbowL: 0,
});
const slamThrough = pose(slamHit, {
  hip: [0, 2.05, 0.7], spine: [0, 0.95, 0], hand: [0, 1.75, 2.3], blade: [0, -0.3, 0.95],
});

const lungeWind = pose(idle, {
  hip: [-0.15, 1.95, -0.75], hipRot: [-0.5, 0.28, 0], spine: [-0.6, 0.42, 0], head: [1.0, -0.38, 0],
  hand: [-1.9, 3.1, -0.9], blade: [0.3, -0.1, 0.95], edge: [0, 1, 0],
  left: [0.75, 3.1, 2.2], footR: [-1.15, 0, -1.65], footL: [0.8, 0, 0.75], yawR: -0.9, yawL: 0.05, elbowR: -0.7,
});
const lungeHit = pose(lungeWind, {
  hip: [0, 2.15, 0.85], hipRot: [0.25, 0.32, 0], spine: [0.4, 0.4, 0], head: [-0.5, -0.4, 0],
  hand: [-0.45, 2.55, 1.6], blade: [0.09, -0.27, 0.95], edge: [0, 1, 0.2],
  left: [1.9, 2.9, -0.9], footL: [0.75, 0, 1.75],
});
const lungeThrough = pose(lungeHit, { hip: [0, 2.05, 1.2], hand: [-0.35, 2.35, 2.35], footL: [0.75, 0, 2.0] });

const recoilSide = pose(idle, {
  hip: [0.1, 2.75, -0.85], hipRot: [-0.3, -0.2, 0], spine: [-0.6, -0.38, 0.12], head: [0.35, 0.1, 0.15],
  hand: [-2.2, 5.6, -0.7], blade: [-0.72, 0.45, -0.6], edge: [0, 0, 1],
  left: [2.3, 4.1, 0.1], footR: [-1.05, 0, -1.35], footL: [0.95, 0, 0.25],
});
const recoilUp = pose(recoilSide, {
  spine: [0.1, -0.42, 0], hand: [-1.3, 6.3, -0.9], blade: [-0.35, 0.75, -0.65], left: [2.2, 4.8, -0.2], head: [0, 0.1, 0],
});
const stagger = pose(idle, {
  hip: [0.15, 2.45, -0.6], hipRot: [0.1, 0.2, 0.05], spine: [0.1, 0.5, -0.08], head: [0, 0.35, 0.1],
  hand: [-1.95, 2.4, 0.8], blade: [-0.6, -0.42, 0.55], left: [1.3, 2.3, 1.2],
  footR: [-1.1, 0, -1.1], footL: [1.0, 0, 0.2],
});
const damaged = pose(idle, { spine: [0.05, 0.05, 0], head: [-0.1, -0.1, 0] });

const kneel = pose(idle, {
  hip: [0, 1.62, -0.45], hipRot: [0, 0.12, 0], spine: [0, 0.35, 0.05], head: [0, 0.45, 0],
  hand: [-1.75, 1.4, 1.15], blade: [-0.62, -0.24, 0.6], edge: [0, 1, 0], left: [1.35, 1.6, 0.9],
  footR: [-0.75, 0.02, -1.75], footL: [0.85, 0, 0.75], yawR: 0, yawL: 0.1,
});
const struck = pose(kneel, {
  hip: [0, 1.75, -0.75], spine: [0, -0.5, 0], head: [0, -0.05, 0], left: [2.4, 3.6, -0.6], hand: [-2.5, 3.0, -0.4],
  blade: [-0.8, 0.1, -0.2],
});
const dead = pose(kneel, {
  hip: [0, 1.35, -0.5], hipRot: [0, 0.35, 0.04], spine: [0.1, 0.95, 0.12], head: [0.1, 0.7, 0.1],
  left: [1.2, 0.6, 1.2], hand: [-1.8, 0.7, 1.0], blade: [-0.8, -0.1, 0.55],
});
const hero = pose(idle, {
  hip: [0, 2.95, 0.05], hipRot: [0.12, -0.02, 0], spine: [-0.1, -0.12, 0], head: [-0.02, 0.18, 0],
  hand: [-2.35, 3.7, 1.0], blade: [-0.42, 0.9, 0.05], left: [2.05, 2.5, 0.5],
});

export const BOSS = { idle, hero };

export const BOSS_ATTACK: Record<Attack, readonly Key[]> = {
  sweep: [key(0.34, 'out', sweepWind), key(0.53, 'lin', sweepWind), key(0.7, 'in', sweepHit), key(0.84, 'out', sweepThrough), key(1.05, 'lin', sweepThrough), key(1.6, 'io', idle)],
  slam: [key(0.45, 'out', slamWind), key(0.72, 'lin', slamWind), key(0.9, 'in', slamHit), key(1.0, 'out', slamThrough), key(1.35, 'lin', slamThrough), key(1.9, 'io', idle)],
  lunge: [key(0.3, 'out', lungeWind), key(0.46, 'lin', lungeWind), key(0.6, 'in', lungeHit), key(0.72, 'out', lungeThrough), key(1.0, 'lin', lungeThrough), key(1.5, 'io', idle)],
};
export const ATTACK_END: Record<Attack, number> = { sweep: 1.6, slam: 1.9, lunge: 1.5 };

export const BOSS_RECOIL: Record<Attack, readonly Key[]> = {
  sweep: [key(0.13, 'snap', recoilSide), key(0.5, 'io', stagger), key(1.55, 'lin', stagger), key(1.9, 'io', damaged)],
  slam: [key(0.13, 'snap', recoilUp), key(0.5, 'io', stagger), key(1.55, 'lin', stagger), key(1.9, 'io', damaged)],
  lunge: [key(0.13, 'snap', recoilSide), key(0.5, 'io', stagger), key(1.55, 'lin', stagger), key(1.9, 'io', damaged)],
};
export const BOSS_FINISH: readonly Key[] = [
  key(0.13, 'snap', recoilUp), key(0.7, 'in', kneel), key(1.32, 'lin', kneel), key(1.45, 'snap', struck), key(2.0, 'lin', struck), key(2.9, 'in', dead),
];
export const FINISH_STRIKE = 1.34;
/** Beaten in one year, he drops to a knee as the wave takes him and stands up in the next. */
export const BOSS_FALL: readonly Key[] = [key(0.1, 'snap', recoilUp), key(0.42, 'in', kneel), key(0.7, 'lin', kneel), key(1.45, 'io', idle)];
export const FALL_END = 1.45;

// ------------------------------------------------------------------ player (same rig space, 1/3.5 scale)

const guard = pose(null, {
  hip: [0, 2.62, 0], hipRot: [-0.45, 0.12, 0], spine: [-0.1, 0.16, 0], head: [0.5, -0.05, 0],
  hand: [-1.25, 3.1, 1.35], blade: [0.28, 0.72, 0.62], edge: [0, -0.4, 1], grip: 1,
  footR: [-0.75, 0, -0.95], footL: [0.7, 0, 0.75], yawR: -0.7, yawL: -0.1,
});
const parrySweep = pose(guard, {
  hip: [0, 2.45, 0.2], hipRot: [0.25, 0.1, 0], spine: [0.25, 0.1, 0], head: [-0.4, 0, 0],
  hand: [1.35, 4.3, 1.7], blade: [0.3, 0.94, 0.12], edge: [1, -0.3, 0.4],
});
const parrySlam = pose(guard, {
  hip: [0, 2.3, 0.1], hipRot: [0, -0.05, 0], spine: [0, -0.2, 0], head: [0, -0.25, 0],
  hand: [-1.5, 6.0, 1.1], blade: [0.97, 0.16, 0.1], edge: [0, 1, 0.3], grip: 0, left: [1.3, 6.4, 1.2],
});
const parryLunge = pose(guard, {
  hip: [-0.2, 2.45, 0.1], hipRot: [-0.5, 0.05, 0.05], spine: [-0.3, 0.05, 0], head: [0.7, 0, 0],
  hand: [0.95, 4.5, 1.8], blade: [0.6, 0.78, 0.15], edge: [0.6, -0.4, 1],
});
const riposte = pose(guard, {
  hip: [0, 2.4, 0.5], hipRot: [0.6, 0.2, 0], spine: [0.55, 0.15, 0], head: [-0.9, 0, 0],
  hand: [1.4, 4.6, 1.1], blade: [0.75, 0.55, -0.3], edge: [1, 0, 0], grip: 0, left: [1.7, 2.6, -0.8], footL: [0.7, 0, 1.2],
});
const whiff = pose(guard, {
  hip: [0, 2.35, 0.25], spine: [0.3, 0.35, 0], hand: [0.9, 2.2, 1.6], blade: [0.7, -0.35, 0.6], head: [0.1, 0.1, 0],
});
const struckP = pose(guard, {
  hip: [0, 2.2, -0.9], hipRot: [-0.2, -0.35, 0.1], spine: [-0.2, -0.5, 0.1], head: [0, -0.4, 0],
  hand: [-2.0, 3.4, 0.2], blade: [-0.7, 0.5, -0.3], grip: 0, left: [1.7, 3.6, 0.2], footR: [-0.8, 0, -1.6],
});
const downP = pose(guard, {
  hip: [0, 1.45, -0.4], hipRot: [0, 0.3, 0], spine: [0, 0.7, 0], head: [0, 0.5, 0],
  hand: [-0.5, 2.1, 1.4], blade: [0.05, -0.95, 0.15], footR: [-0.6, 0.05, -1.7], footL: [0.7, 0, 0.8],
});
const leap = pose(guard, {
  hip: [0, 2.7, 0], hipRot: [0, -0.1, 0], spine: [0, -0.4, 0], head: [0, 0.2, 0],
  hand: [-0.3, 6.6, -0.1], blade: [0, 0.4, -0.9], edge: [0, 1, 0], elbowR: -0.8, elbowL: -0.8,
  footR: [-0.5, 0.9, -1.4], footL: [0.5, 1.3, 0.5],
});
const stab = pose(guard, {
  hip: [0, 2.5, 0], hipRot: [0, 0.4, 0], spine: [0, 0.5, 0], head: [0, -0.4, 0],
  hand: [0, 4.0, 2.1], blade: [0, 0.05, 1], edge: [0, 1, 0], footR: [-0.5, 0.5, -1.3], footL: [0.6, 0.9, 0.6],
});
const calm = pose(guard, {
  hip: [0, 2.8, 0], hipRot: [0.25, 0, 0], spine: [0, 0, 0], head: [-0.2, 0.05, 0],
  hand: [-1.35, 2.35, 0.4], blade: [-0.3, -0.85, 0.35], grip: 0, left: [1.2, 2.3, 0.2],
});

const cutAWind = pose(guard, {
  hip: [0, 2.5, 0.1], hipRot: [-0.5, 0.05, 0], spine: [-0.7, 0.05, 0], head: [0.9, 0, 0],
  hand: [-2.1, 4.9, 0.3], blade: [-0.5, 0.75, -0.45], edge: [0.6, 0, 1], grip: 0, left: [1.2, 3.6, 1.6], footL: [0.7, 0, 1.2],
});
const cutAHit = pose(cutAWind, {
  hip: [0, 2.3, 0.5], hipRot: [0.3, 0.2, 0], spine: [0.5, 0.25, 0], head: [-0.6, -0.1, 0],
  hand: [0.1, 3.3, 2.4], blade: [0.35, 0.0, 0.93], edge: [1, -0.5, 0], left: [1.8, 2.8, -0.4], footL: [0.7, 0, 1.6], footR: [-0.75, 0.05, -1.4],
});
const cutAThrough = pose(cutAHit, { hipRot: [0.6, 0.2, 0], spine: [0.95, 0.25, 0], head: [-1.2, 0, 0], hand: [1.75, 2.5, 1.2], blade: [0.9, -0.3, -0.2], edge: [0, -0.4, -1] });
const cutBHit = pose(cutAHit, {
  hipRot: [0, 0.15, 0], spine: [0.05, 0.2, 0], head: [0, -0.1, 0], hand: [-0.1, 3.7, 2.4], blade: [-0.25, 0.12, 0.95], edge: [-1, 0.2, 0], left: [1.9, 3.0, 0.2],
});
const cutBThrough = pose(cutBHit, { hipRot: [-0.5, 0.1, 0], spine: [-0.8, 0.1, 0], head: [1.1, 0, 0], hand: [-2.3, 4.3, 0.9], blade: [-0.85, 0.45, -0.1], edge: [0, 0.3, -1] });
const cutCWind = pose(cutAWind, {
  hip: [0, 2.75, 0.1], hipRot: [0, -0.1, 0], spine: [0, -0.35, 0], head: [0, 0.2, 0], hand: [-0.3, 6.4, 0.1], blade: [0, 0.5, -0.86], edge: [0, 1, 0.4], grip: 1, elbowR: -0.8, elbowL: -0.8,
});
const cutCHit = pose(cutCWind, {
  hip: [0, 2.15, 0.6], hipRot: [0, 0.3, 0], spine: [0, 0.55, 0], head: [0, -0.5, 0], hand: [-0.15, 3.2, 2.5], blade: [0, 0.0, 1], edge: [0, -1, 0], footL: [0.7, 0, 1.7], footR: [-0.75, 0.05, -1.5], elbowR: 0, elbowL: 0,
});
const cutCThrough = pose(cutCHit, { hip: [0, 1.95, 0.6], spine: [0, 0.75, 0], hand: [0, 1.95, 2.1], blade: [0, -0.4, 0.9] });

export const PLAYER = { guard, calm };
export const PLAYER_PARRY: Record<Attack | 'none', readonly Key[]> = {
  sweep: [key(0.05, 'out', parrySweep), key(0.3, 'lin', parrySweep)],
  slam: [key(0.05, 'out', parrySlam), key(0.3, 'lin', parrySlam)],
  lunge: [key(0.05, 'out', parryLunge), key(0.3, 'lin', parryLunge)],
  none: [key(0.05, 'out', parrySweep), key(0.15, 'out', whiff), key(0.3, 'io', guard)],
};
/** Each cut lands at COMBAT.cutAt; the through pose doubles as the next cut's wind-up. */
const cut = (wind: Pose, hit: Pose, through: Pose): readonly Key[] => [key(0.075, 'out', wind), key(0.14, 'in', hit), key(0.2, 'out', through), key(0.29, 'lin', through), key(0.5, 'io', guard)];
export const PLAYER_CUTS: readonly (readonly Key[])[] = [cut(cutAWind, cutAHit, cutAThrough), cut(cutAThrough, cutBHit, cutBThrough), cut(cutCWind, cutCHit, cutCThrough)];
export const PLAYER_RIPOSTE: readonly Key[] = [key(0.14, 'snap', riposte), key(0.4, 'lin', riposte), key(0.9, 'io', guard)];
export const PLAYER_HURT: readonly Key[] = [key(0.09, 'snap', struckP), key(0.28, 'lin', struckP), key(0.62, 'io', guard)];
export const PLAYER_DOWN: readonly Key[] = [key(0.1, 'snap', struckP), key(0.7, 'in', downP)];
export const PLAYER_FINISH: readonly Key[] = [
  key(0.14, 'snap', riposte), key(0.75, 'io', guard), key(1.1, 'out', leap), key(1.24, 'lin', leap), key(1.34, 'in', stab), key(1.75, 'lin', stab), key(2.3, 'io', calm),
];
