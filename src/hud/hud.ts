import type { WebGLRenderer, WebGLRenderTarget } from 'three';
import { TOUCH, YEARS, type Attack } from '../config';
import { Atlas, QuadBatch, type RGBA } from './batch';

export interface HudState {
  score: number;
  combo: number;
  /** 0..1 of the boss's health this year. */
  boss: number;
  hits: number;
  hitsMax: number;
  /** 0..1 urgency of the parry prompt, and which attack it belongs to. */
  prompt: number;
  attack: Attack;
  /** Which button the prompt is asking for. */
  call: 'PARRY' | 'ATTACK';
  message: string;
  hint: string;
  /** Seconds into the year flash, or -1. */
  year: number;
  yearFor: number;
  time: number;
  hurt: number;
}

const W: RGBA = [1, 1, 1, 1];
const a = (c: RGBA, k: number): RGBA => [c[0], c[1], c[2], c[3] * k];
const TELL: Record<Attack, RGBA> = { sweep: [1, 0.78, 0.2, 1], slam: [1, 0.3, 0.22, 1], lunge: [0.4, 0.88, 1, 1] };
/** Prompts stand to the right of the fighters on a wide screen, and below them on a tall one. */
const beside = (w: number, h: number): number => (w > h ? 0.7 : 0.5);
const tell = (s: HudState): RGBA => (s.call === 'ATTACK' ? [0.5, 1, 0.45, 1] : TELL[s.attack]);
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.:!/+';
const NAME = 'THE WARDEN';
/** Unit for the resolution-independent HUDs. A phone is held closer but is far smaller, so its text is drawn larger. */
const unit = (w: number, h: number): number => (Math.min(w, h) / 1440) * (TOUCH ? 1.7 : 1);

/** One era's HUD. It draws straight onto that era's image, so the shockwave cuts both along one edge. */
export abstract class Hud {
  protected readonly q: QuadBatch;
  constructor(protected readonly era: number, atlas: Atlas) {
    this.q = new QuadBatch(atlas);
  }
  render(r: WebGLRenderer, target: WebGLRenderTarget, s: HudState): void {
    this.q.begin(target.width, target.height);
    this.draw(s, target.width, target.height);
    if (s.year >= 0) {
      const t = s.year / s.yearFor;
      const pop = 1 + 0.35 * Math.max(0, 1 - t * 7) ** 2, fade = Math.min(1, t * 12) * Math.min(1, (1 - t) * 5);
      this.year(String(YEARS[this.era]), target.width, target.height, pop, fade, s.time);
    }
    this.q.flush(r, target);
  }
  protected abstract draw(s: HudState, w: number, h: number): void;
  protected abstract year(text: string, w: number, h: number, pop: number, fade: number, time: number): void;
}

class Hud1986 extends Hud {
  constructor() {
    const t = new Atlas(256, true);
    t.bitmapFont('b');
    super(0, t);
  }
  protected draw(s: HudState, w: number, h: number): void {
    const q = this.q, cy: RGBA = [0.3, 1, 1, 1], rd: RGBA = [1, 0.25, 0.35, 1], gr: RGBA = [0.35, 1, 0.5, 1], ye: RGBA = [1, 0.95, 0.3, 1];
    q.text('b', '1UP', 22, 14, 1, rd);
    q.text('b', String(s.score).padStart(6, '0'), 22, 24, 1, W);
    q.text('b', 'HI', 22, 38, 1, rd);
    q.text('b', String(Math.max(19860, s.score)).padStart(6, '0'), 22, 48, 1, W);
    q.text('b', 'WARDEN', w - 22, 14, 1, rd, rd, 1);
    for (let i = 0; i < 7; i++) q.box(w - 22 - (i + 1) * 8 + 1, 24, 6, 7, i < Math.ceil(s.boss * 7 - 0.01) ? rd : [0.25, 0.05, 0.08, 1]);
    q.text('b', 'SHIELD', 22, h - 30, 1, cy);
    for (let i = 0; i < s.hitsMax; i++) q.box(22 + i * 10, h - 20, 8, 7, i < s.hits ? cy : [0.05, 0.2, 0.22, 1]);
    if (s.combo > 1) q.text('b', `X${s.combo}`, w - 22, h - 22, 1, ye, ye, 1);
    if (s.prompt > 0.35 && Math.floor(s.time * 14) % 2 === 0) q.text('b', `${s.call}!`, w * beside(w, h), h - 44, 2, ye, ye, 0.5);
    if (s.message) q.text('b', s.message, w / 2, h * 0.43, 2, ye, ye, 0.5);
    if (s.hint && Math.floor(s.time * 2) % 2 === 0) q.text('b', s.hint, w / 2, w < 300 ? 66 : 14, 1, gr, gr, 0.5);
  }
  protected year(text: string, w: number, h: number, _pop: number, fade: number, time: number): void {
    if (fade < 0.3) return;
    const c: RGBA = Math.floor(time * 20) % 2 ? [1, 0.95, 0.3, 1] : [1, 1, 1, 1];
    const k = Math.min(8, Math.floor(w / 36));
    this.q.text('b', text, w / 2 + k / 2, Math.round(h * 0.36), k, c, c, 0.5);
  }
}

class Hud1996 extends Hud {
  constructor() {
    const t = new Atlas(256, true);
    t.bitmapFont('b');
    // A 28x28 pixel portrait of the horned helm, painted by rule rather than from an image.
    t.add('face', 28, 28, (g) => {
      const px = (x: number, y: number, w: number, h: number, c: string) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
      px(0, 0, 28, 28, '#1c1230');
      for (let i = 0; i < 28; i += 2) px(i, (i * 5) % 28, 1, 1, '#3b2860');
      px(8, 8, 12, 15, '#5a3440'); px(9, 7, 10, 2, '#7c4a52'); px(9, 9, 4, 12, '#8d5a5c'); px(15, 9, 4, 13, '#432633');
      px(13, 5, 2, 9, '#caa04a'); px(8, 13, 12, 3, '#120810'); px(9, 14, 3, 1, '#ff9a30'); px(16, 14, 3, 1, '#ff9a30'); px(10, 14, 1, 1, '#fff0a0'); px(17, 14, 1, 1, '#fff0a0');
      px(12, 17, 4, 7, '#6d414a'); px(13, 18, 1, 5, '#120810');
      px(5, 9, 3, 3, '#c8b48c'); px(3, 6, 3, 4, '#b39d76'); px(2, 2, 2, 5, '#e6d8b0'); px(3, 1, 2, 2, '#fff4d0');
      px(20, 9, 3, 3, '#8f7a58'); px(22, 6, 3, 4, '#7d6a4c'); px(23, 4, 2, 2, '#a08a62');
      px(5, 23, 18, 5, '#6d3a44'); px(5, 23, 18, 1, '#a86a60'); px(12, 25, 4, 3, '#ff7a20');
    });
    super(1, t);
  }
  private bevel(x: number, y: number, w: number, h: number, up: boolean): void {
    const q = this.q, hi: RGBA = [0.74, 0.7, 0.84, 1], lo: RGBA = [0.17, 0.14, 0.25, 1];
    q.box(x, y, w, h, up ? hi : lo);
    q.box(x + 1, y + 1, w - 1, h - 1, up ? lo : hi);
    q.box(x + 1, y + 1, w - 2, h - 2, up ? [0.45, 0.41, 0.56, 1] : [0.07, 0.05, 0.12, 1], up ? [0.31, 0.28, 0.42, 1] : [0.1, 0.08, 0.16, 1]);
  }
  private bar(x: number, y: number, w: number, k: number, c0: RGBA, c1: RGBA): void {
    this.bevel(x, y, w, 12, true);
    this.bevel(x + 2, y + 2, w - 4, 8, false);
    const f = Math.round((w - 6) * k);
    this.q.box(x + 3, y + 3, f, 6, c0, c1);
    this.q.box(x + 3, y + 3, f, 1, [1, 1, 1, 0.55]);
  }
  private label(s: string, x: number, y: number, scale: number, c0: RGBA, c1: RGBA, align = 0): void {
    this.q.text('b', s, x + scale, y + scale, scale, [0.04, 0.02, 0.08, 1], undefined, align);
    this.q.text('b', s, x, y, scale, c0, c1, align);
  }
  protected draw(s: HudState, w: number, h: number): void {
    const q = this.q, bw = Math.min(120, Math.round(w * 0.375)), kw = Math.min(96, Math.round(w * 0.3)), mid = Math.round(w / 2);
    this.bevel(w - 48, 10, 36, 36, true);
    q.sprite('face', w - 44 + (s.hurt > 0.5 ? 1 : 0), 14, 28, 28, W);
    this.bar(w - 50 - bw, 24, bw, s.boss, [1, 0.62, 0.2, 1], [0.8, 0.12, 0.1, 1]);
    this.label('WARDEN', w - 52, 13, 1, W, [1, 0.8, 0.5, 1], 1);
    this.bar(12, 24, kw, s.hits / s.hitsMax, [0.5, 1, 0.7, 1], [0.08, 0.5, 0.45, 1]);
    this.label('KNIGHT', 14, 13, 1, W, [0.6, 0.95, 1, 1]);
    if (s.combo > 1) this.label(`${s.combo} PARRY`, 14, 42, 1, [1, 0.95, 0.4, 1], [1, 0.5, 0.1, 1]);
    if (s.prompt > 0.35) {
      const half = s.call === 'ATTACK' ? 49 : 42;
      const x = Math.round(w * beside(w, h));
      this.bevel(x - half, h - 42, half * 2, 21, true);
      this.label(`${s.call}!`, x, h - 38, 2, W, tell(s), 0.5);
    }
    if (s.message) this.label(s.message, mid, Math.round(h * 0.42), 2, W, [1, 0.6, 0.2, 1], 0.5);
    if (s.hint) this.label(s.hint, mid, h - 14, 1, W, [0.7, 0.7, 0.9, 1], 0.5);
  }
  protected year(text: string, w: number, h: number, pop: number, fade: number): void {
    const k = Math.round(Math.min(8, Math.floor(w / 36)) * pop), x = w / 2 + k / 2, y = Math.round(h * 0.36);
    for (let i = 4; i > 0; i--) this.q.text('b', text, x + i, y + i, k, [0.1 + 0.05 * i, 0.03, 0.22, fade], undefined, 0.5);
    this.q.text('b', text, x, y, k, [1, 0.98, 0.7, fade], [1, 0.38, 0.12, fade], 0.5);
  }
}

class Hud2006 extends Hud {
  constructor() {
    const t = new Atlas(1024, false);
    const chrome = (g: CanvasRenderingContext2D, _w: number, h: number) => {
      const f = g.createLinearGradient(0, -h * 0.75, 0, h * 0.05);
      f.addColorStop(0, '#fffbe6'); f.addColorStop(0.46, '#d9b56a'); f.addColorStop(0.5, '#6d4a18'); f.addColorStop(0.75, '#c89a48'); f.addColorStop(1, '#fff0c0');
      g.fillStyle = f; g.strokeStyle = '#1a0f04'; g.lineWidth = h * 0.05; g.lineJoin = 'round';
    };
    t.font('y', '900 $ Impact, "Arial Black", "Liberation Sans Narrow", sans-serif', 200, '0126', chrome);
    // Small labels need a lighter ramp and a heavier outline than the year to survive the bright sky.
    const gilt = (g: CanvasRenderingContext2D, _w: number, h: number) => {
      const f = g.createLinearGradient(0, -h * 0.75, 0, h * 0.05);
      f.addColorStop(0, '#ffffff'); f.addColorStop(0.5, '#fff0c4'); f.addColorStop(0.54, '#e6bf6c'); f.addColorStop(1, '#fff3cf');
      g.fillStyle = f; g.strokeStyle = '#1a0f04'; g.lineWidth = h * 0.16; g.lineJoin = 'round';
    };
    t.font('t', 'bold $ "Trebuchet MS", "Liberation Sans", Arial, sans-serif', 40, LETTERS, gilt);
    t.add('frame', 480, 56, (g, w, h) => {
      const f = g.createLinearGradient(0, 0, 0, h);
      f.addColorStop(0, '#f4ead0'); f.addColorStop(0.45, '#8a7650'); f.addColorStop(0.52, '#4a3a20'); f.addColorStop(1, '#c0a870');
      g.fillStyle = f; g.beginPath(); g.roundRect(0, 0, w, h, 16); g.fill();
      g.fillStyle = '#120c06'; g.beginPath(); g.roundRect(7, 8, w - 14, h - 16, 10); g.fill();
    });
    t.add('fill', 480, 40, (g, w, h) => {
      const f = g.createLinearGradient(0, 0, 0, h);
      f.addColorStop(0, '#ffffff'); f.addColorStop(0.45, '#c8c8c8'); f.addColorStop(0.5, '#707070'); f.addColorStop(1, '#b0b0b0');
      g.fillStyle = f; g.fillRect(0, 0, w, h);
    });
    t.add('button', 220, 220, (g, w) => {
      const c = w / 2;
      const rim = g.createLinearGradient(0, 0, 0, w);
      rim.addColorStop(0, '#fffbe8'); rim.addColorStop(0.5, '#7a6236'); rim.addColorStop(1, '#e8cf90');
      g.fillStyle = rim; g.beginPath(); g.arc(c, c, c - 3, 0, 7); g.fill();
      const f = g.createRadialGradient(c, c * 1.5, 8, c, c, c);
      f.addColorStop(0, '#ffffff'); f.addColorStop(0.55, '#b4b4b4'); f.addColorStop(1, '#505050');
      g.fillStyle = f; g.beginPath(); g.arc(c, c, c - 17, 0, 7); g.fill();
      const s = g.createLinearGradient(0, 20, 0, c);
      s.addColorStop(0, 'rgba(255,255,255,.95)'); s.addColorStop(1, 'rgba(255,255,255,.12)');
      g.fillStyle = s; g.beginPath(); g.ellipse(c, c * 0.66, c * 0.66, c * 0.42, 0, 0, 7); g.fill();
    });
    super(2, t);
  }
  private bar(x: number, y: number, w: number, k: number, c: RGBA): void {
    this.q.sprite('frame', x, y, w, 38, W);
    this.q.box(x + 9, y + 8, (w - 18) * k, 22, a(c, 1));
    this.q.sprite('fill', x + 9, y + 8, (w - 18) * k, 22, [c[0], c[1], c[2], 0.85]);
  }
  protected draw(s: HudState, w: number, h: number): void {
    const q = this.q;
    const bw = Math.min(660, w - 48), hw = Math.min(330, w * 0.44);
    this.bar((w - bw) / 2, 30, bw, s.boss, [1, 0.25, 0.08, 1]);
    q.text('t', NAME, w / 2, 1, 0.6, W, W, 0.5, 3);
    this.bar(w < 900 ? 24 : 48, h - 84, hw, s.hits / s.hitsMax, [0.45, 0.85, 0.2, 1]);
    q.text('t', 'HEALTH', w < 900 ? 30 : 54, h - 118, 0.55, W);
    if (s.combo > 1) q.text('t', `${s.combo}X COMBO`, w - (w < 900 ? 26 : 50), h - 92, 0.9, W, W, 1);
    if (s.prompt > 0) {
      const p = s.prompt, k = 176 * (1.25 - 0.25 * p + 0.05 * Math.sin(s.time * 26)), c = tell(s), x = w * beside(w, h), y = h * 0.8;
      q.sprite('button', x - k / 2, y - k / 2, k, k, [c[0], c[1], c[2], Math.min(1, p * 2.5)]);
      q.text('t', `${s.call}!`, x, y - 34 * (k / 176), 1.35 * (k / 176), a(W, Math.min(1, p * 2.5)), undefined, 0.5);
    }
    if (s.message) q.text('t', s.message, w / 2, h * 0.4, 2, W, W, 0.5);
    if (s.hint) q.text('t', s.hint, w / 2, h - 44, 0.5, W, W, 0.5, 2);
  }
  protected year(text: string, w: number, h: number, pop: number, fade: number): void {
    const k = Math.min(1.35, w / 530) * pop;
    this.q.text('y', text, w / 2, h * 0.3 - 40 * (pop - 1), k, a(W, fade), undefined, 0.5);
  }
}

const THIN = '200 $ "Segoe UI Light", "Segoe UI", "Helvetica Neue", "Lato Light", "Lato", "Liberation Sans", sans-serif';

class Hud2016 extends Hud {
  constructor() {
    const t = new Atlas(2048, false);
    t.font('y', THIN, 420, '0126');
    t.font('t', THIN.replace('200', '300'), 60, LETTERS);
    super(3, t);
  }
  protected draw(s: HudState, w: number, h: number): void {
    const q = this.q, u = unit(w, h), line: RGBA = [1, 1, 1, 0.9], back: RGBA = [1, 1, 1, 0.18];
    const bw = Math.min(900 * u, w * 0.76), x = (w - bw) / 2, y = 84 * u;
    q.text('t', NAME, w / 2, y - 50 * u, 0.5 * u, line, line, 0.5, 14);
    q.box(x, y, bw, 5 * u, back);
    q.box(x, y, bw * s.boss, 5 * u, [1, 0.5, 0.26, 1]);
    const px = 80 * u, py = h - 96 * u, seg = 74 * u;
    for (let i = 0; i < s.hitsMax; i++) q.box(px + i * (seg + 6 * u), py, seg, 5 * u, i < s.hits ? [0.45, 0.95, 1, 1] : back);
    if (s.prompt > 0) {
      const c = tell(s), k = (170 - 90 * s.prompt) * u;
      const x = w * beside(w, h);
      q.box(x - k, h * 0.86, k * 2, 3 * u, a(c, s.prompt));
      q.text('t', s.call, x, h * 0.86 + 12 * u, 0.6 * u, a(W, s.prompt), undefined, 0.5, 16);
    }
    if (s.message) q.text('t', s.message, w / 2, h * 0.42, 1.8 * u, W, W, 0.5, 12);
    if (s.hint) q.text('t', s.hint, w / 2, h - 110 * u, 0.42 * u, line, line, 0.5, 8);
  }
  protected year(text: string, w: number, h: number, pop: number, fade: number): void {
    const u = Math.min(h / 1440, w / 1220), k = (1 + (pop - 1) * 0.3) * u;
    this.q.text('y', text, w / 2, h * 0.27, k, a(W, fade * 0.95), undefined, 0.5, 26);
  }
}

class Hud2026 extends Hud {
  constructor() {
    const t = new Atlas(2048, false);
    const glow = (g: CanvasRenderingContext2D) => { g.fillStyle = '#fff'; g.shadowColor = 'rgba(150,205,255,.9)'; g.shadowBlur = 34; g.strokeStyle = 'rgba(0,0,0,0)'; g.lineWidth = 0.01; };
    t.font('y', '600 $ "Segoe UI Semibold", "Segoe UI", "Helvetica Neue", "Lato", "Liberation Sans", sans-serif', 420, '0126', glow);
    t.font('t', '400 $ "Segoe UI", "Helvetica Neue", "Lato", "Liberation Sans", sans-serif', 60, LETTERS);
    super(4, t);
  }
  protected draw(s: HudState, w: number, h: number): void {
    // Health is in the world: the ring on the floor and the fractures in his chest.
    const u = unit(w, h);
    if (s.message) this.q.text('t', s.message, w / 2, h * 0.76, 1.1 * u, W, W, 0.5, 26);
    if (s.hint) this.q.text('t', s.hint, w / 2, h - 90 * u, 0.52 * u, [1, 1, 1, 0.9], undefined, 0.5, 10);
  }
  protected year(text: string, w: number, h: number, pop: number, fade: number): void {
    const u = Math.min(h / 1440, w / 1220), k = (1 + (pop - 1) * 0.5) * u;
    this.q.text('y', text, w / 2, h * 0.27, k, a(W, fade), [0.7, 0.88, 1, fade], 0.5, 4);
  }
}

export const makeHuds = (): Hud[] => [new Hud1986(), new Hud1996(), new Hud2006(), new Hud2016(), new Hud2026()];
