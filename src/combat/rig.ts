import { Matrix4, Quaternion, Vector3 } from 'three';

/** One skeleton layout drives the boss and (scaled down) the player. */
export const J = {
  hips: 0, spine: 1, mid: 2, chest: 3, neck: 4, head: 5,
  uarmR: 6, farmR: 7, handR: 8, uarmL: 9, farmL: 10, handL: 11,
  thighR: 12, shinR: 13, footR: 14, thighL: 15, shinL: 16, footL: 17,
  blade: 18, cape: 19,
} as const;
export const CAPE_STRIPS = 5;
export const CAPE_SEGS = 5;
export const JOINTS = J.cape + CAPE_STRIPS * CAPE_SEGS;

export const DIM = {
  spineY: [0.3, 0.4, 0.45], neckY: 0.95, headY: 0.25,
  shoulderX: 1.12, shoulderY: 0.7, uarm: 1.3, farm: 1.25,
  hipX: 0.5, hipY: -0.1, thigh: 1.45, shin: 1.4, ankle: 0.3,
  handle: 0.55, capeSeg: 0.82,
};

/** Pose parameters: everything is in rig space, hands and feet are IK targets. */
export const P = {
  hip: 0, hipYaw: 3, hipPitch: 4, hipRoll: 5,
  spYaw: 6, spPitch: 7, spRoll: 8,
  hdYaw: 9, hdPitch: 10, hdRoll: 11,
  handR: 12, bladeQ: 15, handL: 19, grip: 22,
  footR: 23, footRYaw: 26, footL: 27, footLYaw: 30,
  elbowR: 31, elbowL: 32,
} as const;
export const POSE_SIZE = 33;
export type Pose = Float32Array;

const qa = new Quaternion(), qb = new Quaternion();
const m1 = new Matrix4();
const ZERO = new Vector3();

/** Blade orientation: local +Y runs to the tip, local +Z is the cutting edge. */
export function bladeQuat(dir: Vector3, edge: Vector3, out: Quaternion): Quaternion {
  const y = dir.clone().normalize();
  const x = new Vector3().crossVectors(y, edge).normalize();
  const z = new Vector3().crossVectors(x, y);
  return out.setFromRotationMatrix(m1.makeBasis(x, y, z));
}

export function blendPose(a: Pose, b: Pose, k: number, out: Pose): void {
  for (let i = 0; i < POSE_SIZE; i++) out[i] = a[i] + (b[i] - a[i]) * k;
  qa.fromArray(a, P.bladeQ);
  qb.fromArray(b, P.bladeQ);
  qa.slerp(qb, k).toArray(out, P.bladeQ);
}

const X = new Vector3(), Y = new Vector3(), Z = new Vector3();
/** Limb joints point down local -Y; `front` picks the local +Z side. */
function limb(out: Matrix4, origin: Vector3, to: Vector3, front: Vector3): void {
  Y.subVectors(origin, to).normalize();
  X.crossVectors(Y, front).normalize();
  Z.crossVectors(X, Y);
  out.makeBasis(X, Y, Z).setPosition(origin);
}

const dir = new Vector3(), pole = new Vector3();
function twoBone(s: Vector3, t: Vector3, a: number, b: number, bend: Vector3, elbow: Vector3, end: Vector3): void {
  dir.subVectors(t, s);
  const d = Math.min(Math.max(dir.length(), Math.abs(a - b) + 0.05), (a + b) * 0.998);
  dir.normalize();
  pole.copy(bend).addScaledVector(dir, -bend.dot(dir)).normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  const off = Math.sqrt(Math.max(a * a - along * along, 0));
  elbow.copy(s).addScaledVector(dir, along).addScaledVector(pole, off);
  end.copy(s).addScaledVector(dir, d);
}

const s = new Vector3(), t = new Vector3(), e = new Vector3(), w = new Vector3();
const bend = new Vector3(), front = new Vector3();
const rot = new Quaternion(), step = new Quaternion(), hipQ = new Quaternion(), chestQ = new Quaternion();
const pos = new Vector3(), tmpV = new Vector3();

function euler(q: Quaternion, yaw: number, pitch: number, roll: number): Quaternion {
  // yaw * pitch * roll
  const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2);
  const cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
  const cr = Math.cos(roll / 2), sr = Math.sin(roll / 2);
  return q.set(
    cy * sp * cr + sy * cp * sr, sy * cp * cr - cy * sp * sr,
    cy * cp * sr - sy * sp * cr, cy * cp * cr + sy * sp * sr,
  );
}

/** Solves the pose into rig-space joint matrices (everything except the cape). */
export function solveRig(p: Pose, out: Matrix4[]): void {
  pos.set(p[0], p[1], p[2]);
  euler(hipQ, p[P.hipYaw], p[P.hipPitch], p[P.hipRoll]);
  out[J.hips].makeRotationFromQuaternion(hipQ).setPosition(pos);
  rot.copy(hipQ);
  euler(step, p[P.spYaw] / 3, p[P.spPitch] / 3, p[P.spRoll] / 3);
  for (let i = 0; i < 3; i++) {
    pos.add(t.set(0, DIM.spineY[i], 0).applyQuaternion(rot));
    rot.multiply(step);
    out[J.spine + i].makeRotationFromQuaternion(rot).setPosition(pos);
  }
  chestQ.copy(rot);
  const chest = out[J.chest];
  pos.add(t.set(0, DIM.neckY, 0).applyQuaternion(rot));
  euler(step, p[P.hdYaw] / 2, p[P.hdPitch] / 2, p[P.hdRoll] / 2);
  rot.multiply(step);
  out[J.neck].makeRotationFromQuaternion(rot).setPosition(pos);
  pos.add(t.set(0, DIM.headY, 0).applyQuaternion(rot));
  rot.multiply(step);
  out[J.head].makeRotationFromQuaternion(rot).setPosition(pos);

  // Right arm carries the blade.
  s.set(-DIM.shoulderX, DIM.shoulderY, 0).applyMatrix4(chest);
  t.set(p[P.handR], p[P.handR + 1], p[P.handR + 2]);
  bend.set(-0.75, -0.35 - p[P.elbowR], -0.6).applyQuaternion(chestQ);
  twoBone(s, t, DIM.uarm, DIM.farm, bend, e, w);
  front.copy(bend).negate();
  limb(out[J.uarmR], s, e, front);
  limb(out[J.farmR], e, w, front);
  qa.fromArray(p, P.bladeQ).normalize();
  out[J.blade].makeRotationFromQuaternion(qa).setPosition(w);
  out[J.handR].copy(out[J.blade]);

  // Left arm either grips the same handle or follows its own target.
  const grip = p[P.grip];
  t.set(0, -DIM.handle, 0).applyQuaternion(qa).add(w);
  t.lerp(e.set(p[P.handL], p[P.handL + 1], p[P.handL + 2]), 1 - grip);
  s.set(DIM.shoulderX, DIM.shoulderY, 0).applyMatrix4(chest);
  bend.set(0.75, -0.35 - p[P.elbowL], -0.6).applyQuaternion(chestQ);
  twoBone(s, t, DIM.uarm, DIM.farm, bend, e, w);
  front.copy(bend).negate();
  limb(out[J.uarmL], s, e, front);
  limb(out[J.farmL], e, w, front);
  if (grip > 0.5) out[J.handL].copy(out[J.blade]).setPosition(w);
  else limb(out[J.handL], w, t.copy(w).add(tmpV.subVectors(w, e)), front);

  leg(p, out, -1, P.footR, J.thighR);
  leg(p, out, 1, P.footL, J.thighL);
}

function leg(p: Pose, out: Matrix4[], side: number, foot: number, joint: number): void {
  s.set(side * DIM.hipX, DIM.hipY, 0).applyMatrix4(out[J.hips]);
  t.set(p[foot], p[foot + 1] + DIM.ankle, p[foot + 2]);
  const yaw = p[foot + 3];
  bend.set(Math.sin(yaw) + side * 0.15, 0.1, Math.cos(yaw));
  twoBone(s, t, DIM.thigh, DIM.shin, bend, e, w);
  limb(out[joint], s, e, bend);
  limb(out[joint + 1], e, w, bend);
  out[joint + 2].makeRotationY(yaw).setPosition(w);
}

export function makeJoints(): Matrix4[] {
  return Array.from({ length: JOINTS }, () => new Matrix4());
}

/** Deterministic verlet cloth strips hanging from the chest; works for the cape and the scarf. */
export class Cape {
  private pos: Vector3[] = [];
  private old: Vector3[] = [];
  private anchor = new Vector3();
  private back = new Vector3();
  private side = new Vector3();
  private fresh = true;
  private strips: number;
  private seg: number;

  constructor(strips: number, seg: number, private readonly spread: number, private readonly top: Vector3) {
    this.strips = strips;
    this.seg = seg;
    for (let i = 0; i < strips * (CAPE_SEGS + 1); i++) {
      this.pos.push(new Vector3());
      this.old.push(new Vector3());
    }
  }

  reset(): void {
    this.fresh = true;
  }

  step(joints: Matrix4[], time: number, dt: number): void {
    const chest = joints[J.chest];
    this.side.setFromMatrixColumn(chest, 0);
    // Flattened, so leaning forward never lifts the cloth.
    this.back.setFromMatrixColumn(chest, 2).negate().setY(0).normalize();
    const n = CAPE_SEGS + 1;
    for (let c = 0; c < this.strips; c++) {
      const u = this.strips === 1 ? 0 : (c / (this.strips - 1)) * 2 - 1;
      this.anchor.set(u * this.spread, this.top.y - Math.abs(u) * 0.12, this.top.z + Math.abs(u) * 0.12).applyMatrix4(chest);
      const base = c * n;
      if (this.fresh) {
        for (let i = 0; i < n; i++) {
          this.pos[base + i].copy(this.anchor).addScaledVector(this.back, i * 0.12);
          this.pos[base + i].y -= i * this.seg;
          this.old[base + i].copy(this.pos[base + i]);
        }
      }
      this.pos[base].copy(this.anchor);
      for (let i = 1; i < n; i++) {
        const p = this.pos[base + i], o = this.old[base + i];
        const wind = Math.sin(time * 1.9 + c * 1.3 + i * 0.7) * 1.8 + Math.sin(time * 4.3 + c * 2.1 - i) * 0.9;
        const vx = (p.x - o.x) * 0.985, vy = (p.y - o.y) * 0.985, vz = (p.z - o.z) * 0.985;
        o.copy(p);
        p.x += vx + (this.side.x * wind + this.back.x * 2.6 + u * 0.8) * dt * dt;
        p.y += vy - 15 * dt * dt;
        p.z += vz + (this.side.z * wind + this.back.z * 2.6) * dt * dt;
      }
      for (let k = 0; k < 5; k++) {
        for (let i = 1; i < n; i++) {
          const a = this.pos[base + i - 1], b = this.pos[base + i];
          t.subVectors(b, a);
          const len = t.length() || 1;
          const fix = (len - this.seg) / len;
          if (i === 1) b.addScaledVector(t, -fix);
          else {
            a.addScaledVector(t, fix * 0.5);
            b.addScaledVector(t, -fix * 0.5);
          }
          // Stay behind the legs and above the floor.
          const inside = e.subVectors(b, this.anchor).dot(this.back) - 0.1 - i * 0.03;
          if (inside < 0) b.addScaledVector(this.back, -inside);
          // Heavy cloth: it can billow but never flies up past its own hem.
          b.y = Math.max(0.06, Math.min(b.y, a.y - this.seg * 0.12));
        }
      }
      for (let i = 0; i < CAPE_SEGS; i++) {
        limb(joints[J.cape + c * CAPE_SEGS + i], this.pos[base + i], this.pos[base + i + 1], front.copy(this.back).negate());
      }
    }
    // Unused strips collapse onto the chest so they never show.
    for (let c = this.strips; c < CAPE_STRIPS; c++)
      for (let i = 0; i < CAPE_SEGS; i++) joints[J.cape + c * CAPE_SEGS + i].makeScale(0, 0, 0).setPosition(ZERO);
    this.fresh = false;
  }
}
