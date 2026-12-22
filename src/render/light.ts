import { BackSide, DirectionalLight, Mesh, ShaderMaterial, SphereGeometry, Vector3, type IUniform } from 'three';
import { RENDER } from '../config';
import { NOISE } from '../shaders/noise';
import { SKY_DIR } from './frame';

export const SUN = new Vector3(...SKY_DIR).normalize();

/** The key light: it comes from the sky disc through the broken gate, so shadows run toward the camera. */
export function keyLight(color: number, intensity: number, radius: number, size: number = RENDER.shadowSize): DirectionalLight {
  const l = new DirectionalLight(color, intensity);
  l.position.copy(SUN).multiplyScalar(34).add(new Vector3(0, 1, 0));
  l.target.position.set(0, 1, 0);
  l.castShadow = true;
  l.shadow.mapSize.set(size, size);
  const c = l.shadow.camera;
  c.left = -17;
  c.right = 17;
  c.top = 13;
  c.bottom = -10;
  c.near = 4;
  c.far = 62;
  l.shadow.bias = -0.0006;
  l.shadow.normalBias = 0.025;
  l.shadow.radius = radius;
  return l;
}

/** Sky dome; `body` colours `c` from the view direction `n` and the angle `a` to the disc. */
export function skyDome(body: string, uniforms: Record<string, IUniform> = {}): Mesh<SphereGeometry, ShaderMaterial> {
  const m = new Mesh(new SphereGeometry(90, 48, 24), new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms: { sun: { value: SUN }, ...uniforms },
    vertexShader: `varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); p.z=p.w*.999999; gl_Position=p; }`,
    fragmentShader: `uniform vec3 sun; varying vec3 d; ${NOISE}
      float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.03+7.1; a*=.5; } return s; }
      void main(){ vec3 n=normalize(d); float a=acos(clamp(dot(n,sun),-1.,1.)); vec2 cl=n.xz/(abs(n.y)+.16); vec3 c=vec3(0.); ${body} gl_FragColor=vec4(c,1.); }`,
  }));
  m.frustumCulled = false;
  m.renderOrder = -10;
  return m;
}
