import { CanvasTexture, CustomBlending, DynamicDrawUsage, GLSL3, InstancedBufferGeometry, InstancedBufferAttribute, BufferAttribute, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, RawShaderMaterial, Vector2, type WebGLRenderer, type WebGLRenderTarget } from 'three';

/** Classic 5x7 column glyphs, bit 0 at the top. */
const GLYPHS: Record<string, string> = {
  '0': '3E5149453E', '1': '00427F4000', '2': '4261514946', '3': '2141454B31', '4': '1814127F10', '5': '2745454539', '6': '3C4A494930', '7': '0171090503', '8': '3649494936', '9': '064949291E',
  A: '7E1111117E', B: '7F49494936', C: '3E41414122', D: '7F4141221C', E: '7F49494941', F: '7F09090901', G: '3E4149497A', H: '7F0808087F', I: '00417F4100', J: '2040413F01', K: '7F08142241', L: '7F40404040', M: '7F020C027F',
  N: '7F0408107F', O: '3E4141413E', P: '7F09090906', Q: '3E4151215E', R: '7F09192946', S: '4649494931', T: '01017F0101', U: '3F4040403F', V: '1F2040201F', W: '3F4038403F', X: '6314081463', Y: '0708700807', Z: '6151494543',
  '-': '0808080808', '.': '0060600000', ':': '0036360000', '!': '00005F0000', '/': '2010080402', '+': '08083E0808', '<': '0814224100', '>': '0041221408',
};

interface Region { u: number; v: number; w: number; h: number; pw: number; ph: number; adv: number }
type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

/** Glyphs and bar art painted once at boot onto a canvas; nothing is re-uploaded during play. */
export class Atlas {
  readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly regions = new Map<string, Region>();
  private x = 4;
  private y = 4;
  private row = 0;

  constructor(readonly size: number, private readonly pixel: boolean) {
    this.canvas.width = this.canvas.height = size;
    this.g = this.canvas.getContext('2d')!;
    this.add('white', 8, 8, (g) => { g.fillStyle = '#fff'; g.fillRect(-4, -4, 16, 16); });
  }

  add(name: string, w: number, h: number, draw: Draw, adv = w): void {
    if (this.x + w + 4 > this.size) {
      this.x = 4;
      this.y += this.row + 6;
      this.row = 0;
    }
    this.g.save();
    this.g.translate(this.x, this.y);
    draw(this.g, w, h);
    this.g.restore();
    const s = this.size;
    this.regions.set(name, { u: this.x / s, v: this.y / s, w: w / s, h: h / s, pw: w, ph: h, adv });
    this.x += w + 6;
    this.row = Math.max(this.row, h);
  }

  bitmapFont(id: string): void {
    for (const [ch, hex] of Object.entries(GLYPHS))
      this.add(id + ch, 5, 7, (g) => {
        g.fillStyle = '#fff';
        for (let c = 0; c < 5; c++) {
          const bits = parseInt(hex.slice(c * 2, c * 2 + 2), 16);
          for (let r = 0; r < 7; r++) if (bits & (1 << r)) g.fillRect(c, r, 1, 1);
        }
      }, 6);
  }

  font(id: string, css: string, px: number, chars: string, style?: Draw): void {
    this.g.font = css.replace('$', `${px}px`);
    const font = this.g.font;
    for (const ch of chars) {
      this.g.font = font;
      const adv = this.g.measureText(ch).width, pad = Math.ceil(px * 0.12);
      this.add(id + ch, Math.ceil(adv) + pad * 2, Math.ceil(px * 1.24), (g, w, h) => {
        g.font = font;
        g.textBaseline = 'alphabetic';
        g.fillStyle = '#fff';
        if (style) {
          g.translate(pad, px);
          style(g, w, h);
          g.fillText(ch, 0, 0);
          g.globalCompositeOperation = 'destination-over';
          g.shadowColor = 'transparent';
          g.strokeText(ch, 0, 0);
        } else g.fillText(ch, pad, px);
      }, adv);
    }
  }

  get(name: string): Region | undefined {
    return this.regions.get(name);
  }

  texture(): CanvasTexture {
    const t = new CanvasTexture(this.canvas);
    t.flipY = false;
    t.premultiplyAlpha = true;
    t.magFilter = this.pixel ? NearestFilter : LinearFilter;
    t.minFilter = this.pixel ? NearestFilter : LinearMipmapLinearFilter;
    t.generateMipmaps = !this.pixel;
    return t;
  }
}

export type RGBA = readonly [number, number, number, number];
const MAX = 420;

/** Fixed-size instanced quad list in pixel coordinates, origin at the top left. */
export class QuadBatch {
  private readonly rect = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private readonly uv = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private readonly top = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private readonly bottom = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private readonly geo = new InstancedBufferGeometry();
  private readonly mesh: Mesh;
  private readonly size = { value: new Vector2(320, 240) };
  private readonly camera = new OrthographicCamera();
  private n = 0;

  constructor(readonly atlas: Atlas) {
    this.geo.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
    this.geo.setIndex([0, 2, 1, 0, 3, 2]);
    this.geo.setAttribute('rect', this.rect);
    this.geo.setAttribute('uvr', this.uv);
    this.geo.setAttribute('c0', this.top);
    this.geo.setAttribute('c1', this.bottom);
    this.mesh = new Mesh(this.geo, new RawShaderMaterial({
      glslVersion: GLSL3, uniforms: { map: { value: atlas.texture() }, size: this.size },
      vertexShader: `in vec3 position; in vec4 rect,uvr,c0,c1; uniform vec2 size; out vec2 vU; out vec4 vC; void main(){ vU=uvr.xy+uvr.zw*position.xy; vC=mix(c0,c1,position.y); vec2 p=(rect.xy+rect.zw*position.xy)/size; gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.); }`,
      fragmentShader: `precision highp float; uniform sampler2D map; in vec2 vU; in vec4 vC; out vec4 o; void main(){ vec4 t=texture(map,vU); o=vec4(t.rgb*vC.rgb*vC.a,t.a*vC.a); }`,
      transparent: true, depthTest: false, depthWrite: false, side: 2, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    }));
    this.mesh.frustumCulled = false;
  }

  begin(w: number, h: number): void {
    this.n = 0;
    this.size.value.set(w, h);
  }

  sprite(name: string, x: number, y: number, w: number, h: number, c0: RGBA, c1: RGBA = c0): void {
    const r = this.atlas.get(name);
    if (!r || this.n >= MAX) return;
    const i = this.n++;
    this.rect.setXYZW(i, x, y, w, h);
    this.uv.setXYZW(i, r.u, r.v, r.w, r.h);
    this.top.setXYZW(i, ...(c0 as [number, number, number, number]));
    this.bottom.setXYZW(i, ...(c1 as [number, number, number, number]));
  }

  box(x: number, y: number, w: number, h: number, c0: RGBA, c1: RGBA = c0): void {
    if (w > 0 && h > 0) this.sprite('white', x, y, w, h, c0, c1);
  }

  /** `scale` multiplies atlas pixels; `space` adds tracking in the same units. */
  width(font: string, s: string, scale: number, space = 0): number {
    let w = 0;
    for (const ch of s) w += ((this.atlas.get(font + ch)?.adv ?? this.atlas.get(`${font}0`)?.adv ?? 6) * (ch === ' ' ? 0.6 : 1) + space) * scale;
    return w - space * scale;
  }

  text(font: string, s: string, x: number, y: number, scale: number, c0: RGBA, c1: RGBA = c0, align = 0, space = 0): void {
    let at = x - this.width(font, s, scale, space) * align;
    for (const ch of s) {
      const r = this.atlas.get(font + ch);
      const adv = r ? r.adv : (this.atlas.get(`${font}0`)?.adv ?? 6) * 0.6;
      if (r) this.sprite(font + ch, at - ((r.pw - r.adv) / 2) * scale * (r.adv > r.pw ? 0 : 1), y, r.pw * scale, r.ph * scale, c0, c1);
      at += (adv + space) * scale;
    }
  }

  flush(renderer: WebGLRenderer, target: WebGLRenderTarget): void {
    if (!this.n) return;
    this.geo.instanceCount = this.n;
    this.rect.needsUpdate = this.uv.needsUpdate = this.top.needsUpdate = this.bottom.needsUpdate = true;
    renderer.setRenderTarget(target);
    renderer.render(this.mesh, this.camera);
  }
}
