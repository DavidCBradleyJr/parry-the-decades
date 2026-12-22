import { BackSide, Color, DoubleSide, HalfFloatType, Mesh, NearestFilter, ShaderMaterial, SphereGeometry, Vector2, Vector3, WebGLRenderTarget, type Material, type Texture } from 'three';
import type { Slot } from '../boss/parts';
import { lowSize } from '../config';
import { Glint, Slash, Sparks } from '../render/effects';
import { Fire } from '../render/fire';
import { SKY_DIR, type Frame } from '../render/frame';
import { Pass } from '../render/fullscreen';
import { LOWPOLY_FRAG, LOWPOLY_VERT } from '../shaders/legacy';
import { coreColor, EraView, type EraContext } from './view';

/** Early 3D console: wobbling low-poly, swimming textures, vertex light, 15-bit dither and a wall of fog. */
export class Era1996 extends EraView {
  readonly index = 1;
  readonly output = new WebGLRenderTarget(320, 240, { depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
  readonly hudTarget = this.output;
  readonly compileTarget = new WebGLRenderTarget(320, 240, { type: HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter });
  private readonly sparks = new Sparks({ count: 70, size: 0.05, stretch: 0.012, speed: 7.5, life: 0.8, gain: 1, hot: [1, 1, 0.7], cool: [1, 0.35, 0.05], square: true, minPixels: 1.4 });
  private readonly slash = new Slash([0.9, 1, 1.1], true);
  private readonly fire = new Fire(1, 'pixel');
  private readonly glint = new Glint(1, 0.12, 'cross');
  private readonly quantise: Pass;
  private readonly shared = {
    keyDir: { value: new Vector3(...SKY_DIR).normalize() }, keyColor: { value: new Vector3(0.6, 0.46, 0.8) }, fillColor: { value: new Vector3(0.62, 0.4, 0.3) }, ambient: { value: new Vector3(0.1, 0.085, 0.17) },
    corePos: { value: this.core }, coreColor: { value: new Color() }, hitPos: { value: new Vector3() }, hitColor: { value: new Vector3() },
    fogColor: { value: new Vector3(0.05, 0.03, 0.105) }, fog: { value: new Vector2(10.5, 25) }, grid: { value: new Vector2(160, 120) },
  };
  private readonly glow = { value: new Color() };
  private readonly edge = { value: new Color() };

  constructor(ctx: EraContext) {
    super(ctx);
    const tex = Object.fromEntries((['stone', 'metal', 'steel', 'cloth', 'weave', 'horn'] as const).map((k) => [k, ctx.baker.bake(k, 64, 1, true).map])) as Record<string, Texture>;
    const black = { value: new Color(0, 0, 0) };
    const mat = (map: Texture, tint: [number, number, number], scale = 1, emissive: { value: Color } = black) =>
      new ShaderMaterial({ uniforms: { ...this.shared, map: { value: map }, tint: { value: new Vector3(...tint) }, emissive, uvScale: { value: scale } }, vertexShader: LOWPOLY_VERT, fragmentShader: LOWPOLY_FRAG });
    const boss: Record<Slot, Material> = {
      armor: mat(tex.metal, [0.5, 0.3, 0.42], 0.35), trim: mat(tex.steel, [1.35, 0.8, 0.2], 0.3), dark: mat(tex.metal, [0.42, 0.36, 0.5], 0.8), horn: mat(tex.horn, [2.9, 2.5, 1.9]),
      core: mat(tex.steel, [0.4, 0.15, 0.05], 1, this.glow), blade: mat(tex.steel, [0.85, 0.9, 1.05], 0.5), edge: mat(tex.steel, [1.4, 1.4, 1.5], 1, this.edge), cloth: mat(tex.cloth, [1.7, 0.8, 0.9], 0.6),
    };
    const player: Record<Slot, Material> = {
      armor: mat(tex.steel, [0.62, 0.78, 1.1], 0.6), trim: mat(tex.steel, [1.1, 0.8, 0.3], 0.6), dark: mat(tex.metal, [0.5, 0.55, 0.75], 0.8), horn: mat(tex.horn, [1, 1, 1]),
      core: mat(tex.steel, [1, 1, 1]), blade: mat(tex.steel, [1.3, 1.4, 1.6], 0.5), edge: mat(tex.steel, [1.6, 1.7, 1.9]), cloth: mat(tex.weave, [0.22, 1.05, 1.45], 0.6),
    };
    // Cape and scarf are single sheets seen from both sides.
    boss.cloth.side = player.cloth.side = DoubleSide;
    this.buildBodies(1, { boss: (s) => boss[s], player: (s) => player[s] }, false);
    const stone = mat(tex.stone, [0.85, 0.72, 0.98], 0.5);
    this.buildArena(1, { floor: mat(tex.stone, [0.72, 0.58, 0.74], 0.55), stone, metal: mat(tex.steel, [0.7, 0.62, 0.7]), far: stone }, false);
    this.arena.far!.visible = false;
    const sky = new Mesh(new SphereGeometry(90, 24, 12), new ShaderMaterial({
      side: BackSide, depthWrite: false, uniforms: { sun: { value: new Vector3(...SKY_DIR).normalize() } },
      vertexShader: `varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); }`,
      fragmentShader: `uniform vec3 sun; varying vec3 d; void main(){ vec3 n=normalize(d); vec3 c=mix(vec3(.05,.03,.105),vec3(.008,.006,.03),smoothstep(.1,.75,n.y)); float a=acos(clamp(dot(n,sun),-1.,1.));
        c+=vec3(.32,.1,.2)*exp(-a*4.5); float disc=step(a,.165); c=mix(c,vec3(.95,.62,.5)*(.72+.28*step(.1,sin(n.x*46.)*sin(n.y*39.+1.))),disc); gl_FragColor=vec4(c,1.); }`,
    }));
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    this.scene.add(sky, this.fire.mesh, this.sparks.mesh, this.glint.mesh, this.slash.mesh);
    this.quantise = new Pass({ src: { value: this.compileTarget.texture }, flash: { value: 0 } }, `
      uniform sampler2D src; uniform float flash;
      const float B[16]=float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
      void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec3 c=texelFetch(src,p,0).rgb; c=pow(clamp(c,0.,1.),vec3(1./2.2)); c+=flash*vec3(.22,.2,.16);
        float d=(B[(p.y&3)*4+(p.x&3)]+.5)/16.-.5; o=vec4(floor(clamp(c+d/31.,0.,1.)*31.+.5)/31.,1.); }`);
  }

  setSize(width: number, height: number): void {
    const [w, h] = lowSize(width, height);
    this.output.setSize(w, h);
    this.compileTarget.setSize(w, h);
    this.shared.grid.value.set(w / 2, h / 2);
  }

  update(f: Frame): void {
    this.copyPose(f);
    coreColor(f, 0.9, this.glow.value);
    this.shared.coreColor.value.copy(this.glow.value).multiplyScalar(0.7);
    this.shared.hitPos.value.copy(f.sparkAt);
    this.shared.hitColor.value.set(1.5, 1.05, 0.55).multiplyScalar(f.impact * f.impact);
    this.edge.value.copy(f.glintColor).multiplyScalar(f.glint * 0.9);
    this.sparks.update(f, this.output.width, this.output.height);
    this.fire.update(f.fx);
    this.glint.update(f);
    this.slash.update(f);
  }

  render(f: Frame): void {
    const r = this.ctx.renderer;
    r.setRenderTarget(this.compileTarget);
    r.clear();
    r.render(this.scene, f.camera);
    this.quantise.u.flash.value = f.flash * 0.25;
    this.quantise.render(r, this.output);
  }
}
