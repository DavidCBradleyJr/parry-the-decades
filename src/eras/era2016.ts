import { DirectionalLight, DoubleSide, FogExp2, HemisphereLight, MeshStandardMaterial, PMREMGenerator, PointLight, Scene, Vector2, type Material, type WebGLRenderTarget } from 'three';
import type { Maps } from '../assets/textures';
import type { Slot } from '../boss/parts';
import { Glint, Motes, Slash, Sparks } from '../render/effects';
import { Fire, fireLit } from '../render/fire';
import type { Frame } from '../render/frame';
import { keyLight, skyDome, SUN } from '../render/light';
import { Pipeline } from '../render/pipeline';
import { coreColor, EraView, type EraContext } from './view';

const SKY = `float k=fbm(cl*1.1+vec2(2.,0.)); c=mix(vec3(.95,.42,.2),vec3(.045,.17,.22),smoothstep(-.05,.5,n.y+.12*k)); c*=.55+.8*k; c=mix(c,vec3(.035,.05,.055),smoothstep(0.,-.12,n.y));
  c+=vec3(1.5,.62,.2)*exp(-a*4.2)+vec3(15.,9.2,4.6)*smoothstep(.172,.163,a);`;

/** Physically based: image-based light, soft shadows, ground-truth AO, dense sparks, teal and orange. */
export class Era2016 extends EraView {
  readonly index = 3;
  private readonly pipe: Pipeline;
  private readonly key = keyLight(0xffb070, 7.5, 2.6);
  private readonly coreLight = new PointLight(0xff6a20, 20, 10, 1.9);
  private readonly hitLight = new PointLight(0xffc890, 0, 16, 1.7);
  private readonly sparks = new Sparks({ count: 5200, size: 0.0085, stretch: 0.03, speed: 10, life: 1.5, gain: 14, hot: [1, 0.72, 0.36], cool: [1, 0.26, 0.04], minPixels: 0.7 });
  private readonly slash = new Slash([3, 5, 6]);
  private readonly fire = new Fire(4, 'soft');
  private readonly glint = new Glint(7, 0.2, 'soft');
  private readonly motes = new Motes(420, [1.6, 0.75, 0.35], 0.02, 0.16, 0.6);
  private readonly core2: MeshStandardMaterial;
  private readonly edge: MeshStandardMaterial;
  private h = 720;
  private w = 1280;

  constructor(ctx: EraContext) {
    super(ctx);
    const b = ctx.baker;
    const t = { stone: b.bake('stone', 1024, 1.3), metal: b.bake('metal', 1024, 1.15), steel: b.bake('steel', 1024, 0.8), cloth: b.bake('cloth', 512, 1), weave: b.bake('weave', 512, 1), horn: b.bake('horn', 512, 1.2) };
    const pbr = (m: Maps, color: number, o: { rough?: number; metal?: number; normal?: number; env?: number } = {}) =>
      new MeshStandardMaterial({ map: m.map, normalMap: m.normal, roughnessMap: m.orm, metalnessMap: m.orm, aoMap: null, color, roughness: o.rough ?? 1, metalness: o.metal ?? 1, normalScale: new Vector2(o.normal ?? 1, o.normal ?? 1), envMapIntensity: o.env ?? 1 });
    this.core2 = new MeshStandardMaterial({ color: 0x100400, emissive: 0xff5a14, emissiveIntensity: 7, roughness: 0.4 });
    this.edge = pbr(t.steel, 0xffffff, { rough: 0.7 });
    const boss: Record<Slot, Material> = {
      armor: pbr(t.metal, 0xb4b8bc), trim: pbr(t.steel, 0xb0682c, { rough: 1.05 }), dark: pbr(t.metal, 0x4a5052, { rough: 1.35, metal: 0.7 }), horn: pbr(t.horn, 0xd8c8b0),
      core: this.core2, blade: pbr(t.steel, 0x9aa4a8, { rough: 0.95 }), edge: this.edge, cloth: pbr(t.cloth, 0x9a4634),
    };
    const player: Record<Slot, Material> = {
      armor: pbr(t.steel, 0x8a9498), trim: pbr(t.steel, 0xb4743a), dark: pbr(t.metal, 0x4c5456, { metal: 0.4, rough: 1.4 }), horn: pbr(t.horn, 0xffffff),
      core: this.core2, blade: pbr(t.steel, 0xe8eef0, { rough: 0.7 }), edge: pbr(t.steel, 0xffffff, { rough: 0.5 }), cloth: pbr(t.weave, 0xffffff),
    };
    // Teal hood against the orange key.
    (player.cloth as MeshStandardMaterial).color.setRGB(0.05, 0.42, 0.5);
    boss.cloth.side = player.cloth.side = DoubleSide;
    this.buildBodies(3, { boss: (s) => boss[s], player: (s) => player[s] }, true);
    const stone = pbr(t.stone, 0xc4c8c8, { metal: 0 });
    const floor = pbr(t.stone, 0xb8bcbc, { metal: 0, rough: 0.92, normal: 1.1 });
    fireLit(stone, 9, 'stone');
    fireLit(floor, 9, 'floor');
    this.buildArena(3, { floor, stone, metal: pbr(t.steel, 0x7c8488), far: stone }, true);

    const envScene = new Scene();
    envScene.add(skyDome(SKY.replace('vec3(15.,9.2,4.6)', 'vec3(30.,18.,9.)')));
    const pmrem = new PMREMGenerator(ctx.renderer);
    this.scene.environment = pmrem.fromScene(envScene, 0.02, 0.1, 200).texture;
    this.scene.environmentIntensity = 0.85;
    pmrem.dispose();

    const fill = new DirectionalLight(0x5cc4d8, 1.35);
    fill.position.set(7, 5, 9);
    const rim = new DirectionalLight(0xff8a40, 2.2);
    rim.position.set(9, 5, -8);
    this.scene.fog = new FogExp2(0x2c3a3c, 0.0135);
    this.scene.add(skyDome(SKY), this.key, this.key.target, fill, rim, new HemisphereLight(0x3f7f8c, 0x40240f, 0.35), this.coreLight, this.hitLight, this.fire.mesh, this.sparks.mesh, this.glint.mesh, this.slash.mesh, this.motes.mesh);
    this.pipe = new Pipeline({
      samples: 4, ao: { radius: 0.9, power: 1.6 }, bloom: { threshold: 1.3, knee: 0.5, strength: 0.16, radius: 0.62 },
      grade: `vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
        vec3 grade(vec3 c,vec2 uv){ c=aces(c*.78); float l=dot(c,vec3(.2126,.7152,.0722)); vec3 teal=vec3(.72,1.05,1.12),orange=vec3(1.12,.97,.8);
          c*=mix(teal,orange,smoothstep(.08,.6,l)); c=mix(vec3(l),c,1.12); c=srgb(c); vec2 q=uv-.5; return c*(1.-dot(q,q)*.62); }`,
    });
    this.pipe.sun.copy(SUN);
  }

  get output(): WebGLRenderTarget {
    return this.pipe.output;
  }
  get hudTarget(): WebGLRenderTarget {
    return this.pipe.output;
  }
  get compileTarget(): WebGLRenderTarget {
    return this.pipe.scene;
  }
  setSize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.pipe.setSize(w, h);
  }

  update(f: Frame): void {
    this.copyPose(f);
    coreColor(f, 1, this.core2.emissive);
    this.coreLight.position.copy(this.core);
    this.coreLight.intensity = 20 * this.core2.emissive.r;
    this.hitLight.position.copy(f.sparkAt);
    this.hitLight.intensity = 80 * f.impact * f.impact;
    this.edge.emissive.copy(f.glintColor).multiplyScalar(f.glint * 7);
    this.sparks.update(f, this.w, this.h);
    this.fire.update(f.fx);
    this.glint.update(f);
    this.slash.update(f);
    this.motes.update(f.fx, this.h);
  }

  render(f: Frame): void {
    this.ctx.renderer.shadowMap.needsUpdate = true;
    this.pipe.render(this.ctx.renderer, this.scene, f.camera, f.fx);
  }
}
