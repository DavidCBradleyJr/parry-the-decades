import { DirectionalLight, DoubleSide, FogExp2, HemisphereLight, MeshPhongMaterial, PointLight, Vector2, type Material, type WebGLRenderTarget } from 'three';
import type { Maps } from '../assets/textures';
import type { Slot } from '../boss/parts';
import { midSize } from '../config';
import { Glint, Motes, Slash, Sparks } from '../render/effects';
import { Fire } from '../render/fire';
import type { Frame } from '../render/frame';
import { keyLight, skyDome, SUN } from '../render/light';
import { Pipeline } from '../render/pipeline';
import { coreColor, EraView, type EraContext } from './view';

/** Seventh-generation bombast: normal maps, hard specular, blown-out bloom and a yellow-brown filter. */
export class Era2006 extends EraView {
  readonly index = 2;
  private readonly pipe: Pipeline;
  private readonly key = keyLight(0xffdf9c, 5.2, 0.6, 1024);
  private readonly rimL = new DirectionalLight(0xffe2a8, 2.6);
  private readonly coreLight = new PointLight(0xff7a22, 20, 9, 1.8);
  private readonly hitLight = new PointLight(0xffe0a0, 0, 14, 1.6);
  private readonly sparks = new Sparks({ count: 260, size: 0.035, stretch: 0.045, speed: 8.5, life: 1.0, gain: 9, hot: [1, 0.85, 0.5], cool: [1, 0.4, 0.06] });
  private readonly slash = new Slash([5, 3.8, 2]);
  private readonly fire = new Fire(2.4, 'soft');
  private readonly glint = new Glint(5, 0.2, 'soft');
  private readonly motes = new Motes(260, [1.2, 0.85, 0.42], 0.035, -0.1, 0);
  private readonly core2: MeshPhongMaterial;
  private readonly edge: MeshPhongMaterial;
  private w = 1280;
  private h = 720;

  constructor(ctx: EraContext) {
    super(ctx);
    const b = ctx.baker;
    const t = { stone: b.bake('stone', 512, 1.5), metal: b.bake('metal', 512, 1.5), steel: b.bake('steel', 512, 1.1), cloth: b.bake('cloth', 512, 1), weave: b.bake('weave', 512, 1), horn: b.bake('horn', 512, 1.4) };
    const phong = (m: Maps, color: number, specular: number, shininess: number, normal = 1) =>
      new MeshPhongMaterial({ map: m.map, normalMap: m.normal, normalScale: new Vector2(normal, normal), color, specular, shininess });
    this.core2 = new MeshPhongMaterial({ color: 0x000000, emissive: 0xff6a18, emissiveIntensity: 6 });
    this.edge = phong(t.steel, 0xffffff, 0xffffff, 90);
    const boss: Record<Slot, Material> = {
      armor: phong(t.metal, 0xb89a80, 0xffe4b0, 46, 1.5), trim: phong(t.steel, 0xb8863a, 0xffd488, 70, 1.2), dark: phong(t.metal, 0x4a3f38, 0x8a745a, 26, 1.4), horn: phong(t.horn, 0xe0c8a0, 0xc8b088, 34, 1.4),
      core: this.core2, blade: phong(t.steel, 0xa8a49a, 0xfff2d8, 100, 1.2), edge: this.edge, cloth: phong(t.cloth, 0xb06a5a, 0x201008, 6),
    };
    const player: Record<Slot, Material> = {
      armor: phong(t.steel, 0x9aa0a4, 0xfff0d0, 60, 1.2), trim: phong(t.steel, 0xc89a48, 0xffdf9a, 70), dark: phong(t.metal, 0x4c4a48, 0x9a8a70, 24), horn: phong(t.horn, 0xffffff, 0x888888, 20),
      core: this.core2, blade: phong(t.steel, 0xe0e0e0, 0xffffff, 120), edge: phong(t.steel, 0xffffff, 0xffffff, 120), cloth: phong(t.weave, 0x6e7468, 0x181410, 6),
    };
    boss.cloth.side = player.cloth.side = DoubleSide;
    this.buildBodies(2, { boss: (s) => boss[s], player: (s) => player[s] }, true);
    const stone = phong(t.stone, 0xe0cda8, 0xa89468, 22, 1.7);
    this.buildArena(2, { floor: phong(t.stone, 0xd8c49c, 0xd8bc84, 30, 1.7), stone, metal: phong(t.steel, 0x8a7a62, 0xffe2a8, 60), far: stone }, true);
    this.rimL.position.set(-9, 6, -7);
    const front = new DirectionalLight(0xffc890, 0.85);
    front.position.set(5, 6, 10);
    this.scene.fog = new FogExp2(0x9a7a42, 0.019);
    const sky = skyDome(`float k=fbm(cl*1.4); c=mix(vec3(1.35,.95,.46),vec3(.34,.25,.13),smoothstep(-.02,.75,n.y)); c*=.65+.75*k; c+=vec3(1.7,1.15,.52)*exp(-a*5.)+vec3(9.,6.9,3.8)*smoothstep(.175,.16,a);`);
    this.scene.add(sky, this.key, this.key.target, this.rimL, front, new HemisphereLight(0xc8a468, 0x3a2a18, 0.85), this.coreLight, this.hitLight, this.fire.mesh, this.sparks.mesh, this.glint.mesh, this.slash.mesh, this.motes.mesh);
    this.pipe = new Pipeline({
      samples: 4, bloom: { threshold: 0.85, knee: 0.35, strength: 0.62, radius: 0.72 }, rays: { strength: 0.2, color: [1.1, 0.8, 0.42] },
      grade: `vec3 grade(vec3 c,vec2 uv){ c*=.82; c=c/(1.+c*.42); float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,.66); c*=vec3(1.1,.98,.68); c=mix(c,vec3(l)*vec3(1.16,.92,.52),.3);
        c=srgb(c); c=mix(c,c*c*(3.-2.*c),.62); vec2 q=uv-.5; c*=1.-dot(q,q)*1.05; return c+vec3(.022,.014,.0); }`,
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
    [this.w, this.h] = midSize(w, h);
    this.pipe.setSize(this.w, this.h);
  }

  update(f: Frame): void {
    this.copyPose(f);
    coreColor(f, 1, this.core2.emissive);
    this.coreLight.position.copy(this.core);
    this.coreLight.intensity = 16 * this.core2.emissive.r;
    this.hitLight.position.copy(f.sparkAt);
    this.hitLight.intensity = 38 * f.impact * f.impact;
    this.edge.emissive.copy(f.glintColor).multiplyScalar(f.glint * 5);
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
