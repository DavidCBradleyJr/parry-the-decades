import { BoxGeometry, BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, Euler, IcosahedronGeometry, Matrix4, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** One cross-section of a loft: height, radii, optional offsets and squareness (2 = ellipse). */
export interface Section { y: number; rx: number; rz: number; x?: number; z?: number; p?: number }

const cat = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

function build(pos: number[], uv: number[], index: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  return g;
}

/** Skins a closed tube through a stack of cross-sections. Low `radial` gives low-poly with the same outline. */
export function loft(secs: Section[], radial: number, sub: number): BufferGeometry {
  const rows: Required<Section>[] = [];
  const full = secs.map((s) => ({ x: 0, z: 0, p: 2.4, ...s }));
  const at = (i: number) => full[Math.min(full.length - 1, Math.max(0, i))];
  for (let i = 0; i < full.length - 1; i++) {
    for (let k = 0; k < sub; k++) {
      const t = k / sub, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      const mix = (f: keyof Section) => cat(a[f], b[f], c[f], d[f], t);
      rows.push({ y: mix('y'), rx: Math.max(0.001, mix('rx')), rz: Math.max(0.001, mix('rz')), x: mix('x'), z: mix('z'), p: Math.max(1.5, mix('p')) });
    }
  }
  rows.push(full[full.length - 1]);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const girth = Math.max(1, Math.round(Math.max(...full.map((s) => s.rx + s.rz)) * 3.1));
  for (const r of rows) {
    for (let j = 0; j <= radial; j++) {
      const a = ((j + 0.5) / radial) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const m = (Math.abs(c) ** r.p + Math.abs(s) ** r.p) ** (-1 / r.p);
      pos.push(r.x + c * m * r.rx, r.y, r.z + s * m * r.rz);
      uv.push((j / radial) * girth, r.y);
    }
  }
  const n = radial + 1;
  const up = rows[rows.length - 1].y > rows[0].y;
  const tri = (a: number, b: number, c: number) => (up ? idx.push(a, b, c) : idx.push(a, c, b));
  for (let i = 0; i < rows.length - 1; i++)
    for (let j = 0; j < radial; j++) {
      const a = i * n + j;
      tri(a, a + n, a + 1);
      tri(a + 1, a + n, a + n + 1);
    }
  for (const [row, flip] of [[0, false], [rows.length - 1, true]] as const) {
    const r = rows[row], c = pos.length / 3;
    pos.push(r.x, r.y, r.z);
    uv.push(0.5, r.y);
    for (let j = 0; j < radial; j++) {
      const a = row * n + j;
      if (flip) tri(c, a + 1, a);
      else tri(c, a, a + 1);
    }
  }
  return build(pos, uv, idx);
}

/** A thick plate hanging down from y=0, wrapped around the Y axis and flared outward. */
export function plate(o: { top: number; bottom: number; h: number; radius: number; flare?: number; thick?: number; point?: number; segs: number; rows: number }): BufferGeometry {
  const { top, bottom, h, radius, flare = 0, thick = 0.07, point = 0, segs, rows } = o;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const n = segs + 1, m = rows + 1;
  for (let side = 0; side < 2; side++)
    for (let i = 0; i < m; i++)
      for (let j = 0; j < n; j++) {
        const v = i / rows, u = (j / segs) * 2 - 1;
        const w = top + (bottom - top) * v;
        const r = radius + flare * v * v - side * thick;
        const a = (u * w) / radius;
        pos.push(Math.sin(a) * r, -v * h - (1 - Math.abs(u)) * point * v, Math.cos(a) * r - radius);
        uv.push(u * w, v * h);
      }
  const q = (a: number, b: number, c: number, d: number) => idx.push(a, b, c, c, b, d);
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < segs; j++) {
      const a = i * n + j, k = n * m;
      q(a, a + n, a + 1, a + n + 1);
      q(k + a, k + a + 1, k + a + n, k + a + n + 1);
    }
  const k = n * m;
  for (let j = 0; j < segs; j++) {
    q(j, j + 1, k + j, k + j + 1);
    const b = rows * n + j;
    q(b, k + b, b + 1, k + b + 1);
  }
  for (let i = 0; i < rows; i++) {
    const a = i * n, b = a + segs;
    q(a, k + a, a + n, k + a + n);
    q(b, b + n, k + b, k + b + n);
  }
  return build(pos, uv, idx);
}

/** Tapered horn or spike swept along a curve. */
export function horn(points: [number, number, number][], r0: number, r1: number, radial: number, steps: number, ridges = 0): BufferGeometry {
  const pts = points.map((p) => new Vector3(...p));
  const at = (i: number) => pts[Math.min(pts.length - 1, Math.max(0, i))];
  const point = (t: number) => {
    const f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), k = f - i;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    return new Vector3(cat(a.x, b.x, c.x, d.x, k), cat(a.y, b.y, c.y, d.y, k), cat(a.z, b.z, c.z, d.z, k));
  };
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let nrm = new Vector3(0, 0, 1);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, c = point(t);
    const tan = point(Math.min(1, t + 0.01)).sub(point(Math.max(0, t - 0.01))).normalize();
    nrm = nrm.addScaledVector(tan, -nrm.dot(tan)).normalize();
    const bin = new Vector3().crossVectors(tan, nrm);
    const r = (r0 + (r1 - r0) * t ** 0.85) * (1 + ridges * 0.09 * Math.max(0, Math.sin(t * 46)) * (1 - t));
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const v = c.clone().addScaledVector(nrm, Math.cos(a) * r).addScaledVector(bin, Math.sin(a) * r);
      pos.push(v.x, v.y, v.z);
      uv.push(j / radial, t * 3);
    }
  }
  const n = radial + 1;
  for (let i = 0; i < steps; i++)
    for (let j = 0; j < radial; j++) {
      const a = i * n + j;
      idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
    }
  return build(pos, uv, idx);
}

/** Blade slab: outline rows of [y, back x, edge x] with a raised centre ridge. Local +Z is the edge. */
export function bladeSlab(rows: [number, number, number][], thick: number, inset = 0): BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const [y, back, front] of rows) {
    const mid = back + (front - back) * 0.42;
    const ring: [number, number][] = [[0, back + inset], [thick, back + inset + 0.05], [thick * 0.86, mid], [0, front - inset], [-thick * 0.86, mid], [-thick, back + inset + 0.05]];
    ring.forEach(([x, z]) => {
      pos.push(x, y, z);
      uv.push(z, y);
    });
  }
  for (let i = 0; i < rows.length - 1; i++)
    for (let j = 0; j < 6; j++) {
      const a = i * 6 + j, b = i * 6 + ((j + 1) % 6);
      idx.push(a, a + 6, b, b, a + 6, b + 6);
    }
  const last = (rows.length - 1) * 6;
  for (let j = 1; j < 5; j++) {
    idx.push(0, j, j + 1);
    idx.push(last, last + j + 1, last + j);
  }
  return build(pos, uv, idx);
}

export const box = (w: number, h: number, d: number) => new BoxGeometry(w, h, d);
export const cone = (r: number, h: number, n: number) => new ConeGeometry(r, h, n);
export const tube = (r0: number, r1: number, h: number, n: number) => new CylinderGeometry(r0, r1, h, n);
export const ball = (r: number, n: number) => new SphereGeometry(r, n, Math.max(3, n >> 1));
export const rock = (r: number, detail: number) => new IcosahedronGeometry(r, detail);
export const ring = (r: number, w: number, a: number, b: number) => new TorusGeometry(r, w, a, b);

const mat = new Matrix4();
export function place(g: BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s: number | [number, number, number] = 1): BufferGeometry {
  const sc = typeof s === 'number' ? new Vector3(s, s, s) : new Vector3(...s);
  g.applyMatrix4(mat.compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz, 'YXZ')), sc));
  if (sc.x * sc.y * sc.z < 0) flip(g);
  return g;
}

export function flip(g: BufferGeometry): void {
  if (!g.index) return;
  const a = g.index.array;
  for (let i = 0; i < a.length; i += 3) [a[i], a[i + 2]] = [a[i + 2], a[i]];
}

/** Strips to position/uv/normal, non-indexed, with flat or creased shading so parts merge cleanly. */
export function finish(g: BufferGeometry, smooth: boolean): BufferGeometry {
  g.deleteAttribute('normal');
  let out: BufferGeometry;
  if (smooth) {
    const welded = mergeVertices(g, 1e-4);
    welded.computeVertexNormals();
    out = toCreasedNormals(welded, 0.62);
  } else {
    out = g.index ? g.toNonIndexed() : g;
    out.computeVertexNormals();
  }
  return out;
}
