import { DepthTexture, HalfFloatType, LinearFilter, Matrix4, NearestFilter, RGBAFormat, UnsignedIntType, Vector2, Vector3, WebGLRenderTarget, type Camera, type DirectionalLight, type IUniform, type PerspectiveCamera, type Scene, type Texture, type WebGLRenderer } from 'three';
import { RENDER } from '../config';
import { NOISE } from '../shaders/noise';
import { AO_BLUR, AO_FRAG, BLOOM_DOWN, BLOOM_UP, FOG_BLUR, FOG_FRAG, RAYS_FRAG } from '../shaders/post';
import { Pass } from './fullscreen';

export interface PipelineOptions {
  samples: number;
  ao?: { radius: number; power: number };
  fog?: { light: DirectionalLight; noise: Texture; color: [number, number, number]; density: number };
  rays?: { strength: number; color: [number, number, number] };
  bloom: { threshold: number; knee: number; strength: number; radius: number };
  /** GLSL body of `vec3 grade(vec3 hdr, vec2 uv)`: exposure, tone curve and look, returning display sRGB. */
  grade: string;
  aberration?: boolean;
}

const LEVELS = 6;
const u = <T>(value: T): IUniform<T> => ({ value });

/** HDR scene to display image, shared by the 2006, 2016 and 2026 views. All targets are sized up front. */
export class Pipeline {
  readonly scene: WebGLRenderTarget;
  readonly output: WebGLRenderTarget;
  readonly sun = new Vector3();
  impact = 0;
  private readonly lit: WebGLRenderTarget;
  private readonly half: WebGLRenderTarget[] = [];
  private readonly down: WebGLRenderTarget[] = [];
  private readonly up: WebGLRenderTarget[] = [];
  private readonly aoPass?: Pass;
  private readonly aoBlur?: Pass;
  private readonly fogPass?: Pass;
  private readonly fogBlur?: Pass;
  private readonly raysPass?: Pass;
  private readonly combine: Pass;
  private readonly downPass: Pass;
  private readonly upPass: Pass;
  private readonly final: Pass;
  private readonly invProj = u(new Matrix4());
  private readonly invViewProj = u(new Matrix4());
  private readonly texel = u(new Vector2());
  private readonly time = u(0);
  private readonly sunScreen = u(new Vector3());

  constructor(private readonly o: PipelineOptions) {
    const hdr = (extra = {}) => new WebGLRenderTarget(4, 4, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, ...extra });
    const depth = new DepthTexture(4, 4, UnsignedIntType);
    depth.minFilter = depth.magFilter = NearestFilter;
    this.scene = hdr({ samples: o.samples, depthBuffer: true, depthTexture: depth });
    this.lit = hdr();
    this.output = new WebGLRenderTarget(4, 4, { depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
    for (let i = 0; i < 5; i++) this.half.push(hdr());
    for (let i = 0; i < LEVELS; i++) {
      this.down.push(hdr());
      if (i < LEVELS - 1) this.up.push(hdr());
    }
    const [ao0, ao1, fog0, fog1, rays] = this.half;
    const tDepth = u(depth);
    if (o.ao) {
      this.aoPass = new Pass({ tDepth, invProj: this.invProj, texel: this.texel, radius: u(o.ao.radius), power: u(o.ao.power), focal: u(1) }, NOISE + AO_FRAG);
      this.aoBlur = new Pass({ tAO: u<Texture>(ao0.texture), axis: u(new Vector2()) }, AO_BLUR);
    }
    if (o.fog) {
      this.fogPass = new Pass({
        tDepth, tNoise: u(o.fog.noise), tShadow: u(null), shadowMatrix: u(o.fog.light.shadow.matrix), invViewProj: this.invViewProj,
        eye: u(new Vector3()), sun: u(new Vector3()), core: u(new Vector3()), coreGlow: u(0), tint: u(new Vector3(...o.fog.color)), density: u(o.fog.density), time: this.time,
      }, NOISE + FOG_FRAG, { STEPS: RENDER.fogSteps });
      this.fogBlur = new Pass({ tFog: u<Texture>(fog0.texture), tDepth, axis: u(new Vector2()) }, FOG_BLUR);
    }
    if (o.rays) this.raysPass = new Pass({ tScene: u(this.scene.texture), tDepth, sun: this.sunScreen, tint: u(new Vector3(...o.rays.color)) }, NOISE + RAYS_FRAG);
    this.combine = new Pass(
      { tScene: u(this.scene.texture), tDepth, tAO: u(ao1.texture), tFog: u(fog1.texture), tRays: u(rays.texture), texel: this.texel, rayStrength: u(o.rays?.strength ?? 0) },
      `uniform sampler2D tScene,tDepth,tAO,tFog,tRays; uniform vec2 texel; uniform float rayStrength;
      float lin(float d){ return 1./(1.0001-d); }
      void main(){ vec3 col=min(texture(tScene,vUv).rgb,vec3(60.));
      #ifdef AO
        float a=texture(tAO,vUv).r; float l=dot(col,vec3(.2126,.7152,.0722)); col*=mix(a,1.,smoothstep(.6,2.5,l));
      #endif
      #ifdef FOG
        // Pick the half-res neighbours that sit at this pixel's depth, so fog never bleeds over silhouettes.
        float d0=lin(texture(tDepth,vUv).r); vec4 f=vec4(0.); float ws=0.;
        vec2 hs=vec2(textureSize(tFog,0)),b=floor(vUv*hs-.5)+.5,t=vUv*hs-b; for(int i=0;i<4;i++){ vec2 c=vec2(i&1,i>>1),q=(b+c)/hs,m=mix(1.-t,t,c); float w=(m.x*m.y+.01)/(.004+abs(lin(texture(tDepth,q).r)-d0)/d0); f+=texelFetch(tFog,ivec2(clamp(b+c,vec2(0.),hs-1.)),0)*w; ws+=w; }
        f/=ws; col=col*f.a+f.rgb;
      #endif
      #ifdef RAYS
        col+=texture(tRays,vUv).rgb*rayStrength;
      #endif
      o=vec4(col,1.); }`,
      { ...(o.ao && { AO: 1 }), ...(o.fog && { FOG: 1 }), ...(o.rays && { RAYS: 1 }) },
    );
    this.downPass = new Pass({ tSrc: u<Texture>(this.lit.texture), texel: u(new Vector2()), threshold: u(-1), knee: u(o.bloom.knee) }, BLOOM_DOWN);
    this.upPass = new Pass({ tLow: u<Texture>(this.lit.texture), tHigh: u<Texture>(this.lit.texture), texel: u(new Vector2()), radius: u(o.bloom.radius) }, BLOOM_UP);
    this.final = new Pass(
      { tScene: u(this.lit.texture), tBloom: u(this.up[0].texture), bloom: u(o.bloom.strength), time: this.time, impact: u(0), sun: this.sunScreen },
      `uniform sampler2D tScene,tBloom; uniform float bloom,time,impact; uniform vec3 sun;
      ${NOISE}
      vec3 srgb(vec3 c){ c=clamp(c,0.,1.); return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c)); }
      ${o.grade}
      vec3 fetch(vec2 p){ return texture(tScene,p).rgb+texture(tBloom,p).rgb*bloom; }
      void main(){ vec3 c;
      #ifdef ABERRATION
        vec2 d=vUv-.5; float k=(.0012+impact*impact*.013)*dot(d,d)*4.; c=vec3(fetch(vUv-d*k).r,fetch(vUv).g,fetch(vUv+d*k).b);
      #else
        c=fetch(vUv);
      #endif
      o=vec4(grade(c,vUv)+(ign(gl_FragCoord.xy)-.5)/255.,1.); }`,
      o.aberration ? { ABERRATION: 1 } : {},
    );
  }

  setSize(w: number, h: number): void {
    this.scene.setSize(w, h);
    this.lit.setSize(w, h);
    this.output.setSize(w, h);
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    this.half.forEach((t) => t.setSize(hw, hh));
    for (let i = 0; i < LEVELS; i++) {
      const lw = Math.max(2, w >> (i + 1)), lh = Math.max(2, h >> (i + 1));
      this.down[i].setSize(lw, lh);
      if (i < LEVELS - 1) this.up[i].setSize(lw, lh);
    }
    this.texel.value.set(1 / w, 1 / h);
  }

  /** Fog lights itself from the scene's own shadow map. */
  setFog(core: Vector3, glow: number, sun: Vector3): void {
    const f = this.fogPass;
    if (!f || !this.o.fog) return;
    f.u.core.value.copy(core);
    f.u.coreGlow.value = glow;
    f.u.sun.value.copy(sun);
    f.u.tShadow.value = this.o.fog.light.shadow.map?.depthTexture ?? null;
  }

  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, time: number): void {
    renderer.setRenderTarget(this.scene);
    renderer.clear();
    renderer.render(scene, camera as Camera);
    this.post(renderer, camera, time);
  }

  private post(r: WebGLRenderer, camera: PerspectiveCamera, time: number): void {
    const [ao0, ao1, fog0, fog1, rays] = this.half;
    this.time.value = time;
    this.invProj.value.copy(camera.projectionMatrixInverse);
    this.invViewProj.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    const s = this.sunScreen.value.copy(this.sun).multiplyScalar(500).add(camera.position).project(camera);
    s.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5, camera.aspect);
    if (this.aoPass && this.aoBlur) {
      this.aoPass.u.focal.value = camera.projectionMatrix.elements[5];
      this.aoPass.render(r, ao0);
      this.blur(r, this.aoBlur, 'tAO', ao0, ao1);
    }
    if (this.fogPass && this.fogBlur) {
      this.fogPass.u.eye.value.copy(camera.position);
      this.fogPass.render(r, fog0);
      this.blur(r, this.fogBlur, 'tFog', fog0, fog1);
    }
    this.raysPass?.render(r, rays);
    this.combine.render(r, this.lit);
    let src = this.lit;
    for (let i = 0; i < LEVELS; i++) {
      this.downPass.u.tSrc.value = src.texture;
      this.downPass.u.texel.value.set(1 / src.width, 1 / src.height);
      this.downPass.u.threshold.value = i === 0 ? this.o.bloom.threshold : -1;
      this.downPass.render(r, this.down[i]);
      src = this.down[i];
    }
    for (let i = LEVELS - 2; i >= 0; i--) {
      this.upPass.u.tLow.value = src.texture;
      this.upPass.u.tHigh.value = this.down[i].texture;
      this.upPass.u.texel.value.set(1 / src.width, 1 / src.height);
      this.upPass.render(r, this.up[i]);
      src = this.up[i];
    }
    this.final.u.impact.value = this.impact;
    this.final.render(r, this.output);
  }

  private blur(r: WebGLRenderer, pass: Pass, name: string, a: WebGLRenderTarget, b: WebGLRenderTarget): void {
    // Two passes, ending in `b`; `a` is reused as the second source via the spare half target.
    pass.u[name].value = a.texture;
    pass.u.axis.value.set(1 / a.width, 0);
    pass.render(r, this.half[4]);
    pass.u[name].value = this.half[4].texture;
    pass.u.axis.value.set(0, 1 / a.height);
    pass.render(r, b);
  }
}
