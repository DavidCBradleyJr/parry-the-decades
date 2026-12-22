import { Vector2, type Texture, type WebGLRenderer } from 'three';
import { MORPH } from '../config';
import { Pass } from '../render/fullscreen';
import { NOISE } from '../shaders/noise';

/** Wave position over time: bursts off the blades, then keeps pushing so the edge stays readable. */
export const waveCurve = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return 0.62 * (1 - (1 - x) ** 2) + 0.38 * x ** 1.35;
};

/** State of the one shockwave on screen. It advances even while gameplay is frozen. */
export class Wave {
  from = 0;
  to = 0;
  t = 1;
  /** A same-era pulse: distortion only, no world change. */
  pulse = false;
  get active(): boolean {
    return this.t < 1;
  }
  start(from: number, to: number): void {
    this.from = from;
    this.to = to;
    this.pulse = from === to;
    this.t = 0;
  }
  step(dt: number): boolean {
    if (!this.active) return false;
    this.t = Math.min(1, this.t + dt / MORPH.duration);
    return !this.active;
  }
}

const EDGE = 0.05;

/** Composites two finished era images (HUD included) through one expanding, noisy circle. */
export class Compositor {
  private readonly size = new Vector2(16, 9);
  private readonly plain: Pass;
  private readonly wipe: Pass;
  private readonly pulse: Pass;

  constructor(noise: Texture) {
    const u = <T>(value: T) => ({ value });
    this.plain = new Pass({ a: u<Texture | null>(null), hurt: u(0) }, `uniform sampler2D a; uniform float hurt; void main(){ vec2 q=vUv-.5; o=vec4(texture(a,vUv).rgb+vec3(.55,.0,.0)*hurt*smoothstep(.12,.55,dot(q,q)*1.4),1.); }`);
    const shared = `
      uniform sampler2D a,b,tNoise; uniform vec2 center; uniform float radius,aspect,time,energy,hurt; ${NOISE}
      // Signed distance to the ragged front: negative is inside the new world.
      float front(vec2 p,float ang){ float n=textureLod(tNoise,vec2(ang*.6366,time*.16),1.).r-.47,m=textureLod(tNoise,vec2(ang*1.27324+.3,radius*.12-time*.25),0.).g-.47; return length(p)-radius-(n*.15+m*.07)*smoothstep(0.,.35,radius); }`;
    this.wipe = new Pass(
      { a: u<Texture | null>(null), b: u<Texture | null>(null), tNoise: u(noise), center: u(new Vector2()), radius: u(0), aspect: u(1), time: u(0), energy: u(1), hurt: u(0) },
      `${shared}
      void main(){
        vec2 p=(vUv-center)*vec2(aspect,1.); float ang=atan(p.y,p.x),d=front(p,ang); vec2 n=normalize(p+1e-5),push=n/vec2(aspect,1.);
        float band=exp(-d*d*260.)*energy,wide=exp(-abs(d)*11.)*energy,lead=exp(-pow(max(d,0.)-.075,2.)*900.)*step(0.,d)*energy;
        // Lens the image outward across the front, with a thin pressure ring running ahead of it.
        float bend=band*.052*sign(-d+.012)+wide*.014-lead*.02; float split=(band*.012+wide*.004+lead*.003);
        vec2 uv=vUv-push*bend; vec3 A,B;
        A=vec3(texture(a,uv-push*split).r,texture(a,uv).g,texture(a,uv+push*split).b);
        B=vec3(texture(b,uv-push*split).r,texture(b,uv).g,texture(b,uv+push*split).b);
        float px=1.5*fwidth(length(p)); float inside=smoothstep(px,-px,d);
        // The old world burns out just before it is replaced.
        float burn=smoothstep(.13,0.,d)*energy; float g=hash12(floor(gl_FragCoord.xy/3.)+floor(time*60.)); A+=A*burn*.9+vec3(.5,.62,1.)*burn*burn*step(.62-.35*burn,g)*.55;
        B*=1.+.3*exp(d*18.)*energy*(1.-step(0.,d));
        vec3 c=mix(A,B,inside);
        float rim=exp(-abs(d)*230.)*1.6+exp(-abs(d)*75.)*.5; vec3 hot=mix(vec3(1.,.5,.18),vec3(.55,.78,1.),smoothstep(-.03,.035,d));
        c+=(vec3(1.,.985,.95)*min(rim,1.7)+hot*exp(-abs(d)*19.)*.38)*energy;
        float fil=smoothstep(.72,1.,textureLod(tNoise,vec2(ang*2.5465,d*2.6-time*.9),0.).b)*exp(-abs(d)*24.); c+=fil*energy*vec3(1.,.9,.75)*.9;
        c+=vec3(1.,.97,.9)*exp(-dot(p,p)*110.)*smoothstep(.24,0.,radius)*.9*energy;
        vec2 q=vUv-.5; c+=vec3(.55,0.,0.)*hurt*smoothstep(.12,.55,dot(q,q)*1.4); o=vec4(c,1.); }`,
    );
    this.pulse = new Pass(
      { a: u<Texture | null>(null), tNoise: u(noise), center: u(new Vector2()), radius: u(0), aspect: u(1), time: u(0), energy: u(1), hurt: u(0) },
      `${shared}
      void main(){ vec2 p=(vUv-center)*vec2(aspect,1.); float d=front(p,atan(p.y,p.x)); vec2 push=normalize(p+1e-5)/vec2(aspect,1.);
        float band=exp(-d*d*200.)*energy; vec2 uv=vUv-push*band*.04; float s=band*.011;
        vec3 c=vec3(texture(a,uv-push*s).r,texture(a,uv).g,texture(a,uv+push*s).b); c+=(vec3(1.)*exp(-abs(d)*150.)*.7+vec3(.6,.8,1.)*exp(-abs(d)*22.)*.22)*energy;
        c+=vec3(1.,.97,.9)*exp(-dot(p,p)*420.)*smoothstep(.16,0.,radius)*.45*energy; vec2 q=vUv-.5; c+=vec3(.55,0.,0.)*hurt*smoothstep(.12,.55,dot(q,q)*1.4); o=vec4(c,1.); }`,
    );
  }

  setSize(w: number, h: number): void {
    this.size.set(w, h);
  }

  /** Radius (in units of screen height) that clears the farthest corner for progress k in 0..1. */
  private reach(center: Vector2, k: number): number {
    const asp = this.size.x / this.size.y;
    const x = Math.max(center.x, 1 - center.x) * asp, y = Math.max(center.y, 1 - center.y);
    return k * (Math.hypot(x, y) + 0.16 + EDGE) - EDGE * (1 - k);
  }

  still(r: WebGLRenderer, a: Texture, hurt: number): void {
    this.plain.u.a.value = a;
    this.plain.u.hurt.value = hurt;
    this.plain.render(r, null);
  }

  wave(r: WebGLRenderer, a: Texture, b: Texture | null, center: Vector2, k: number, energy: number, time: number, hurt: number): void {
    const p = b ? this.wipe : this.pulse;
    p.u.a.value = a;
    if (b) p.u.b.value = b;
    p.u.center.value.copy(center);
    p.u.radius.value = this.reach(center, k);
    p.u.aspect.value = this.size.x / this.size.y;
    p.u.time.value = time;
    p.u.energy.value = energy;
    p.u.hurt.value = hurt;
    p.render(r, null);
  }
}
