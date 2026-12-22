import { BufferAttribute, BufferGeometry, GLSL3, Mesh, OrthographicCamera, RawShaderMaterial, type IUniform, type WebGLRenderer, type WebGLRenderTarget } from 'three';

const triangle = new BufferGeometry();
triangle.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

const VERT = /* glsl */ `in vec3 position; out vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`;

/** A single fullscreen draw. `frag` writes `vec4 o`. */
export class Pass<U extends Record<string, IUniform> = Record<string, IUniform>> {
  readonly material: RawShaderMaterial;
  private readonly mesh: Mesh;

  constructor(readonly u: U, frag: string, defines: Record<string, string | number> = {}) {
    this.material = new RawShaderMaterial({
      glslVersion: GLSL3, uniforms: u, defines, vertexShader: VERT,
      fragmentShader: `precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;\nin vec2 vUv; out vec4 o;\n${frag}`,
      depthTest: false, depthWrite: false,
    });
    this.mesh = new Mesh(triangle, this.material);
    this.mesh.frustumCulled = false;
  }

  render(renderer: WebGLRenderer, target: WebGLRenderTarget | null): void {
    renderer.setRenderTarget(target);
    renderer.render(this.mesh, camera);
  }
}
