import { Bone, BufferAttribute, BufferGeometry, LineSegments, Material, Matrix4, Object3D, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAPE_SEGS, J, JOINTS } from '../combat/rig';
import { finish } from './geometry';
import type { Part, Slot } from './parts';

const IDENTITY = new Matrix4();

function skin(g: BufferGeometry, joint: number): BufferGeometry {
  const n = g.attributes.position.count;
  const idx = new Uint16Array(n * 4), w = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    idx[i * 4] = joint;
    w[i * 4] = 1;
  }
  g.setAttribute('skinIndex', new Uint16BufferAttribute(idx, 4));
  g.setAttribute('skinWeight', new BufferAttribute(w, 4));
  return g;
}

/** A tattered cloth strip whose rows blend between neighbouring cape joints. */
function strip(index: number, seg: number, width: number, d: number, tatter: number): BufferGeometry {
  const across = [1, 2, 3, 6, 8][d], down = CAPE_SEGS * [1, 1, 3, 5, 6][d];
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= down; i++)
    for (let j = 0; j <= across; j++) {
      const v = i / down, u = (j / across) * 2 - 1;
      const rag = v > 0.7 ? Math.sin(j * 4.7 + index * 2.3) * tatter * (v - 0.7) * 3.3 : 0;
      const w = width * (1 + v * 0.45) * (v > 0.99 ? 0.75 : 1);
      pos.push(u * w, -(v * CAPE_SEGS * seg) + rag, d >= 2 ? Math.cos(u * 3.1 + index) * 0.07 * (0.4 + v) : 0);
      uv.push(u * width, v * CAPE_SEGS * seg);
    }
  for (let i = 0; i < down; i++)
    for (let j = 0; j < across; j++) {
      const a = i * (across + 1) + j, b = a + across + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const raw = new BufferGeometry();
  raw.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  raw.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  raw.setIndex(idx);
  const g = finish(raw, d >= 2);
  const p = g.attributes.position, n = p.count;
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  const base = J.cape + index * CAPE_SEGS;
  for (let i = 0; i < n; i++) {
    const f = Math.min(CAPE_SEGS - 0.001, Math.max(0, -p.getY(i) / seg));
    const c = Math.floor(f), t = f - c;
    const other = Math.min(CAPE_SEGS - 1, Math.max(0, t < 0.5 ? c - 1 : c + 1));
    const w = Math.abs(t - 0.5);
    si[i * 4] = base + c;
    si[i * 4 + 1] = base + other;
    sw[i * 4] = 1 - w;
    sw[i * 4 + 1] = w;
  }
  g.setAttribute('skinIndex', new Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new BufferAttribute(sw, 4));
  return g;
}

/** Rigid parts are authored in joint space; cape rows are authored in strip space. */
function boneInverses(seg: number): Matrix4[] {
  return Array.from({ length: JOINTS }, (_, i) =>
    i < J.cape ? IDENTITY.clone() : new Matrix4().makeTranslation(0, ((i - J.cape) % CAPE_SEGS) * seg, 0));
}

/** Line segments that skin exactly like a mesh, for the vector era. */
export class SkinnedLines extends LineSegments {
  readonly isSkinnedMesh = true;
  readonly bindMatrix = new Matrix4();
  readonly bindMatrixInverse = new Matrix4();
  constructor(geometry: BufferGeometry, material: Material, readonly skeleton: Skeleton) {
    super(geometry, material);
    this.frustumCulled = false;
  }
}

const key = new Vector3();
/** Feature edges of a non-indexed geometry, keeping the skin attributes of the vertices they use. */
export function featureEdges(g: BufferGeometry, angle: number, minLength = 0): BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g;
  const p = src.attributes.position;
  const limit = Math.cos(angle);
  const ids = new Map<string, number>();
  const id = (i: number) => {
    key.fromBufferAttribute(p, i);
    const k = `${Math.round(key.x * 1e3)},${Math.round(key.y * 1e3)},${Math.round(key.z * 1e3)},${src.attributes.skinIndex ? src.attributes.skinIndex.getX(i) : 0}`;
    let v = ids.get(k);
    if (v === undefined) ids.set(k, (v = ids.size));
    return v;
  };
  const edges = new Map<string, { a: number; b: number; n: Vector3; keep: boolean; count: number }>();
  const A = new Vector3(), B = new Vector3(), C = new Vector3();
  for (let i = 0; i < p.count; i += 3) {
    const v = [id(i), id(i + 1), id(i + 2)];
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;
    A.fromBufferAttribute(p, i);
    B.fromBufferAttribute(p, i + 1).sub(A);
    C.fromBufferAttribute(p, i + 2).sub(A);
    const n = new Vector3().crossVectors(B, C).normalize();
    for (let e = 0; e < 3; e++) {
      const x = v[e], y = v[(e + 1) % 3];
      const k = x < y ? `${x}_${y}` : `${y}_${x}`;
      const hit = edges.get(k);
      if (!hit) edges.set(k, { a: i + e, b: i + ((e + 1) % 3), n, keep: true, count: 1 });
      else {
        hit.count++;
        hit.keep = hit.count > 2 || hit.n.dot(n) < limit;
      }
    }
  }
  const pick: number[] = [];
  for (const e of edges.values()) {
    if (!e.keep) continue;
    A.fromBufferAttribute(p, e.a);
    B.fromBufferAttribute(p, e.b);
    if (A.distanceTo(B) >= minLength) pick.push(e.a, e.b);
  }
  const out = new BufferGeometry();
  for (const name of ['position', 'skinIndex', 'skinWeight'] as const) {
    const at = src.attributes[name];
    if (!at) continue;
    const size = at.itemSize;
    const arr = name === 'skinIndex' ? new Uint16Array(pick.length * size) : new Float32Array(pick.length * size);
    pick.forEach((v, i) => { for (let c = 0; c < size; c++) arr[i * size + c] = at.getComponent(v, c); });
    out.setAttribute(name, new BufferAttribute(arr, size));
  }
  return out;
}

export interface BodyOptions {
  parts: Part[];
  detail: number;
  strips: number;
  stripSeg: number;
  stripWidth: number;
  material: (slot: Slot) => Material;
  /** When set, a skinned line pass is added over each slot. */
  lines?: (slot: Slot) => Material;
  lineAngle?: number;
  shadows?: boolean;
}

/** One fighter as seen by one era: a skinned mesh per material slot, driven by the master pose. */
export class Body {
  readonly root = new Object3D();
  readonly meshes = new Map<Slot, Object3D[]>();
  readonly bones: Bone[];
  readonly skeleton: Skeleton;

  constructor(o: BodyOptions) {
    this.bones = Array.from({ length: JOINTS }, () => {
      const b = new Bone();
      b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false;
      return b;
    });
    this.skeleton = new Skeleton(this.bones, boneInverses(o.stripSeg));
    this.root.matrixAutoUpdate = false;
    const bySlot = new Map<Slot, BufferGeometry[]>();
    const push = (s: Slot, g: BufferGeometry) => {
      const list = bySlot.get(s);
      if (list) list.push(g);
      else bySlot.set(s, [g]);
    };
    for (const p of o.parts) push(p.slot, skin(p.geo, p.joint));
    for (let i = 0; i < o.strips; i++) push('cloth', strip(i, o.stripSeg, o.stripWidth, o.detail, 0.55));
    for (const [slot, list] of bySlot) {
      const geo = mergeGeometries(list);
      const mesh = new SkinnedMesh(geo, o.material(slot));
      mesh.bind(this.skeleton, IDENTITY);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = o.shadows ?? false;
      this.root.add(mesh);
      const made: Object3D[] = [mesh];
      if (o.lines) {
        const line = new SkinnedLines(featureEdges(geo, o.lineAngle ?? 0.5), o.lines(slot), this.skeleton);
        this.root.add(line);
        made.push(line);
      }
      this.meshes.set(slot, made);
    }
  }

  /** Copies the master pose. This is the only link between a view and the simulation. */
  copy(joints: readonly Matrix4[]): void {
    for (let i = 0; i < JOINTS; i++) this.bones[i].matrixWorld.copy(joints[i]);
  }

  /** Hides every slot that belongs to the body, keeping the procedural blade visible. */
  hideBody(keepBlade: boolean): void {
    this.root.visible = keepBlade;
    if (!keepBlade) return;
    for (const list of this.meshes.values())
      for (const o of list) {
        const g = (o as SkinnedMesh).geometry as BufferGeometry;
        const joint = g.attributes.skinIndex, pos = g.attributes.position;
        for (let i = 0; i < pos.count; i++) if (joint.getX(i) !== J.blade) pos.setXYZ(i, 0, -1e4, 0);
        // A vertex pinned to one point draws nothing.
        pos.needsUpdate = true;
      }
  }
}
