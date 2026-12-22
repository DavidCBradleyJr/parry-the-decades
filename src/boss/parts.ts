import { type BufferGeometry } from 'three';
import { J } from '../combat/rig';
import { ball, bladeSlab, box, cone, finish, horn, loft, place, plate, ring, type Section } from './geometry';

export type Slot = 'armor' | 'trim' | 'dark' | 'horn' | 'core' | 'blade' | 'edge' | 'cloth';
export interface Part { joint: number; slot: Slot; geo: BufferGeometry }

/** Mesh density by era index. The outline stays the same; only the resolution and trim change. */
const RADIAL = [6, 7, 14, 28, 40];
const SUB = [1, 1, 2, 4, 5];

class Kit {
  readonly parts: Part[] = [];
  readonly r: number;
  readonly s: number;
  constructor(readonly d: number) {
    this.r = RADIAL[d];
    this.s = SUB[d];
  }
  add(joint: number, slot: Slot, geo: BufferGeometry, smooth = this.d >= 2): void {
    this.parts.push({ joint, slot, geo: finish(geo, smooth) });
  }
  loft(joint: number, slot: Slot, secs: Section[], radial = this.r): void {
    this.add(joint, slot, loft(secs, radial, this.s));
  }
  /** Overlapping bands with flared, turned-out lower edges. Low detail collapses them into one flared shell. */
  lames(joint: number, slot: Slot, y0: number, y1: number, r0: number, r1: number, count: number, o: { x?: number; z?: number; deep?: number; p?: number } = {}): void {
    const { x = 0, z = 0, deep = 1.05, p = 3 } = o;
    const n = this.d < 2 ? 1 : count, step = (y1 - y0) / n;
    for (let i = 0; i < n; i++) {
      const a = y0 + step * i, b = a + step * 1.16, r = r0 + ((r1 - r0) * i) / n, e = r0 + ((r1 - r0) * (i + 1)) / n;
      const s = (y: number, k: number): Section => ({ y, rx: k, rz: k * deep, x, z, p });
      this.add(joint, slot, loft([s(a, r * 0.9), s(a + step * 0.3, r * 1.03), s(b - step * 0.1, e * 1.13), s(b, e * 1.15), s(b + step * 0.01, e * 0.98)], this.r, this.d < 2 ? 1 : 2));
    }
  }
  spike(joint: number, points: [number, number, number][], r: number, slot: Slot = 'horn'): void {
    this.add(joint, slot, horn(points, r, 0.01, this.segs(4, 12), this.segs(2, 12)));
  }
  segs(low: number, high: number): number {
    return Math.round(low + ((high - low) * this.d) / 4);
  }
}

/** Boss local -X is his right (sword) side. Limb joints hang down -Y with +Z forward. */
export function bossParts(d: number): Part[] {
  const k = new Kit(d);
  const hi = d >= 2, top = d >= 3;

  // Pelvis, belt and hanging tassets.
  k.loft(J.hips, 'dark', [{ y: -0.42, rx: 0.5, rz: 0.36 }, { y: 0, rx: 0.68, rz: 0.46 }, { y: 0.4, rx: 0.56, rz: 0.4 }]);
  k.loft(J.hips, 'trim', [{ y: 0.1, rx: 0.72, rz: 0.52 }, { y: 0.3, rx: 0.7, rz: 0.5 }]);
  k.add(J.hips, 'trim', place(d < 2 ? box(0.42, 0.42, 0.14) : ring(0.2, 0.07, 6, 18), 0, 0.18, 0.55));
  if (hi) k.add(J.hips, 'core', place(ball(0.1, 10), 0, 0.18, 0.56));
  const tasset = (x: number, z: number, ry: number, w: number, h: number) => {
    k.add(J.hips, 'armor', place(plate({ top: w * 0.8, bottom: w, h, radius: 0.55, flare: 0.2, point: 0.16, segs: k.segs(2, 10), rows: k.segs(1, 6) }), x, 0.12, z, -0.16, ry, 0));
    if (top) k.add(J.hips, 'trim', place(plate({ top: w * 0.86, bottom: w * 1.04, h: 0.1, radius: 0.55, flare: 0.05, thick: 0.1, segs: 10, rows: 1 }), x, 0.12, z, -0.16, ry, 0));
  };
  tasset(0, 0.5, 0, 0.3, 1.05);
  tasset(-0.62, 0.2, -1.1, 0.38, 0.85);
  tasset(0.62, 0.2, 1.1, 0.38, 0.85);
  tasset(-0.4, -0.38, -2.5, 0.34, 0.95);
  tasset(0.4, -0.38, 2.5, 0.34, 0.95);

  // Segmented abdomen.
  k.loft(J.spine, 'dark', [{ y: -0.1, rx: 0.52, rz: 0.38 }, { y: 0.5, rx: 0.56, rz: 0.42 }]);
  k.lames(J.spine, 'armor', 0.42, -0.06, 0.6, 0.5, 2, { deep: 0.8, z: 0.01 });
  k.loft(J.mid, 'dark', [{ y: -0.05, rx: 0.56, rz: 0.42 }, { y: 0.5, rx: 0.68, rz: 0.48 }]);
  k.lames(J.mid, 'armor', 0.46, 0.0, 0.7, 0.58, 2, { deep: 0.79, z: 0.01 });

  // Breastplate, wide at the shoulders, with a recessed core.
  k.loft(J.chest, 'armor', [
    { y: -0.18, rx: 0.6, rz: 0.46, p: 3 }, { y: -0.12, rx: 0.68, rz: 0.55, p: 3 }, { y: 0.24, rx: 0.96, rz: 0.68, z: 0.05, p: 3.2 }, { y: 0.6, rx: 1.12, rz: 0.72, z: 0.03, p: 3.4 },
    { y: 0.86, rx: 1.02, rz: 0.6, p: 3 }, { y: 1.02, rx: 0.52, rz: 0.42, p: 2.4 },
  ]);
  k.add(J.chest, 'dark', place(plate({ top: 0.42, bottom: 0.3, h: 0.72, radius: 0.8, thick: 0.09, point: 0.1, segs: k.segs(2, 10), rows: k.segs(1, 4) }), 0, 0.78, 0.8));
  k.add(J.chest, 'trim', place(ring(0.27, 0.075, d < 2 ? 4 : 10, d < 2 ? 6 : 32), 0, 0.42, 0.84));
  k.add(J.chest, 'core', place(ball(0.23, d < 2 ? 6 : 24), 0, 0.42, 0.8, 0, 0, 0, [1, 1, 0.6]));
  if (hi) {
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++)
      k.add(J.chest, 'trim', place(plate({ top: 0.4 - i * 0.05, bottom: 0.38 - i * 0.05, h: 0.09, radius: 0.72, thick: 0.08, segs: 8, rows: 1 }), s * (0.62 - i * 0.06), 0.66 - i * 0.24, 0.7 - i * 0.02, 0, s * 0.42, s * -0.25));
  }
  // Back spines read in profile and in the finisher.
  for (let i = 0; i < 4; i++)
    k.add(J.chest, 'horn', horn([[0, 0.95 - i * 0.3, -0.5], [0, 1.15 - i * 0.3, -0.85], [0, 1.42 - i * 0.3, -1.02 + i * 0.08]], 0.11, 0.015, k.segs(4, 10), k.segs(2, 8)));
  k.loft(J.chest, 'trim', [{ y: 0.86, rx: 0.56, rz: 0.46 }, { y: 1.12, rx: 0.48, rz: 0.42 }]);

  // Head: bucket helm, brow, eye slit, jaw guard and two mismatched horns.
  k.loft(J.neck, 'dark', [{ y: -0.12, rx: 0.3, rz: 0.3 }, { y: 0.34, rx: 0.26, rz: 0.27 }]);
  k.loft(J.head, 'armor', [
    { y: -0.12, rx: 0.3, rz: 0.36, z: 0.06 }, { y: 0.12, rx: 0.4, rz: 0.47, z: 0.05 }, { y: 0.42, rx: 0.43, rz: 0.48, z: 0 }, { y: 0.72, rx: 0.33, rz: 0.37, z: -0.04 }, { y: 0.9, rx: 0.1, rz: 0.13, z: -0.08 },
  ]);
  k.add(J.head, 'dark', place(box(0.66, 0.13, 0.2), 0, 0.33, 0.4));
  for (const s of [-1, 1]) k.add(J.head, 'core', place(box(0.2, d < 2 ? 0.08 : 0.055, 0.06), s * 0.15, 0.335, 0.5, 0, s * 0.22, s * 0.24));
  k.add(J.head, 'trim', place(plate({ top: 0.36, bottom: 0.4, h: 0.13, radius: 0.46, flare: 0.05, thick: 0.08, segs: k.segs(2, 12), rows: 1 }), 0, 0.53, 0.51, -0.2));
  k.add(J.head, 'armor', place(plate({ top: 0.27, bottom: 0.11, h: 0.42, radius: 0.42, thick: 0.07, point: 0.12, segs: k.segs(2, 10), rows: k.segs(1, 4) }), 0, 0.25, 0.54, 0.12));
  k.add(J.head, 'trim', place(box(0.05, 0.62, 0.62), 0, 0.72, -0.04, -0.12));
  const hr = k.segs(5, 18), hs = k.segs(5, 40);
  k.add(J.head, 'horn', horn([[-0.3, 0.52, 0], [-0.82, 0.6, -0.06], [-1.24, 1.0, 0.02], [-1.3, 1.62, 0.2], [-0.98, 2.2, 0.5]], 0.225, 0.012, hr, hs, d >= 2 ? 1 : 0));
  k.add(J.head, 'horn', horn([[0.3, 0.52, 0], [0.8, 0.6, -0.06], [1.16, 0.96, 0.02], [1.22, 1.3, 0.12]], 0.225, 0.11, hr, Math.round(hs * 0.7), d >= 2 ? 1 : 0));
  k.add(J.head, 'horn', place(cone(0.115, 0.3, hr), 1.2, 1.4, 0.16, 0.35, 0, -0.3));
  k.add(J.head, 'trim', place(ring(0.17, 0.05, d < 2 ? 4 : 8, hr), -0.56, 0.54, -0.02, 0, 1.45, 0));
  k.add(J.head, 'trim', place(ring(0.17, 0.05, d < 2 ? 4 : 8, hr), 0.56, 0.54, -0.02, 0, 1.45, 0));

  // Arms. The right pauldron is a spiked slab stack; the left is a broken single shell.
  for (const [u, f, h, side] of [[J.uarmR, J.farmR, J.handR, -1], [J.uarmL, J.farmL, J.handL, 1]] as const) {
    k.loft(u, 'dark', [{ y: 0.12, rx: 0.28, rz: 0.3 }, { y: -0.5, rx: 0.29, rz: 0.32 }, { y: -1.34, rx: 0.21, rz: 0.23 }]);
    k.lames(u, 'armor', -0.38, -1.08, 0.37, 0.28, 3);
    k.add(u, 'trim', place(ball(0.26, k.segs(6, 22)), 0, -1.3, 0));
    k.spike(u, [[side * 0.05, -1.3, -0.16], [side * 0.12, -1.36, -0.46], [side * 0.14, -1.2, -0.78]], 0.13);
    k.loft(f, 'dark', [{ y: 0, rx: 0.22, rz: 0.24 }, { y: -0.5, rx: 0.26, rz: 0.27 }, { y: -1.25, rx: 0.18, rz: 0.19 }]);
    k.loft(f, 'armor', [{ y: -0.12, rx: 0.3, rz: 0.32, p: 3 }, { y: -0.16, rx: 0.43, rz: 0.46, p: 3 }, { y: -0.3, rx: 0.42, rz: 0.44, p: 3.4 }, { y: -0.98, rx: 0.27, rz: 0.29, p: 3.4 }, { y: -1.12, rx: 0.38, rz: 0.4, p: 3 }, { y: -1.15, rx: 0.3, rz: 0.32, p: 3 }]);
    k.loft(f, 'trim', [{ y: -0.12, rx: 0.36, rz: 0.38, p: 3 }, { y: -0.17, rx: 0.455, rz: 0.485, p: 3 }, { y: -0.24, rx: 0.45, rz: 0.475, p: 3.2 }, { y: -0.27, rx: 0.4, rz: 0.42, p: 3.2 }]);
    k.loft(f, 'trim', [{ y: -1.05, rx: 0.32, rz: 0.34, p: 3 }, { y: -1.1, rx: 0.4, rz: 0.42, p: 3 }, { y: -1.16, rx: 0.4, rz: 0.42, p: 3 }]);
    if (hi) k.add(f, 'armor', place(plate({ top: 0.2, bottom: 0.12, h: 0.74, radius: 0.36, thick: 0.08, point: 0.08, segs: k.segs(2, 10), rows: k.segs(1, 4) }), side * 0.03, -0.28, 0.45, 0.13));
    k.loft(h, 'dark', [{ y: -0.24, rx: 0.17, rz: 0.21, p: 3.4 }, { y: 0, rx: 0.23, rz: 0.26, p: 3.4 }, { y: 0.24, rx: 0.18, rz: 0.21, p: 3.4 }]);
    k.add(h, 'armor', place(box(0.2, 0.42, 0.36), side * 0.14, 0, -0.03));
    if (top) for (let i = 0; i < 4; i++) k.add(h, 'trim', place(cone(0.055, 0.15, 6), side * 0.12, -0.17 + i * 0.115, 0.27, Math.PI / 2));
  }
  const shell = (scale: number, y: number): Section[] => [
    { y: y - 0.5 * scale, rx: 0.68 * scale, rz: 0.72 * scale, x: -0.16, p: 3 }, { y: y - 0.47 * scale, rx: 0.82 * scale, rz: 0.86 * scale, x: -0.17, p: 3 }, { y: y - 0.2 * scale, rx: 0.73 * scale, rz: 0.76 * scale, x: -0.13, p: 3 },
    { y: y + 0.16 * scale, rx: 0.6 * scale, rz: 0.63 * scale, x: -0.08, p: 2.8 }, { y: y + 0.44 * scale, rx: 0.32 * scale, rz: 0.34 * scale, x: 0, p: 2.4 }, { y: y + 0.5 * scale, rx: 0.1, rz: 0.1 },
  ];
  k.loft(J.uarmR, 'armor', shell(1.0, 0.2));
  k.loft(J.uarmR, 'trim', [{ y: -0.31, rx: 0.7, rz: 0.74, x: -0.16, p: 3 }, { y: -0.28, rx: 0.855, rz: 0.895, x: -0.17, p: 3 }, { y: -0.18, rx: 0.835, rz: 0.875, x: -0.16, p: 3 }, { y: -0.14, rx: 0.7, rz: 0.72, x: -0.15, p: 3 }]);
  k.loft(J.uarmR, 'armor', shell(0.8, -0.24));
  if (hi) for (let i = 0; i < 7; i++) { const a = -2.6 + i * 0.72; k.add(J.uarmR, 'trim', place(cone(0.05, 0.13, 8), -0.17 + Math.sin(a) * 0.84, -0.23, Math.cos(a) * 0.86, Math.PI / 2, a)); }
  for (const [y, z, l] of [[0.36, 0.34, 0.85], [0.44, -0.08, 1.3], [0.34, -0.48, 0.95]] as const)
    k.add(J.uarmR, 'horn', horn([[-0.38, y, z], [-0.66, y + l * 0.4, z * 1.2], [-0.62 - l * 0.06, y + l, z * 1.15]], 0.15, 0.012, k.segs(4, 12), k.segs(2, 12)));
  k.loft(J.uarmL, 'armor', [
    { y: -0.26, rx: 0.5, rz: 0.54, x: 0.1, p: 3 }, { y: -0.23, rx: 0.61, rz: 0.65, x: 0.1, p: 3 }, { y: 0.08, rx: 0.52, rz: 0.56, x: 0.08, p: 2.8 }, { y: 0.34, rx: 0.36, rz: 0.4, x: 0.04 }, { y: 0.46, rx: 0.1, rz: 0.12 },
  ]);
  k.add(J.uarmL, 'armor', place(plate({ top: 0.42, bottom: 0.5, h: 0.62, radius: 0.55, flare: 0.16, point: 0.14, segs: k.segs(2, 10), rows: k.segs(1, 5) }), 0.62, 0.05, 0, 0, 1.57));
  // A fin on the sword arm keeps the asymmetry readable even as line art.
  k.add(J.farmR, 'horn', horn([[-0.32, -0.3, -0.12], [-0.7, 0.0, -0.3], [-0.82, 0.46, -0.42]], 0.13, 0.012, k.segs(4, 10), k.segs(2, 10)));

  // Legs.
  for (const [t, s, f, side] of [[J.thighR, J.shinR, J.footR, -1], [J.thighL, J.shinL, J.footL, 1]] as const) {
    k.loft(t, 'dark', [{ y: 0.1, rx: 0.34, rz: 0.36 }, { y: -0.6, rx: 0.35, rz: 0.38 }, { y: -1.46, rx: 0.24, rz: 0.27 }]);
    k.lames(t, 'armor', -0.2, -1.2, 0.44, 0.33, 3);
    k.loft(s, 'dark', [{ y: 0, rx: 0.25, rz: 0.27 }, { y: -0.5, rx: 0.29, rz: 0.34, z: -0.05 }, { y: -1.4, rx: 0.18, rz: 0.2 }]);
    k.loft(s, 'armor', [{ y: -0.1, rx: 0.32, rz: 0.35, z: 0.04, p: 3 }, { y: -0.14, rx: 0.4, rz: 0.44, z: 0.04, p: 3 }, { y: -0.42, rx: 0.39, rz: 0.44, z: 0, p: 3.2 }, { y: -1.05, rx: 0.26, rz: 0.29, p: 3.2 }, { y: -1.28, rx: 0.4, rz: 0.44, p: 3 }, { y: -1.32, rx: 0.32, rz: 0.36, p: 3 }]);
    k.loft(s, 'trim', [{ y: -1.2, rx: 0.34, rz: 0.37, p: 3 }, { y: -1.27, rx: 0.42, rz: 0.46, p: 3 }, { y: -1.33, rx: 0.42, rz: 0.46, p: 3 }]);
    if (hi) k.add(s, 'armor', place(plate({ top: 0.2, bottom: 0.13, h: 0.95, radius: 0.36, thick: 0.08, point: 0.1, segs: k.segs(2, 10), rows: k.segs(1, 4) }), 0, -0.2, 0.47, 0.12));
    k.add(s, 'trim', place(ball(0.3, k.segs(6, 20)), 0, 0.02, 0.1));
    k.add(s, 'horn', horn([[0, 0.0, 0.3], [0, 0.16, 0.6], [0, 0.56, 0.74]], 0.14, 0.012, k.segs(4, 10), k.segs(2, 8)));
    k.add(f, 'armor', place(loft([{ y: -0.42, rx: 0.3, rz: 0.24, z: 0 }, { y: 0.15, rx: 0.33, rz: 0.27, z: -0.03 }, { y: 0.62, rx: 0.3, rz: 0.19, z: 0.05 }, { y: 0.84, rx: 0.16, rz: 0.1, z: 0.12 }], k.r, k.s), 0, -0.06, 0.12, Math.PI / 2));
    if (hi) k.add(f, 'trim', place(ring(0.31, 0.045, 6, 18), 0, 0.02, 0.0, Math.PI / 2, 0, 0, [1, 1.1, 1]));
    if (top) k.add(t, 'trim', place(plate({ top: 0.3, bottom: 0.26, h: 0.1, radius: 0.46, thick: 0.08, segs: 8, rows: 1 }), side * 0.03, -0.46, 0.5));
  }

  // The blade: a slab with a hooked back and a separate glowing edge.
  const outline: [number, number, number][] = [
    [0.42, -0.2, 0.22], [0.7, -0.34, 0.42], [1.05, -0.26, 0.36], [2.2, -0.29, 0.42], [3.2, -0.34, 0.48], [3.45, -0.62, 0.5], [3.62, -0.4, 0.5], [4.2, -0.3, 0.44], [4.75, 0.02, 0.34], [5.1, 0.24, 0.25],
  ];
  k.add(J.blade, 'blade', bladeSlab(outline, 0.1), false);
  k.add(J.blade, 'edge', bladeSlab(outline.slice(1).map(([y, , f]) => [y, f - 0.07, f + 0.035] as [number, number, number]), 0.035), false);
  k.add(J.blade, 'trim', place(box(0.26, 0.17, 1.15), 0, 0.42, 0));
  k.add(J.blade, 'dark', place(loft([{ y: -0.95, rx: 0.085, rz: 0.1 }, { y: 0.4, rx: 0.09, rz: 0.11 }], k.segs(5, 14), 1), 0, 0, 0));
  k.add(J.blade, 'trim', place(ball(0.16, k.segs(5, 16)), 0, -1.0, 0));
  if (hi) for (let i = 0; i < 5; i++) k.add(J.blade, 'core', place(box(0.215, 0.24, 0.05), 0, 1.35 + i * 0.42, 0.02, 0.35), false);
  return k.parts;
}

/** The player shares the rig at 1/3.5 scale, drawn slimmer with a hood, scarf and longsword. */
/** Chest-space centre of the glowing core: on the built-in boss, and in the socket of the modelled one. */
export const CORE_AT = { ours: [0, 0.42], model: [0.02, 0.17] } as const;

/** The core and eyes, placed for the sockets of the modelled boss. */
export function bossGlow(d: number): Part[] {
  const k = new Kit(d);
  k.add(J.chest, 'core', place(ball(0.18, d < 2 ? 6 : 24), CORE_AT.model[0], CORE_AT.model[1], 0.92, 0, 0, 0, [1, 1, 0.6]));
  for (const s of [-1, 1]) k.add(J.head, 'core', place(box(0.17, d < 2 ? 0.07 : 0.05, 0.06), s * 0.18, 0.15, 0.72, 0, s * 0.4, s * 0.5));
  return k.parts;
}

export function playerParts(d: number): Part[] {
  const k = new Kit(d);
  const hi = d >= 2;
  k.loft(J.hips, 'cloth', [{ y: -0.95, rx: 0.78, rz: 0.72 }, { y: -0.35, rx: 0.66, rz: 0.56 }, { y: 0.35, rx: 0.5, rz: 0.4 }]);
  k.loft(J.hips, 'trim', [{ y: 0.12, rx: 0.6, rz: 0.5 }, { y: 0.34, rx: 0.57, rz: 0.47 }]);
  k.loft(J.spine, 'dark', [{ y: -0.1, rx: 0.5, rz: 0.38 }, { y: 0.55, rx: 0.56, rz: 0.42 }]);
  k.loft(J.mid, 'dark', [{ y: 0, rx: 0.56, rz: 0.42 }, { y: 0.5, rx: 0.68, rz: 0.48 }]);
  k.loft(J.chest, 'armor', [{ y: -0.15, rx: 0.62, rz: 0.48 }, { y: 0.3, rx: 0.82, rz: 0.58 }, { y: 0.72, rx: 0.88, rz: 0.52 }, { y: 1.0, rx: 0.42, rz: 0.36 }]);
  k.loft(J.chest, 'cloth', [{ y: 0.72, rx: 0.72, rz: 0.6, z: -0.02 }, { y: 0.98, rx: 0.54, rz: 0.5 }, { y: 1.18, rx: 0.36, rz: 0.36 }]);
  k.loft(J.head, 'cloth', [{ y: -0.22, rx: 0.42, rz: 0.46, z: -0.02 }, { y: 0.2, rx: 0.5, rz: 0.56, z: -0.04 }, { y: 0.6, rx: 0.44, rz: 0.5, z: -0.08 }, { y: 0.88, rx: 0.2, rz: 0.28, z: -0.22 }, { y: 0.96, rx: 0.05, rz: 0.1, z: -0.36 }]);
  k.loft(J.head, 'dark', [{ y: -0.05, rx: 0.28, rz: 0.2, z: 0.36 }, { y: 0.5, rx: 0.28, rz: 0.2, z: 0.36 }]);
  for (const [u, f, h] of [[J.uarmR, J.farmR, J.handR], [J.uarmL, J.farmL, J.handL]] as const) {
    k.loft(u, 'dark', [{ y: 0.1, rx: 0.27, rz: 0.29 }, { y: -0.6, rx: 0.27, rz: 0.29 }, { y: -1.34, rx: 0.2, rz: 0.22 }]);
    k.loft(f, 'armor', [{ y: 0.06, rx: 0.23, rz: 0.25 }, { y: -0.45, rx: 0.3, rz: 0.31 }, { y: -1.12, rx: 0.24, rz: 0.25 }]);
    k.loft(h, 'dark', [{ y: -0.22, rx: 0.16, rz: 0.2 }, { y: 0.22, rx: 0.17, rz: 0.21 }]);
  }
  k.loft(J.uarmR, 'armor', [{ y: -0.42, rx: 0.46, rz: 0.48, x: -0.06 }, { y: 0.05, rx: 0.5, rz: 0.52, x: -0.06 }, { y: 0.34, rx: 0.2, rz: 0.22 }]);
  if (hi) k.loft(J.uarmR, 'trim', [{ y: -0.42, rx: 0.49, rz: 0.51, x: -0.06 }, { y: -0.33, rx: 0.5, rz: 0.52, x: -0.06 }]);
  for (const [t, s, f] of [[J.thighR, J.shinR, J.footR], [J.thighL, J.shinL, J.footL]] as const) {
    k.loft(t, 'dark', [{ y: 0.1, rx: 0.34, rz: 0.36 }, { y: -0.7, rx: 0.33, rz: 0.35 }, { y: -1.46, rx: 0.23, rz: 0.26 }]);
    k.loft(s, 'armor', [{ y: 0.12, rx: 0.25, rz: 0.3 }, { y: -0.45, rx: 0.3, rz: 0.33 }, { y: -1.4, rx: 0.21, rz: 0.24 }]);
    k.add(f, 'dark', place(loft([{ y: -0.32, rx: 0.22, rz: 0.2 }, { y: 0.5, rx: 0.23, rz: 0.16, z: 0.06 }, { y: 0.66, rx: 0.12, rz: 0.08, z: 0.1 }], k.r, k.s), 0, -0.08, 0.1, Math.PI / 2));
  }
  const outline: [number, number, number][] = [[0.3, -0.19, 0.19], [3.0, -0.15, 0.15], [3.6, -0.01, 0.01]];
  k.add(J.blade, 'blade', bladeSlab(outline, 0.055), false);
  k.add(J.blade, 'edge', bladeSlab([[0.36, 0.13, 0.21], [3.0, 0.1, 0.17], [3.57, 0.0, 0.03]], 0.025), false);
  k.add(J.blade, 'trim', place(box(0.13, 0.12, 0.8), 0, 0.27, 0));
  k.add(J.blade, 'dark', place(box(0.12, 0.95, 0.13), 0, -0.25, 0));
  k.add(J.blade, 'trim', place(ball(0.12, k.segs(4, 12)), 0, -0.75, 0));
  return k.parts;
}
