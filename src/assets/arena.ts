import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BRAZIERS, COALS_Y } from '../render/fire';
import { bladeSlab, box, finish, loft, place, rock, tube } from '../boss/geometry';

export type ArenaSlot = 'floor' | 'stone' | 'metal' | 'far';

function rng(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** One layout for every era, so the ruins line up exactly across the wipe. */
interface Layout {
  pillars: { a: number; r: number; h: number; w: number; broken: boolean }[];
  wall: { a: number; h: number; gap: boolean; j: number }[];
  rubble: { x: number; z: number; s: number; r: number }[];
  swords: { a: number; r: number; tilt: number; yaw: number; s: number }[];
  towers: { a: number; r: number; h: number; w: number }[];
}

const layout: Layout = (() => {
  const r = rng(1986);
  const between = (a: number, b: number) => a + (b - a) * r();
  const pillars: Layout['pillars'] = [];
  // Angle 0 is behind the boss (-Z); the camera sits at PI and keeps a clear view.
  for (const [a, h, broken] of [[-0.62, 8.6, false], [0.62, 6.4, true], [-1.02, 5.2, true], [1.02, 9.4, false], [-1.46, 8.8, false], [1.46, 3.4, true], [-1.95, 4.2, true], [1.95, 8.2, false]] as const)
    pillars.push({ a, r: 11.4, h, w: 0.62, broken });
  const wall: Layout['wall'] = [];
  for (let i = 0; i < 44; i++) {
    const a = ((i + 0.5) / 44) * Math.PI * 2 - Math.PI;
    if (Math.abs(a) > 2.55 || Math.abs(a) < 0.36) continue;
    wall.push({ a, h: 2.2 + Math.abs(Math.sin(i * 1.7) * 2.2 + Math.sin(i * 0.6) * 1.8), gap: i % 7 === 3, j: r() });
  }
  const rubble: Layout['rubble'] = [];
  for (let i = 0; i < 64; i++) {
    const a = between(-2.5, 2.5), d = between(6.2, 13.4);
    rubble.push({ x: Math.sin(a) * d, z: -Math.cos(a) * d, s: 0.12 + r() ** 3 * 0.8, r: r() * 6 });
  }
  const swords: Layout['swords'] = [];
  for (const [a, d, s] of [[-0.85, 7.4, 1], [0.8, 8.2, 1.25], [1.25, 6.9, 0.85], [-1.35, 8.4, 1.15], [0.36, 9.4, 1.05], [-0.4, 9.8, 0.9], [1.75, 8.6, 1.2]] as const)
    swords.push({ a, r: d, tilt: between(-0.32, 0.32), yaw: r() * 6, s });
  const towers: Layout['towers'] = [];
  for (let i = 0; i < 13; i++) towers.push({ a: -1.45 + i * 0.24 + between(-0.05, 0.05), r: between(48, 74), h: between(9, 30), w: between(2.5, 5.5) });
  return { pillars, wall, rubble, swords, towers };
})();

/** World-aligned box UVs, so stone keeps one texel density everywhere. */
function boxUV(g: BufferGeometry, scale: number): BufferGeometry {
  const p = g.attributes.position, n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (ay > ax && ay > az) uv.set([x * scale, z * scale], i * 2);
    else if (ax > az) uv.set([z * scale, y * scale], i * 2);
    else uv.set([x * scale, y * scale], i * 2);
  }
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  return g;
}

const v = new Vector3();
function roughen(g: BufferGeometry, amount: number, seed: number, above = -Infinity): BufferGeometry {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    if (v.y < above) continue;
    const h = Math.sin(v.x * 7.1 + seed) * 1.3 + Math.sin(v.y * 6.3 + seed * 2.1) + Math.sin(v.z * 8.7 + seed * 0.7) * 1.2;
    v.multiplyScalar(1 + h * amount);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

const RINGS = [0.0, 1.25, 2.35, 3.55, 4.85, 6.25, 7.75, 9.4, 11.2, 13.2];

function floorStones(d: number): BufferGeometry[] {
  const r = rng(77), out: BufferGeometry[] = [];
  const rings = d < 2 ? [0, 1.25, 3.55, 6.25, 9.4, 13.2] : RINGS;
  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i], r1 = rings[i + 1];
    const n = i === 0 ? 8 : Math.round(((r0 + r1) * Math.PI) / (d < 2 ? 2.6 : 1.45));
    const arc = d < 2 ? 1 : 3;
    for (let j = 0; j < n; j++) {
      const gap = d < 2 ? 0 : 0.022, a0 = ((j + (i % 2) * 0.5) / n) * Math.PI * 2, a1 = a0 + (Math.PI * 2) / n;
      const lift = d < 2 ? 0 : -r() * 0.022, tx = d < 2 ? 0 : (r() - 0.5) * 0.012, tz = d < 2 ? 0 : (r() - 0.5) * 0.012;
      const pos: number[] = [], idx: number[] = [];
      const bevel = d >= 3 ? 0.03 : 0;
      const ringOf = (inset: number, y: number) => {
        const s = pos.length / 3;
        for (const [rad, sgn] of [[r0 + gap + inset, 1], [r1 - gap - inset, -1]] as const)
          for (let k = 0; k <= arc; k++) {
            const pad = rad > 0.05 ? (gap + inset) / rad : 0;
            const f = sgn > 0 ? k / arc : 1 - k / arc;
            const a = a0 + pad + (a1 - a0 - pad * 2) * f;
            const x = Math.sin(a) * rad, z = Math.cos(a) * rad;
            pos.push(x, y + lift + x * tx + z * tz, z);
          }
        return s;
      };
      const m = (arc + 1) * 2;
      const top = ringOf(bevel, 0);
      for (let k = 0; k < arc; k++) {
        const a = top + k, b = top + m - 1 - k;
        idx.push(a, b, a + 1, a + 1, b, b - 1);
      }
      const skirts = d < 2 ? [] : bevel ? [[top, ringOf(0, -bevel * 0.7)], [m, ringOf(0, -0.14)]] : [[top, ringOf(0, -0.14)]];
      for (const [u, l] of skirts)
        for (let k = 0; k < m; k++) {
          const a = u + k, b = u + ((k + 1) % m), c = l + k, e = l + ((k + 1) % m);
          idx.push(a, b, c, b, e, c);
        }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      g.setIndex(idx);
      out.push(finish(g, false));
    }
  }
  return out;
}

const strip = (g: BufferGeometry): BufferGeometry => {
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  return g;
};

export function buildArena(d: number): Record<ArenaSlot, BufferGeometry> {
  const stone: BufferGeometry[] = [], metal: BufferGeometry[] = [], far: BufferGeometry[] = [];
  const seg = [6, 7, 14, 28, 36][d];
  const add = (list: BufferGeometry[], g: BufferGeometry, smooth: boolean) => list.push(strip(finish(g, smooth)));
  const r = rng(31);

  for (const p of layout.pillars) {
    const x = Math.sin(p.a) * p.r, z = -Math.cos(p.a) * p.r;
    const shaft = loft(
      [{ y: 0.5, rx: p.w * 1.02, rz: p.w * 1.02, p: 2 }, { y: p.h * 0.35, rx: p.w, rz: p.w, p: 2 }, { y: p.h * 0.7, rx: p.w * 0.95, rz: p.w * 0.95, p: 2 }, { y: p.h, rx: p.w * 0.88, rz: p.w * 0.88, p: 2 }],
      seg, d < 2 ? 1 : 5,
    );
    const q = shaft.attributes.position;
    for (let i = 0; i < q.count; i++) {
      v.fromBufferAttribute(q, i);
      if (d >= 3) {
        const flute = 1 - 0.055 * Math.abs(Math.sin(Math.atan2(v.z, v.x) * 9));
        v.x *= flute;
        v.z *= flute;
      }
      if (p.broken && v.y > p.h * 0.93) v.y += Math.sin(v.x * 4 + p.a * 9) * 0.55 + Math.sin(v.z * 5 + p.a) * 0.4;
      q.setXYZ(i, v.x, v.y, v.z);
    }
    add(stone, place(shaft, x, 0, z), d >= 2);
    add(stone, place(box(p.w * 2.7, 0.34, p.w * 2.7), x, 0.17, z, 0, -p.a), false);
    add(stone, place(tube(p.w * 1.08, p.w * 1.28, 0.24, seg), x, 0.44, z), d >= 2);
    if (!p.broken) {
      add(stone, place(tube(p.w * 1.35, p.w * 0.92, 0.4, seg), x, p.h + 0.18, z), d >= 2);
      add(stone, place(box(p.w * 2.9, 0.42, p.w * 2.9), x, p.h + 0.58, z, 0, -p.a), false);
    } else {
      // The fallen drum beside its stump.
      add(stone, place(tube(p.w * 0.9, p.w * 0.9, 1.5, seg), x * 0.86, p.w * 0.86, z * 0.86 + 0.6, 0, p.a * 3, Math.PI / 2), d >= 2);
    }
  }

  // Gate behind the boss: two piers and a broken arch that frames his horns.
  for (const s of [-1, 1]) {
    add(stone, place(box(2.0, 9.6, 2.2), s * 5.7, 4.8, -14), false);
    add(stone, place(box(2.7, 0.7, 2.8), s * 5.7, 0.35, -14), false);
    add(stone, place(box(2.5, 0.55, 2.6), s * 5.7, 9.4, -14), false);
    if (d >= 2) for (let i = 0; i < 5; i++) add(stone, place(box(2.12, 0.07, 2.32), s * 5.7, 1.9 + i * 1.6, -14), false);
  }
  const blocks = d < 2 ? 11 : 17;
  for (let i = 0; i < blocks; i++) {
    const t = (i + 0.5) / blocks;
    if (t > 0.6 && t < 0.78) continue;
    const a = Math.PI * (1 - t), sag = t > 0.78 ? 0.12 : 0;
    add(stone, place(box((5.7 * Math.PI) / blocks * 1.06, 1.5, 1.8), Math.cos(a) * 5.7, 9.5 + Math.sin(a) * 5.7 - sag, -14, 0, 0, a - Math.PI / 2 + sag), false);
  }

  for (const w of layout.wall) {
    if (w.gap) continue;
    const x = Math.sin(w.a) * 15.4, z = -Math.cos(w.a) * 15.4;
    if (d < 2) add(stone, place(box(2.1, w.h, 1.1), x, w.h / 2, z, 0, -w.a), false);
    else {
      const rows = Math.max(2, Math.round(w.h / 0.85)), rh = w.h / rows;
      for (let i = 0; i < rows; i++) {
        const cut = i === rows - 1 ? 0.55 + r() * 0.4 : 1;
        add(stone, place(box(2.12 * cut, rh * 0.975, 1.1), x + (r() - 0.5) * 0.09, rh * (i + 0.5), z + (r() - 0.5) * 0.09, 0, -w.a + (r() - 0.5) * 0.025), false);
      }
    }
  }

  layout.rubble.forEach((b, i) => {
    if (d < 2 && i % 3) return;
    const g = roughen(rock(1, d < 2 ? 0 : d === 2 ? 1 : 2), 0.075, i * 1.7);
    add(stone, place(g, b.x, b.s * 0.3, b.z, b.r, b.r * 2, 0, [b.s, b.s * 0.62, b.s * 0.85]), false);
  });

  for (const s of layout.swords) {
    const x = Math.sin(s.a) * s.r, z = -Math.cos(s.a) * s.r;
    const put = (g: BufferGeometry) => add(metal, place(g, x, 2.3 * s.s, z, s.tilt, s.yaw, Math.PI + s.tilt * 0.7, s.s), false);
    put(bladeSlab([[0, -0.15, 0.15], [2.3, -0.12, 0.12], [2.6, -0.02, 0.02]], 0.04));
    put(place(box(0.12, 0.1, 0.8), 0, 0, 0));
    put(place(box(0.1, 0.62, 0.1), 0, -0.34, 0));
  }

  for (const [x, z] of BRAZIERS) {
    const n = d < 2 ? 6 : 20;
    add(metal, place(tube(0.2, 0.46, 0.16, n), x, 0.08, z), d >= 2);
    add(metal, place(tube(0.08, 0.13, COALS_Y - 0.45, d < 2 ? 4 : 12), x, COALS_Y / 2 - 0.12, z), d >= 2);
    add(metal, place(tube(0.56, 0.24, 0.42, n), x, COALS_Y - 0.21, z), false);
    if (d >= 2) for (let i = 0; i < 8; i++) add(metal, place(box(0.05, 0.3, 0.05), x + Math.sin(i * 0.785) * 0.56, COALS_Y + 0.02, z + Math.cos(i * 0.785) * 0.56), false);
  }

  layout.towers.forEach((t, i) => {
    const x = Math.sin(t.a) * t.r, z = -Math.cos(t.a) * t.r;
    add(far, place(box(t.w, t.h, t.w), x, t.h / 2 - 1, z, 0, t.a, 0), false);
    // A drowned cathedral city: stepped shoulders, a belfry, and a spire on two of every three.
    const top = t.h - 1, up = (g: BufferGeometry, dx: number, y: number, dz = 0) => add(far, place(g, x + dx * t.w * Math.cos(t.a), y, z + dx * t.w * Math.sin(t.a) + dz, 0, t.a), false);
    const spire = (w: number, h: number) => tube(0.02, w, h, 4);
    up(box(t.w * 0.68, t.h * 0.3, t.w * 0.68), 0, top + t.h * 0.14);
    for (const s of [-1, 1]) {
      up(box(t.w * 0.3, t.h * 0.72, t.w * 1.15), s * 0.55, t.h * 0.36 - 1);
      up(spire(t.w * 0.2, t.h * 0.2), s * 0.55, t.h * 0.82 - 1);
      if (i % 3 !== 1) up(spire(t.w * 0.13, t.h * 0.16), s * 0.4, top + t.h * 0.07);
    }
    if (i % 3 !== 1) up(spire(t.w * 0.46, t.h * 0.62), 0, top + t.h * 0.6);
    else up(box(t.w * 0.26, t.h * 0.22, t.w * 0.5), 0.2, top + t.h * 0.38);
  });

  const floor = floorStones(d).map(strip);
  // Bedrock under the paving and out past the walls. The vector era leaves it out: it would only add clutter.
  if (d > 0) floor.push(strip(finish(place(tube(62, 62, 0.02, 48), 0, d < 2 ? -0.05 : -0.11, 0), false)));
  const one = (l: BufferGeometry[], s: number) => boxUV(mergeGeometries(l.map((g) => (g.index ? g.toNonIndexed() : g))), s);
  return { floor: one(floor, 0.42), stone: one(stone, 0.36), metal: one(metal, 1), far: one(far, 0.1) };
}
