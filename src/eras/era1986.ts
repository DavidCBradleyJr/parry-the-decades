import { BufferAttribute, BufferGeometry, LinearFilter, LineSegments, NearestFilter, ShaderMaterial, Vector2, Vector3, WebGLRenderTarget, type Material } from 'three';
import type { Slot } from '../boss/parts';
import { featureEdges } from '../boss/body';
import { lowSize } from '../config';
import { makeJoints } from '../combat/rig';
import { Glint, Slash, Sparks } from '../render/effects';
import { SKY_DIR, type Frame } from '../render/frame';
import { Pass } from '../render/fullscreen';
import { VECTOR_FRAG, VECTOR_VERT } from '../shaders/legacy';
import { EraView, type EraContext } from './view';

const POSE_HZ = 12;

/** Vector display: hidden-line wireframe on black, stepped poses, phosphor trails and a curved tube. */
export class Era1986 extends EraView {
  readonly index = 0;
  readonly output = new WebGLRenderTarget(4, 4, { depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  readonly compileTarget = new WebGLRenderTarget(320, 240, { minFilter: NearestFilter, magFilter: NearestFilter });
  readonly hudTarget = new WebGLRenderTarget(320, 240, { depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
  private readonly trail = [0, 1].map(() => new WebGLRenderTarget(320, 240, { depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter }));
  private readonly glow = [0, 1].map(() => new WebGLRenderTarget(160, 120, { depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
  private readonly sparks = new Sparks({ count: 46, size: 0.02, stretch: 0.07, speed: 8, life: 0.7, gain: 1, hot: [1, 1, 0.7], cool: [1, 0.5, 0.1], minPixels: 1 });
  private readonly slash = new Slash([1, 1, 1], true);
  private readonly glint = new Glint(1, 0.13, 'cross');
  private readonly lit: { m: ShaderMaterial; base: number }[] = [];
  private readonly edge: ShaderMaterial;
  private readonly persist: Pass;
  private readonly copy: Pass;
  private readonly blur: Pass;
  private readonly tube: Pass;
  private readonly heldBoss = makeJoints();
  private readonly heldPlayer = makeJoints();
  private held = -1;
  private lastFx = -1;
  private flip = 0;

  constructor(ctx: EraContext) {
    super(ctx);
    const black = new ShaderMaterial({ uniforms: { color: { value: new Vector3() }, gain: { value: 0 }, fade: { value: 0 } }, vertexShader: VECTOR_VERT, fragmentShader: VECTOR_FRAG, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4, side: 2 });
    const line = (r: number, g: number, b: number, fade = 0, gain = 1) => {
      const m = new ShaderMaterial({ uniforms: { color: { value: new Vector3(r, g, b) }, gain: { value: gain }, fade: { value: fade } }, vertexShader: VECTOR_VERT, fragmentShader: VECTOR_FRAG });
      this.lit.push({ m, base: gain });
      return m;
    };
    const red = line(1, 0.13, 0.2), hot = line(1, 0.85, 0.2), dim = line(0.62, 0.07, 0.2), bone = line(1, 0.5, 0.2);
    this.edge = line(1, 1, 1);
    const cyan = line(0.15, 0.95, 1), white = line(1, 1, 1), blue = line(0.1, 0.45, 0.9);
    const bossLine: Record<Slot, Material> = { armor: red, trim: red, dark: dim, horn: bone, core: hot, blade: this.edge, edge: this.edge, cloth: dim };
    const playerLine: Record<Slot, Material> = { armor: cyan, trim: cyan, dark: blue, horn: cyan, core: white, blade: white, edge: white, cloth: cyan };
    this.buildBodies(0, { boss: () => black, player: () => black, lines: { boss: (s) => bossLine[s], player: (s) => playerLine[s] } }, false);
    this.buildArena(0, { floor: black, stone: black, metal: black, far: black }, false);
    const green = line(0.1, 0.9, 0.35, 30), floor = line(0.08, 0.5, 0.75, 21), purple = line(0.45, 0.2, 0.95, 0, 0.55);
    for (const [slot, m] of [['stone', green], ['floor', floor], ['metal', green], ['far', purple]] as const) {
      const mesh = this.arena[slot]!;
      const l = new LineSegments(featureEdges(mesh.geometry, 0.55, slot === 'stone' ? 0.12 : 0), m);
      l.frustumCulled = false;
      this.scene.add(l);
      if (slot === 'floor') mesh.visible = false;
    }
    this.scene.add(this.sky(line(1, 0.35, 0.75, 0, 0.95)), this.sparks.mesh, this.glint.mesh, this.slash.mesh);

    this.persist = new Pass(
      { cur: { value: this.compileTarget.texture }, prev: { value: null }, decay: { value: 0 } },
      `uniform sampler2D cur,prev; uniform float decay; void main(){ vec3 a=texture(cur,vUv).rgb,b=texture(prev,vUv).rgb; o=vec4(max(a,b*vec3(decay,decay*1.02,decay*1.04)-.008),1.); }`,
    );
    this.copy = new Pass({ src: { value: null } }, `uniform sampler2D src; void main(){ o=texture(src,vUv); }`);
    this.blur = new Pass({ src: { value: null }, axis: { value: new Vector2() } }, `uniform sampler2D src; uniform vec2 axis; void main(){ vec3 s=vec3(0.); float w=0.; for(int i=-4;i<=4;i++){ float k=exp(-float(i*i)*.13); s+=texture(src,vUv+axis*float(i)).rgb*k; w+=k; } o=vec4(s/w,1.); }`);
    this.tube = new Pass(
      { src: { value: this.hudTarget.texture }, glow: { value: this.glow[1].texture }, time: { value: 0 }, res: { value: new Vector2() }, rows: { value: 240 }, kick: { value: 0 } },
      `uniform sampler2D src,glow; uniform float time,kick,rows; uniform vec2 res;
      void main(){ vec2 c=vUv*2.-1.; vec2 p=c*(1.+vec2(.028,.042)*(c.yx*c.yx)); p*=1.006; vec2 uv=p*.5+.5; uv.x+=kick*.0035*sin(uv.y*90.+time*70.);
        vec2 e=smoothstep(vec2(0.),vec2(.006,.009),min(uv,1.-uv)); float inside=e.x*e.y;
        float row=uv.y*rows,f=fract(row)-.5; vec3 t=texture(src,vec2(uv.x,(floor(row)+.5)/rows)).rgb;
        float lum=max(t.r,max(t.g,t.b)); float beam=exp(-f*f*mix(11.,3.2,lum)); vec3 g=texture(glow,uv).rgb;
        vec3 col=t*beam*1.5+g*1.25+t*.12; float m=mod(gl_FragCoord.x,3.); vec3 mask=vec3(m<1.?1.12:.9,m>=1.&&m<2.?1.12:.9,m>=2.?1.12:.9);
        col*=res.y>700.?mask:vec3(1.); col*=.965+.035*sin(time*376.); col*=1.-.32*dot(c*c,c*c)*.5; col+=vec3(.007,.01,.014)*(1.-dot(c,c)*.35);
        o=vec4(clamp(col,0.,1.)*inside,1.); }`,
    );
  }

  /** The striped disc behind the boss, drawn as nothing but lines. */
  private sky(m: Material): LineSegments {
    const d = new Vector3(...SKY_DIR).normalize(), x = new Vector3(-d.z, 0, d.x).normalize(), y = new Vector3().crossVectors(x, d).negate();
    if (y.y < 0) y.negate();
    const R = 0.17, far = 110, pts: number[] = [];
    const put = (u: number, v: number) => {
      const p = d.clone().addScaledVector(x, u).addScaledVector(y, v).multiplyScalar(far);
      pts.push(p.x, p.y, p.z);
    };
    for (let i = 0; i < 48; i++) for (const k of [i, i + 1]) put(Math.cos((k / 48) * Math.PI * 2) * R, Math.sin((k / 48) * Math.PI * 2) * R);
    for (let i = 0; i < 9; i++) {
      const v = -R * (0.12 + 0.86 * (i / 9) ** 0.8), w = Math.sqrt(R * R - v * v);
      put(-w, v);
      put(w, v);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3));
    const l = new LineSegments(g, m);
    l.frustumCulled = false;
    return l;
  }

  setSize(w: number, h: number): void {
    this.output.setSize(w, h);
    this.tube.u.res.value.set(w, h);
    const [lw, lh] = lowSize(w, h);
    for (const t of [this.compileTarget, this.hudTarget, ...this.trail]) t.setSize(lw, lh);
    for (const t of this.glow) t.setSize(lw / 2, lh / 2);
    this.tube.u.rows.value = lh;
  }

  update(f: Frame): void {
    // A restart rewinds the clock: drop the held pose and the phosphor along with it.
    if (f.fx < this.lastFx) {
      this.held = -1;
      this.lastFx = -1;
    }
    const tick = Math.floor(f.time * POSE_HZ + 1e-4);
    if (tick !== this.held) {
      this.held = tick;
      f.boss.forEach((m, i) => this.heldBoss[i].copy(m));
      f.player.forEach((m, i) => this.heldPlayer[i].copy(m));
    }
    this.copyPose(f, this.heldBoss, this.heldPlayer);
    this.sparks.update(f, this.hudTarget.width, this.hudTarget.height);
    this.glint.update(f);
    this.slash.update(f);
    for (const l of this.lit) l.m.uniforms.gain.value = l.base * (1 + f.flash * 0.8);
    this.edge.uniforms.color.value.set(1, 1, 1).lerp(COLOR.setFromColor(f.glintColor), Math.min(1, f.glint * 1.4));
  }

  render(f: Frame): void {
    const r = this.ctx.renderer;
    r.setRenderTarget(this.compileTarget);
    r.clear();
    r.render(this.scene, f.camera);
    const dt = this.lastFx < 0 ? 9 : Math.min(0.1, f.fx - this.lastFx);
    this.lastFx = f.fx;
    const prev = this.trail[this.flip], next = this.trail[(this.flip ^= 1)];
    this.persist.u.prev.value = prev.texture;
    this.persist.u.decay.value = Math.exp(-dt * 13);
    this.persist.render(r, next);
    this.copy.u.src.value = next.texture;
    this.copy.render(r, this.hudTarget);
  }

  override finish(f: Frame): void {
    const r = this.ctx.renderer;
    this.blur.u.src.value = this.hudTarget.texture;
    this.blur.u.axis.value.set(1.6 / this.hudTarget.width, 0);
    this.blur.render(r, this.glow[0]);
    this.blur.u.src.value = this.glow[0].texture;
    this.blur.u.axis.value.set(0, 1.6 / this.hudTarget.height);
    this.blur.render(r, this.glow[1]);
    this.tube.u.time.value = f.fx % 10;
    this.tube.u.kick.value = f.impact * f.impact;
    this.tube.render(r, this.output);
  }
}

const COLOR = new Vector3();
