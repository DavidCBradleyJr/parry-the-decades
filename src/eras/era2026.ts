import { BoxGeometry, Color, DirectionalLight, DoubleSide, FogExp2, HalfFloatType, HemisphereLight, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PerspectiveCamera, PMREMGenerator, PointLight, Scene, Vector2, Vector3, WebGLRenderTarget, type Material } from 'three';
import type { Maps } from '../assets/textures';
import type { Slot } from '../boss/parts';
import { COMBAT, PLAYER_POS, RENDER } from '../config';
import { J } from '../combat/rig';
import { Glint, Motes, Slash, Sparks } from '../render/effects';
import { Fire, fireLit } from '../render/fire';
import type { Frame } from '../render/frame';
import { keyLight, skyDome, SUN } from '../render/light';
import { Pipeline } from '../render/pipeline';
import { FRACTURE_FRAG, FRACTURE_VERT, WET_FLOOR } from '../shaders/modern';
import { coreColor, EraView, type EraContext } from './view';

const SKY = `float k=fbm(cl*1.2+vec2(5.,1.)); float k2=fbm(cl*2.6-vec2(3.,2.)); c=mix(vec3(.034,.06,.095),vec3(.003,.005,.011),smoothstep(-.02,.6,n.y)); c*=.45+1.1*k;
  c+=vec3(.2,.33,.46)*exp(-a*5.5)*(.5+.8*k2); float disc=smoothstep(.1685,.166,a); float crater=fbm(n.xy*19.)*.6+fbm(n.xy*47.)*.3; c=mix(c,vec3(3.1,3.5,3.9)*(.35+.95*crater),disc*(1.-.55*smoothstep(.45,.75,k)));
  c+=vec3(.8,1.05,1.3)*exp(-abs(a-.168)*60.)*.7;`;

/** The payoff: wet stone mirroring the fight, shadowed volumetric light, crisp layered materials. */
export class Era2026 extends EraView {
  readonly index = 4;
  private readonly pipe: Pipeline;
  private readonly key = keyLight(0xcfe6ff, 8, 2.0);
  private readonly coreLight = new PointLight(0xff5a18, 30, 11, 1.9);
  private readonly hitLight = new PointLight(0xfff0dc, 0, 18, 1.7);
  private readonly sparks = new Sparks({ count: 4200, size: 0.008, stretch: 0.034, speed: 11, life: 1.8, gain: 18, hot: [1, 0.86, 0.7], cool: [1, 0.3, 0.06], minPixels: 0.7 });
  private readonly slash = new Slash([5, 8, 11]);
  private readonly fire = new Fire(6, 'soft');
  private readonly glint = new Glint(9, 0.24, 'soft');
  private readonly motes = new Motes(520, [2.6, 0.75, 0.2], 0.014, 0.3, 0.8);
  private readonly mirror = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 0, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
  private readonly mirrorCam = new PerspectiveCamera();
  private readonly core2: MeshStandardMaterial;
  private readonly edge: MeshPhysicalMaterial;
  private readonly wet = {
    tMirror: { value: this.mirror.texture }, mirrorMatrix: { value: new Matrix4() }, tNoise: { value: null as unknown }, wetTime: { value: 0 },
    ringAt: { value: new Vector3() }, ringHits: { value: 5 }, ringMax: { value: COMBAT.playerHits }, ringShow: { value: 1 }, hurt: { value: 0 }, wave: { value: new Vector3(0, 0, 9) },
  };
  private readonly crack = { crack: { value: 0 }, crackColor: { value: new Color() }, chestJoint: { value: J.chest as number }, chestFit: { value: new Matrix4() } };
  private shownCrack = 0.62;
  private lastFx = 0;
  private w = 1280;
  private h = 720;

  constructor(ctx: EraContext) {
    super(ctx);
    const b = ctx.baker;
    const t = { stone: b.bake('stone', 2048, 1.25), metal: b.bake('metal', 2048, 1.0), steel: b.bake('steel', 1024, 0.7), cloth: b.bake('cloth', 1024, 1), weave: b.bake('weave', 1024, 1), horn: b.bake('horn', 1024, 1.2) };
    const pbr = (m: Maps, color: number, o: { rough?: number; metal?: number; normal?: number; coat?: number; coatRough?: number; env?: number; sheen?: number } = {}) =>
      new MeshPhysicalMaterial({
        map: m.map, normalMap: m.normal, roughnessMap: m.orm, metalnessMap: m.orm, color, roughness: o.rough ?? 1, metalness: o.metal ?? 1,
        normalScale: new Vector2(o.normal ?? 1, o.normal ?? 1), clearcoat: o.coat ?? 0, clearcoatRoughness: o.coatRough ?? 0.2, envMapIntensity: o.env ?? 1,
        sheen: o.sheen ?? 0, sheenRoughness: 0.5, sheenColor: 0xff8060,
      });
    this.core2 = new MeshStandardMaterial({ color: 0x0a0200, emissive: 0xff5010, emissiveIntensity: 9, roughness: 0.3 });
    this.edge = pbr(t.steel, 0xffffff, { rough: 0.55 });
    const armor = pbr(t.metal, 0xa4acb8, { rough: 0.95, normal: 2.0, coat: 0.25, coatRough: 0.3 });
    armor.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.crack);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${FRACTURE_VERT.head}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${FRACTURE_VERT.body}`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRACTURE_FRAG.head}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FRACTURE_FRAG.body}`);
    };
    const boss: Record<Slot, Material> = {
      armor, trim: pbr(t.steel, 0xa8743c, { rough: 0.95, coat: 0.3 }), dark: pbr(t.metal, 0x30343a, { rough: 1.3, metal: 0.8 }), horn: pbr(t.horn, 0x8f8378, { rough: 0.9, coat: 0.6, coatRough: 0.25 }),
      core: this.core2, blade: pbr(t.steel, 0x8d97a2, { rough: 0.8, normal: 1.6, coat: 0.4, coatRough: 0.12 }), edge: this.edge, cloth: pbr(t.cloth, 0x8a2a22, { rough: 0.85, sheen: 0.6 }),
    };
    const player: Record<Slot, Material> = {
      armor: pbr(t.steel, 0x8d99a6, { rough: 0.9, coat: 0.5 }), trim: pbr(t.steel, 0xb08a58), dark: pbr(t.metal, 0x32383e, { rough: 1.3, metal: 0.4 }), horn: pbr(t.horn, 0xffffff),
      core: this.core2, blade: pbr(t.steel, 0xf0f6ff, { rough: 0.55, coat: 0.5, coatRough: 0.08 }), edge: pbr(t.steel, 0xffffff, { rough: 0.35 }), cloth: pbr(t.weave, 0xffffff, { rough: 0.8 }),
    };
    (player.cloth as MeshPhysicalMaterial).color.setRGB(0.03, 0.26, 0.42);
    boss.cloth.side = player.cloth.side = DoubleSide;
    this.buildBodies(4, { boss: (s) => boss[s], player: (s) => player[s] }, true);

    const floor = pbr(t.stone, 0x596069, { metal: 0, rough: 0.85, env: 0.25 });
    floor.specularIntensity = 0.3;
    this.wet.tNoise.value = ctx.noise;
    floor.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.wet);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWet;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWet=(modelMatrix*vec4(position,1.)).xyz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${WET_FLOOR.head}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${WET_FLOOR.surface}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${WET_FLOOR.normal}`)
        .replace('#include <opaque_fragment>', `${WET_FLOOR.mirror}\n#include <opaque_fragment>`);
    };
    const stone = pbr(t.stone, 0x7a828e, { metal: 0, coat: 0.25, coatRough: 0.4 });
    fireLit(stone, 16, 'stone');
    fireLit(floor, 14, 'wet');
    this.buildArena(4, { floor, stone, metal: pbr(t.steel, 0x6a727c, { rough: 0.9 }), far: stone }, true);

    const envScene = new Scene();
    envScene.add(skyDome(SKY.replace('vec3(3.1,3.5,3.9)', 'vec3(24.,28.,33.)')));
    // Long softboxes: thin, bright reflections are what make the armour read as polished steel.
    for (const [x, y, z, w, h, power, warm] of [[-13, 7, 4, 1.4, 15, 9, 0], [14, 5, 1, 1.0, 12, 5, 1], [3, 15, 8, 14, 1.2, 5, 0], [-5, 4, 14, 0.7, 9, 3.2, 0], [7, 2, 13, 5, 0.6, 2.2, 1]] as const) {
      const panel = new Mesh(new BoxGeometry(w, h, 0.1), new MeshBasicMaterial({ color: new Color(warm ? 1 : 0.62, warm ? 0.5 : 0.84, warm ? 0.26 : 1.05).multiplyScalar(power) }));
      panel.position.set(x, y, z);
      panel.lookAt(0, 3, 0);
      envScene.add(panel);
    }
    const pmrem = new PMREMGenerator(ctx.renderer);
    this.scene.environment = pmrem.fromScene(envScene, 0.015, 0.1, 200).texture;
    this.scene.environmentIntensity = 1.25;
    pmrem.dispose();

    const fill = new DirectionalLight(0x86a8d0, 0.75);
    fill.position.set(6, 7, 10);
    const rim = new DirectionalLight(0xa8ccff, 3.4);
    rim.position.set(-10, 5, -5);
    const warm = new DirectionalLight(0xff7038, 0.8);
    warm.position.set(11, 3, -3);
    this.scene.fog = new FogExp2(0x0a1018, 0.012);
    this.scene.add(skyDome(SKY), this.key, this.key.target, fill, rim, warm, new HemisphereLight(0x32465e, 0x0c0806, 0.35), this.coreLight, this.hitLight, this.fire.mesh, this.sparks.mesh, this.glint.mesh, this.slash.mesh, this.motes.mesh);
    this.pipe = new Pipeline({
      samples: 4, ao: { radius: 1.0, power: 1.7 }, fog: { light: this.key, noise: ctx.noise, color: [0.62, 0.84, 1.08], density: 0.023 }, rays: { strength: 0.2, color: [0.62, 0.84, 1.1] },
      bloom: { threshold: 1.5, knee: 0.6, strength: 0.13, radius: 0.6 }, aberration: true,
      grade: `// Hejl-Burgess filmic curve: its output is already display encoded.
        vec3 film(vec3 x){ x=max(vec3(0.),x-.0022); return (x*(6.2*x+.5))/(x*(6.2*x+1.7)+.06); }
        vec3 grade(vec3 c,vec2 uv){ c*=.98; float peak=max(c.r,max(c.g,c.b)); vec3 t=film(c); vec3 h=film(vec3(peak))*mix(c/max(peak,1e-4),vec3(1.),smoothstep(2.,14.,peak)); c=mix(t,h,.45);
          float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,1.1); c*=mix(vec3(.94,1.,1.07),vec3(1.03,1.,.965),smoothstep(.05,.7,l)); c=mix(c,c*c*(3.-2.*c),.8); vec2 q=uv-.5; return c*(1.-dot(q,q)*.75); }`,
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
    this.mirror.setSize(Math.ceil(w * RENDER.reflect), Math.ceil(h * RENDER.reflect));
  }

  update(f: Frame): void {
    this.copyPose(f);
    const dt = f.fx < this.lastFx ? 9 : Math.min(0.1, f.fx - this.lastFx);
    this.lastFx = f.fx;
    coreColor(f, 1, this.core2.emissive);
    this.coreLight.position.copy(this.core);
    this.coreLight.intensity = 11 * this.core2.emissive.r;
    this.hitLight.position.copy(f.sparkAt);
    this.hitLight.intensity = 110 * f.impact * f.impact;
    this.edge.emissive.copy(f.glintColor).multiplyScalar(f.glint * 9);
    this.pipe.setFog(this.core, 1.1 * this.core2.emissive.r + f.finishGlow * 2, SUN);
    this.pipe.impact = f.impact;
    this.sparks.update(f, this.w, this.h);
    this.fire.update(f.fx);
    this.glint.update(f);
    this.slash.update(f);
    this.motes.update(f.fx, this.h);

    // Boss health lives in his chest: each parry in this era opens the armour further.
    const lost = 1 - Math.min(1, f.bossHealth);
    this.shownCrack += (0.62 + 0.75 * lost - this.shownCrack) * (1 - Math.exp(-dt * 9));
    this.crack.crack.value = this.shownCrack;
    this.crack.crackColor.value.copy(this.core2.emissive).multiplyScalar(8);

    const w = this.wet;
    w.wetTime.value = f.fx;
    w.ringAt.value.set(PLAYER_POS[0], 0, PLAYER_POS[2]);
    w.ringHits.value = f.playerHits;
    w.ringShow.value = f.hud ? 1 : 0;
    w.hurt.value = f.hurt;
    w.wave.value.set(f.sparkAt.x, f.sparkAt.z, f.sparkAge);
  }

  /** Renders the arena mirrored through y=0 into the floor's reflection map. */
  private renderMirror(camera: PerspectiveCamera): void {
    const r = this.ctx.renderer, m = this.mirrorCam, floor = this.arena.floor!;
    eye.setFromMatrixPosition(camera.matrixWorld);
    ahead.set(0, 0, -1).transformDirection(camera.matrixWorld).add(eye);
    up.set(0, 1, 0).transformDirection(camera.matrixWorld);
    m.position.set(eye.x, -eye.y, eye.z);
    m.up.set(up.x, -up.y, up.z);
    m.lookAt(ahead.x, -ahead.y, ahead.z);
    m.updateMatrixWorld();
    m.projectionMatrix.copy(camera.projectionMatrix);
    m.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    this.wet.mirrorMatrix.value.copy(BIAS).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    floor.visible = false;
    r.setRenderTarget(this.mirror);
    r.clear();
    r.render(this.scene, m);
    floor.visible = true;
  }

  render(f: Frame): void {
    this.ctx.renderer.shadowMap.needsUpdate = true;
    this.renderMirror(f.camera);
    this.pipe.render(this.ctx.renderer, this.scene, f.camera, f.fx);
  }
}

const eye = new Vector3(), ahead = new Vector3(), up = new Vector3();
const BIAS = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
