import { Bone, CanvasTexture, Color, Group, Matrix4, MeshPhongMaterial, MeshStandardMaterial, NearestFilter, RepeatWrapping, ShaderMaterial, Skeleton, SkinnedMesh, SRGBColorSpace, TextureLoader, Vector3, type BufferGeometry, type Material, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { J } from '../combat/rig';
import { TOUCH } from '../config';
import { featureEdges, SkinnedLines } from './body';
import { CORE_AT, type Slot } from './parts';

interface Piece { slot: Slot; geo: BufferGeometry; joints: number[]; inverses: Matrix4[]; map: Texture | null; normal: Texture | null; orm: Texture | null }

const SLOTS: readonly Slot[] = ['armor', 'trim', 'dark', 'horn', 'core', 'cloth'];
const IDENTITY = new Matrix4();
/** Turns a free left hand from the limb frame into the blade frame that the modelled fists are fitted to. */
const FIST = new Matrix4().makeRotationX(Math.PI / 2);

/** A character file skinned to the game's own joints. The master pose drives it directly, so it needs no clips. */
export class Figure {
  private readonly pieces: Piece[] = [];
  private readonly small = new Map<Texture, Texture>();

  /** Resolves to null when the file cannot be loaded or is not rigged to the game's joints. */
  static async load(name: string, read: () => Promise<ArrayBuffer>): Promise<Figure | null> {
    const loader = new GLTFLoader();
    // Pages with a content security policy may refuse fetch() on the blob URLs of embedded textures, but allow them as images.
    loader.register((parser) => {
      parser.textureLoader = new TextureLoader(parser.options.manager);
      return { name: 'image-textures' };
    });
    const gltf = await read().then((file) => loader.parseAsync(file, '')).catch((e: unknown) => void console.warn(`${name} model did not load; using the built-in character.`, e));
    if (!gltf) return null;
    const { scene } = gltf;
    const f = new Figure();
    scene.updateMatrixWorld(true);
    let fits = true;
    scene.traverse((o: Object3D) => {
      if (!(o instanceof SkinnedMesh)) return;
      const joints: number[] = o.skeleton.bones.map((b) => J[b.name as keyof typeof J] ?? -1);
      if (joints.includes(-1)) fits = false;
      const m = (Array.isArray(o.material) ? o.material[0] : o.material) as MeshStandardMaterial;
      const name = `${m.name} ${o.name}`.toLowerCase();
      for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) {
        t.anisotropy = 8;
        if (TOUCH && (t.image as HTMLImageElement).width > 1024) t.image = resized(t.image as CanvasImageSource, 1024);
      }
      f.pieces.push({ slot: SLOTS.find((s) => name.includes(s)) ?? 'armor', geo: o.geometry, joints, inverses: o.skeleton.boneInverses.map((i) => i.clone().multiply(o.bindMatrix)), map: m.map, normal: m.normalMap, orm: m.roughnessMap });
    });
    if (fits && f.pieces.length) return f;
    console.warn(`${name} model is not rigged to the game's joints; using the built-in character.`);
    return null;
  }

  /** One era's copy: that era's materials over the shared geometry, riding the bones the era already updates. */
  dress(bones: readonly Bone[], material: (s: Slot) => Material, lines: ((s: Slot) => Material) | undefined, shadows: boolean): { root: Object3D; sync: () => void } {
    const root = new Group();
    const fist = new Bone();
    fist.matrixAutoUpdate = fist.matrixWorldAutoUpdate = false;
    const made = new Map<string, Material>();
    for (const p of this.pieces) {
      const skeleton = new Skeleton(p.joints.map((j) => (j === J.handL ? fist : bones[j])), p.inverses);
      const key = `${p.slot} ${p.map?.uuid}`;
      let m = made.get(key);
      if (!m) made.set(key, (m = this.wear(material(p.slot), p)));
      const mesh = new SkinnedMesh(p.geo, m);
      mesh.bind(skeleton, IDENTITY);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = shadows;
      root.add(mesh);
      if (lines) root.add(new SkinnedLines(featureEdges(p.geo, 0.5), lines(p.slot), skeleton));
    }
    const sync = () => {
      const hand = bones[J.handL].matrixWorld, blade = bones[J.blade].matrixWorld;
      a.setFromMatrixColumn(hand, 1).normalize();
      b.setFromMatrixColumn(blade, 1).normalize();
      fist.matrixWorld.copy(hand);
      if (a.dot(b) < 0.9999) fist.matrixWorld.multiply(FIST);
    };
    return { root, sync };
  }

  /** The era's own material for this slot, wearing the model's painted surface in place of the baked one. */
  private wear(base: Material, p: Piece): Material {
    if (!p.map) return base;
    if (base instanceof ShaderMaterial) {
      if (!base.uniforms.map) return base;
      // Uniform objects stay shared with the era, so its lights still reach this copy.
      const m = new ShaderMaterial({ vertexShader: base.vertexShader, fragmentShader: base.fragmentShader, side: base.side });
      m.uniforms = { ...base.uniforms, map: { value: this.shrink(p.map) }, uvScale: { value: 1 }, tint: { value: new Vector3(1.5, 1.4, 1.6) } };
      return m;
    }
    const m = base.clone() as MeshStandardMaterial | MeshPhongMaterial;
    m.map = p.map;
    if (p.normal) m.normalMap = p.normal;
    m.color.lerp(WHITE, 0.75);
    if (m instanceof MeshStandardMaterial && p.orm) {
      m.roughnessMap = m.metalnessMap = p.orm;
      m.roughness = Math.min(1, m.roughness);
    }
    if (base.onBeforeCompile !== Object.getPrototypeOf(base).onBeforeCompile) {
      // The 2026 fractures are drawn in chest space, which a model reaches through its bind matrix.
      const at = p.joints.indexOf(J.chest), fit = { value: new Matrix4().makeTranslation(CORE_AT.ours[0] - CORE_AT.model[0], CORE_AT.ours[1] - CORE_AT.model[1], 0).multiply(p.inverses[at] ?? IDENTITY) }, joint = { value: at };
      m.onBeforeCompile = (s, r) => {
        base.onBeforeCompile(s, r);
        s.uniforms.chestFit = fit;
        s.uniforms.chestJoint = joint;
      };
      m.customProgramCacheKey = () => 'figure-fracture';
    }
    return m;
  }

  /** A 128-pixel, unfiltered copy for 1996. */
  private shrink(t: Texture): Texture {
    let out = this.small.get(t);
    if (!out) {
      out = new CanvasTexture(resized(t.image as CanvasImageSource, 128));
      out.flipY = false;
      out.colorSpace = SRGBColorSpace;
      out.minFilter = out.magFilter = NearestFilter;
      out.generateMipmaps = false;
      out.wrapS = out.wrapT = RepeatWrapping;
      this.small.set(t, out);
    }
    return out;
  }
}

function resized(image: CanvasImageSource, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, size, size);
  return c;
}

const a = new Vector3(), b = new Vector3(), WHITE = new Color(1, 1, 1);
