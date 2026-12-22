import { Mesh, Scene, Vector3, type BufferGeometry, type Color, type Material, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { buildArena, type ArenaSlot } from '../assets/arena';
import type { Baker } from '../assets/textures';
import { Body } from '../boss/body';
import type { Figure } from '../boss/figure';
import type { BossModel, ModelSkin } from '../boss/model';
import { bossGlow, bossParts, CORE_AT, playerParts, type Part, type Slot } from '../boss/parts';
import { DIM, J } from '../combat/rig';
import type { Frame } from '../render/frame';

/** Character files that were found, full and low detail. The oldest two eras wear the low ones. */
export type Cast = Record<'boss' | 'bossLow' | 'player' | 'playerLow', Figure | null>;
export interface EraContext { renderer: WebGLRenderer; baker: Baker; noise: Texture; cast: Cast; model: BossModel | null }

/** One decade: its own scene, materials, lights and render targets, fed only by the master pose. */
export abstract class EraView {
  abstract readonly index: number;
  readonly scene = new Scene();
  protected boss!: Body;
  protected player!: Body;
  protected model: ModelSkin | null = null;
  private readonly sync: (() => void)[] = [];
  protected readonly core = new Vector3();
  private coreX: number = CORE_AT.ours[0];
  private coreY: number = CORE_AT.ours[1];
  protected readonly arena: Partial<Record<ArenaSlot, Mesh<BufferGeometry, Material>>> = {};

  constructor(protected readonly ctx: EraContext) {}

  /** Display-referred image for the compositor. The HUD is drawn onto it before the wipe. */
  abstract get output(): WebGLRenderTarget;
  abstract setSize(width: number, height: number): void;
  abstract update(f: Frame): void;
  abstract render(f: Frame): void;
  /** The target the main scene pass uses, so shaders compile for the right output. */
  abstract get compileTarget(): WebGLRenderTarget;
  /** Called after the HUD has been drawn, for looks that treat the HUD as part of the picture. */
  finish(_f: Frame): void {}
  /** Where the HUD draws: the output itself, unless the era treats the HUD as part of the picture. */
  abstract readonly hudTarget: WebGLRenderTarget;

  protected buildBodies(detail: number, mat: { boss: (s: Slot) => Material; player: (s: Slot) => Material; lines?: { boss: (s: Slot) => Material; player: (s: Slot) => Material } }, shadows: boolean): void {
    const { cast } = this.ctx, bossFigure = detail < 2 ? cast.bossLow : cast.boss, playerFigure = detail < 2 ? cast.playerLow : cast.player;
    // A model brings the body; the blade, the glowing core and eyes, and the simulated cloth stay ours.
    const ours = (parts: Part[], figure: Figure | null) => (figure ? parts.filter((p) => p.joint === J.blade) : parts);
    if (bossFigure) [this.coreX, this.coreY] = CORE_AT.model;
    this.boss = new Body({ parts: bossFigure ? [...ours(bossParts(detail), bossFigure), ...bossGlow(detail)] : bossParts(detail), detail, strips: 5, stripSeg: DIM.capeSeg, stripWidth: 0.27, material: mat.boss, lines: mat.lines?.boss, shadows });
    this.player = new Body({ parts: ours(playerParts(detail), playerFigure), detail, strips: 2, stripSeg: 0.66, stripWidth: 0.24, material: mat.player, lines: mat.lines?.player, shadows });
    this.scene.add(this.boss.root, this.player.root);
    for (const [figure, body, m, l] of [[bossFigure, this.boss, mat.boss, mat.lines?.boss], [playerFigure, this.player, mat.player, mat.lines?.player]] as const) {
      if (!figure) continue;
      const worn = figure.dress(body.bones, m, l, shadows);
      this.scene.add(worn.root);
      this.sync.push(worn.sync);
    }
    if (this.ctx.model) {
      this.model = this.ctx.model.createSkin(mat.boss, mat.lines?.boss, shadows);
      this.scene.add(this.model.root);
      this.boss.hideBody(!this.ctx.model.hasClips);
    }
  }

  protected buildArena(detail: number, mat: Record<ArenaSlot, Material>, shadows: boolean): void {
    const geo = buildArena(detail);
    for (const slot of Object.keys(geo) as ArenaSlot[]) {
      const m = new Mesh(geo[slot], mat[slot]);
      m.matrixAutoUpdate = false;
      m.frustumCulled = false;
      m.receiveShadow = shadows && slot !== 'far';
      m.castShadow = shadows && slot !== 'far' && slot !== 'floor';
      this.arena[slot] = m;
      this.scene.add(m);
    }
  }

  protected copyPose(f: Frame, boss = f.boss, player = f.player): void {
    this.boss.copy(boss);
    this.player.copy(player);
    for (const s of this.sync) s();
    this.model?.sync(f);
    this.core.set(this.coreX, this.coreY, 1.0).applyMatrix4(f.boss[J.chest]);
  }
}

/** Colour shared by the core, eyes and blade runes: ember orange, white-hot on impact. */
export function coreColor(f: Frame, base: number, out: Color): Color {
  const pulse = 0.85 + 0.15 * Math.sin(f.time * 4.2);
  const dying = f.bossHealth === 0 && f.finishGlow <= 0 ? 0.02 : 1;
  const k = base * pulse * dying * (1 + f.open * (0.9 + 0.6 * Math.sin(f.fx * 26))) * (1 + f.flash * 2.5 + f.finishGlow * 2);
  return out.setRGB(k, k * (0.26 + f.flash * 0.5 + f.finishGlow * 0.2), k * (0.05 + f.flash * 0.3));
}
