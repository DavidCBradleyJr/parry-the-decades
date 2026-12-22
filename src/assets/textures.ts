import { HalfFloatType, LinearFilter, LinearMipmapLinearFilter, NearestFilter, NoColorSpace, RepeatWrapping, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';
import { RENDER } from '../config';
import { Pass } from '../render/fullscreen';
import { NOISE, TILE_NOISE } from '../shaders/noise';

/** Each surface fills albedo (linear), height, roughness and metalness for a tileable uv. */
const SURFACES = {
  stone: `
    float n=tfbm(uv,6.,6), f=tn(uv+.31,64.); vec3 c=tvor(uv+.02*(n-.5),5.);
    float crack=smoothstep(.0,.045,c.y+.05*n-.02); float pit=smoothstep(.62,.8,tn(uv+.7,38.));
    h=n*.7+f*.06+crack*.35-pit*.16+c.z*.06; alb=mix(vec3(.13,.125,.12),vec3(.36,.34,.31),n)*(.75+.5*c.z)*mix(.4,1.,crack)*(1.-.35*pit);
    alb=mix(alb,vec3(.13,.16,.1),smoothstep(.55,.72,tfbm(uv+.5,4.,4))*.5); r=.93-.18*n; m=0.;`,
  metal: `
    float n=tfbm(uv,5.,5), s1=tn(uv*vec2(1.,14.)+.1,24.), s2=tn(uv*vec2(12.,1.)+.6,20.); vec3 c=tvor(uv,7.);
    float dent=smoothstep(.0,.5,c.x); float scr=smoothstep(.8,.9,s1)+smoothstep(.84,.93,s2); float wear=smoothstep(.52,.68,n);
    float seam=smoothstep(.0,.018,abs(fract(uv.y*2.)-.5)); float rivet=smoothstep(.028,.018,length(vec2(fract(uv.x*8.)-.5,(fract(uv.y*2.)-.42)*4.)/8.*1.4));
    h=.5+dent*.16+n*.16-scr*.09-(1.-seam)*.5+rivet*.5;
    alb=mix(vec3(.13,.135,.15),vec3(.5,.49,.48),wear*.7+scr*.4+rivet*.3)*mix(.35,1.,seam); r=mix(.52,.24,wear)+.12*n-scr*.06; m=1.;`,
  steel: `
    float n=tfbm(uv,4.,5), b=tn(uv*vec2(1.,28.),16.), s=tn(uv*vec2(2.,9.)+.3,30.); float nick=smoothstep(.74,.86,tn(uv+.2,26.));
    h=.5+b*.05-nick*.35+n*.12; alb=mix(vec3(.3,.31,.34),vec3(.68,.69,.72),b*.4+n*.6)*(1.-.5*nick); r=.2+.22*n+.1*s; m=1.;`,
  cloth: `
    vec2 w=uv*48.; float a=sin(w.x*6.2832)*.5+.5,b=sin(w.y*6.2832)*.5+.5; float ov=step(.5,fract((floor(w.x)+floor(w.y))*.5)); float n=tfbm(uv,5.,5);
    h=mix(a,b,ov)*.4+n*.6; alb=mix(vec3(.16,.02,.022),vec3(.42,.05,.04),n)*(.65+.35*mix(a,b,ov)); r=.95; m=0.;`,
  weave: `
    vec2 w=uv*40.; float a=sin(w.x*6.2832)*.5+.5,b=sin(w.y*6.2832)*.5+.5; float n=tfbm(uv,5.,5); h=(a*.5+b*.5)*.35+n*.65; alb=vec3(.3+.4*n)*(.75+.25*a*b); r=.92; m=0.;`,
  horn: `
    float n=tfbm(uv*vec2(3.,1.),6.,5), l=sin((uv.y*18.+n*2.)*6.2832)*.5+.5; h=l*.5+n*.5; alb=mix(vec3(.055,.045,.04),vec3(.34,.27,.2),n*.8+l*.15); r=.42+.25*n; m=0.;`,
} as const;
export type Surface = keyof typeof SURFACES;

export interface Maps { map: Texture; normal: Texture; orm: Texture }

/** Paints tiling material textures on the GPU at boot. Nothing is loaded from disk. */
export class Baker {
  constructor(private readonly renderer: WebGLRenderer) {}

  bake(kind: Surface, size: number, strength = 1, nearest = false): Maps {
    size = Math.min(size, RENDER.textureSize);
    const body = `
      uniform int mode; uniform float texel; uniform float strength;
      ${NOISE}${TILE_NOISE}
      void surf(vec2 uv,out vec3 alb,out float h,out float r,out float m){ ${SURFACES[kind]} }
      void main(){ vec3 a; float h,r,m; surf(vUv,a,h,r,m);
        if(mode==0) o=vec4(a,1.);
        else if(mode==1){ vec3 b; float x,y,q; surf(vUv+vec2(texel,0.),b,x,q,q); surf(vUv+vec2(0.,texel),b,y,q,q);
          vec3 n=normalize(vec3((h-x)*strength,(h-y)*strength,1.)); o=vec4(n*.5+.5,1.); }
        else o=vec4(clamp(.35+h*.75,0.,1.),r,m,1.); }`;
    const pass = new Pass({ mode: { value: 0 }, texel: { value: 1 / Math.min(size, 512) }, strength: { value: 2.6 * strength } }, body);
    const out = [0, 1, 2].map((mode) => {
      const rt = new WebGLRenderTarget(size, size, {
        type: HalfFloatType, depthBuffer: false, generateMipmaps: !nearest,
        minFilter: nearest ? NearestFilter : LinearMipmapLinearFilter, magFilter: nearest ? NearestFilter : LinearFilter,
        wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: nearest ? 1 : 8, colorSpace: NoColorSpace,
      });
      pass.u.mode.value = mode;
      pass.render(this.renderer, rt);
      return rt.texture;
    });
    pass.material.dispose();
    return { map: out[0], normal: out[1], orm: out[2] };
  }

  /** Four octaves of tiling noise in RGBA; feeds the fog, puddles and shockwave edge. */
  noise(size: number): Texture {
    const pass = new Pass({}, `${NOISE}${TILE_NOISE} void main(){ o=vec4(tfbm(vUv,8.,5),tfbm(vUv+.37,4.,6),tn(vUv,64.),tvor(vUv,12.).x); }`);
    const rt = new WebGLRenderTarget(size, size, { type: HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping });
    pass.render(this.renderer, rt);
    pass.material.dispose();
    return rt.texture;
  }
}

