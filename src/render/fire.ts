import { AdditiveBlending, BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector3, type Material, type MeshStandardMaterial } from 'three';
import { NOISE } from '../shaders/noise';

/** Where the braziers stand, as [x, z], and how high their coals sit. */
export const BRAZIERS: readonly (readonly [number, number])[] = [[-4.15, -7.5], [4.15, -7.5], [-8.6, -3.5], [8.6, -3.5]];
export const COALS_Y = 2.0;

/** Flames standing in the braziers: one upright card each, burning in the fragment shader. */
export class Fire {
  readonly mesh: Mesh;
  private readonly m: ShaderMaterial;

  constructor(gain: number, style: 'pixel' | 'soft') {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setAttribute('at', new InstancedBufferAttribute(new Float32Array(BRAZIERS.flatMap(([x, z]) => [x, COALS_Y, z])), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.instanceCount = BRAZIERS.length;
    this.m = new ShaderMaterial({
      uniforms: { time: { value: 0 } },
      defines: style === 'pixel' ? { PIXEL: 1 } : {},
      vertexShader: /* glsl */ `attribute vec3 at; varying vec2 q; varying float id; void main(){ q=position.xy; id=at.x;
        vec3 right=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0])); vec3 p=at+right*position.x*1.7+vec3(0.,position.y*3.6-1.15,0.); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: /* glsl */ `uniform float time; varying vec2 q; varying float id; ${NOISE}
        void main(){ float t=time; vec2 p=vec2(q.x*1.7,q.y*3.6-1.15);
        #ifdef PIXEL
          p=floor(p*9.)/9.; t=floor(t*12.)/12.;
        #endif
          float h=p.y/1.75, n=vnoise(vec2(p.x*2.6+id*3.,p.y*1.9-t*4.6))*.65+vnoise(vec2(p.x*5.5-id,p.y*3.7-t*7.5))*.35;
          float w=.46*(1.-h)*(1.+.25*sin(t*3.+id))+.05, x=p.x+(n-.5)*.75*h; float body=(1.-abs(x)/max(w,.02))-(1.-n)*h*1.15; body*=step(-.12,p.y);
        #ifdef PIXEL
          if(body<.05||h>1.) discard; vec3 c=body>.62?vec3(1.,.95,.55):body>.32?vec3(1.,.6,.12):vec3(.85,.2,.05); gl_FragColor=vec4(c*${gain.toFixed(2)},1.);
        #else
          float k=smoothstep(0.,.55,body)*smoothstep(1.05,.75,h); vec3 c=mix(vec3(1.,.13,.015),vec3(1.,.62,.2),smoothstep(.1,.9,body))*k*k;
          float r=length(p*vec2(1.,.8)-vec2(0.,.35)); c+=vec3(1.,.3,.07)*.045*exp(-r*r*1.9)*(.85+.15*sin(t*11.+id*5.));
          vec2 e=smoothstep(vec2(1.,0.),vec2(.8,.12),vec2(abs(q.x),q.y)); gl_FragColor=vec4(c*e.x*(q.y<.5?e.y:1.)*smoothstep(1.,.85,q.y)*${gain.toFixed(2)},1.);
        #endif
        }`,
      transparent: style === 'soft', depthWrite: style === 'pixel', ...(style === 'soft' && { blending: AdditiveBlending }),
    });
    this.mesh = new Mesh(g, this.m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = style === 'soft' ? 5 : 0;
  }

  update(time: number): void {
    this.m.uniforms.time.value = time;
    glow.time.value = time;
  }
}

const glow = { time: { value: 0 }, at: { value: BRAZIERS.map(([x, z]) => new Vector3(x, COALS_Y + 0.7, z)) } };

/** Adds firelight to a material analytically. Four real point lights would cost every surface in the scene. */
export function fireLit(m: Material, power: number, name: string): void {
  const before = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (s, r) => {
    before(s, r);
    s.uniforms.fireAt = glow.at;
    s.uniforms.fireTime = glow.time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFire;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFire=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform vec3 fireAt[${BRAZIERS.length}]; uniform float fireTime; varying vec3 vFire;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec3 fn=transformDirectionByInverseViewMatrix(normal,viewMatrix); float fe=0.;
        for(int i=0;i<${BRAZIERS.length};i++){ vec3 d=fireAt[i]-vFire; float q=dot(d,d); fe+=max(dot(fn,d*inversesqrt(q))*.85+.15,0.)/(.6+q*.55)*(.86+.09*sin(fireTime*9.+fireAt[i].x*4.)+.05*sin(fireTime*23.+fireAt[i].x)); }
        totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.36,.1)*fe*${power.toFixed(2)}; }`);
  };
  (m as MeshStandardMaterial).customProgramCacheKey = () => `fire-${name}`;
}
