import { AnimationMixer, Box3, Group, LineSegments, LoopOnce, LoopRepeat, Matrix4, Mesh, Quaternion, SkinnedMesh, Vector3, type AnimationAction, type AnimationClip, type BufferGeometry, type Material, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { J } from '../combat/rig';
import type { Frame } from '../render/frame';
import { featureEdges, SkinnedLines } from './body';
import type { Slot } from './parts';

export const BOSS_HEIGHT = 6.6;
export type ClipName = 'idle' | 'sweep' | 'slam' | 'lunge' | 'stagger' | 'death';
const NAMES: readonly ClipName[] = ['idle', 'sweep', 'slam', 'lunge', 'stagger', 'death'];

/** What the model should be playing, written once per frame by the director. */
export interface ClipCue { clip: ClipName; time: number; /** Seconds from clip start to impact, for attacks. */ impact: number }

/** An optional public/models/boss.glb, normalised to the procedural boss's height and footing. */
export class BossModel {
  readonly cue: ClipCue = { clip: 'idle', time: 0, impact: 0 };
  readonly clips: Partial<Record<ClipName, AnimationClip>> = {};
  readonly hasClips: boolean;
  private readonly fit = new Matrix4();

  private constructor(private readonly source: Object3D, clips: AnimationClip[]) {
    for (const name of NAMES) {
      const hit = clips.find((c) => c.name.toLowerCase() === name) ?? clips.find((c) => c.name.toLowerCase().includes(name));
      if (hit) this.clips[name] = hit;
    }
    this.hasClips = Boolean(this.clips.idle && this.clips.sweep && this.clips.slam && this.clips.lunge);
    source.updateMatrixWorld(true);
    const box = new Box3().setFromObject(source, true);
    const size = box.getSize(new Vector3()), mid = footing(source, box);
    const s = BOSS_HEIGHT / Math.max(size.y, 1e-3);
    this.fit.makeScale(s, s, s).multiply(new Matrix4().makeTranslation(-mid.x, -box.min.y, -mid.z));
  }

  static async load(file: ArrayBuffer): Promise<BossModel> {
    const gltf = await new GLTFLoader().parseAsync(file, '');
    return new BossModel(gltf.scene, gltf.animations);
  }

  createSkin(material: (s: Slot) => Material, lines: ((s: Slot) => Material) | undefined, shadows: boolean): ModelSkin {
    return new ModelSkin(this, clone(this.source), this.fit, material, lines, shadows);
  }
}

/** The middle of whatever touches the ground, so a sword held out to one side does not push the body off centre. */
function footing(source: Object3D, box: Box3): Vector3 {
  const feet = new Box3(), v = new Vector3(), top = box.min.y + (box.max.y - box.min.y) * 0.08;
  source.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    for (let i = 0; i < o.geometry.attributes.position.count; i++) {
      o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
      if (v.y <= top) feet.expandByPoint(v);
    }
  });
  return (feet.isEmpty() ? box : feet).getCenter(v);
}

const p = new Vector3(), s = new Vector3(), q = new Quaternion(), lean = new Quaternion(), torso = new Quaternion();
const REST_HIP = 2.82;

/** One era's copy of the model wearing that era's materials. */
export class ModelSkin {
  readonly root = new Group();
  private readonly mixer: AnimationMixer;
  private readonly actions: Partial<Record<ClipName, AnimationAction>> = {};

  constructor(private readonly model: BossModel, scene: Object3D, fit: Matrix4, material: (s: Slot) => Material, lines: ((s: Slot) => Material) | undefined, shadows: boolean) {
    const holder = new Group();
    holder.matrixAutoUpdate = false;
    holder.matrix.copy(fit);
    holder.add(scene);
    this.root.add(holder);
    this.root.matrixAutoUpdate = false;
    const meshes: Mesh[] = [];
    scene.traverse((o) => { if ((o as Mesh).isMesh) meshes.push(o as Mesh); });
    for (const m of meshes) {
      const name = `${m.name} ${Array.isArray(m.material) ? '' : m.material.name}`.toLowerCase();
      const slot: Slot = /core|eye|glow|emis/.test(name) ? 'core' : /blade|sword|weapon/.test(name) ? 'blade' : /cloth|cape|cloak/.test(name) ? 'cloth' : /horn|bone/.test(name) ? 'horn' : /trim|gold/.test(name) ? 'trim' : 'armor';
      m.material = material(slot);
      m.castShadow = m.receiveShadow = shadows;
      m.frustumCulled = false;
      if (lines) {
        const edges: BufferGeometry = featureEdges(m.geometry, 0.55, 0);
        if (m instanceof SkinnedMesh) {
          const l = new SkinnedLines(edges, lines(slot), m.skeleton);
          l.bindMatrix.copy(m.bindMatrix);
          l.bindMatrixInverse.copy(m.bindMatrixInverse);
          m.add(l);
        } else {
          const l = new LineSegments(edges, lines(slot));
          l.frustumCulled = false;
          m.add(l);
        }
      }
    }
    this.mixer = new AnimationMixer(scene);
    for (const name of NAMES) {
      const clip = model.clips[name];
      if (!clip) continue;
      const a = this.mixer.clipAction(clip);
      a.setLoop(name === 'idle' ? LoopRepeat : LoopOnce, Infinity);
      a.clampWhenFinished = true;
      a.play();
      a.setEffectiveWeight(name === 'idle' ? 1 : 0);
      this.actions[name] = a;
    }
  }

  sync(f: Frame): void {
    if (this.model.hasClips) {
      const { clip, time, impact } = this.model.cue;
      const use = this.actions[clip] ? clip : 'idle';
      for (const name of NAMES) this.actions[name]?.setEffectiveWeight(name === use ? 1 : 0);
      const a = this.actions[use];
      if (a) {
        const d = a.getClip().duration;
        // Attack clips are stretched so their 60% mark, the usual contact frame, lands on the impact.
        a.time = use === 'idle' ? time % d : impact > 0 ? Math.min(d * 0.999, time <= impact ? (time / impact) * d * 0.6 : d * (0.6 + 0.4 * Math.min(1, (time - impact) / 0.8))) : Math.min(time, d * 0.999);
        a.paused = false;
        this.mixer.update(0);
      }
      this.root.matrix.identity();
    } else {
      // No clips: the whole body leans, twists, crouches and lunges with the master pose.
      f.boss[J.hips].decompose(p, q, s);
      const drop = p.y / REST_HIP;
      lean.copy(q).slerp(torso.setFromRotationMatrix(f.boss[J.chest]), 0.55);
      s.set(2 - drop, drop, 2 - drop).clampScalar(0.55, 1.35);
      this.root.matrix.compose(p.set(p.x, 0, p.z), lean, s);
    }
    this.root.matrixWorldNeedsUpdate = true;
  }
}
