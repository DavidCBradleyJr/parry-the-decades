import type { WebGLRenderer } from 'three';

export interface MorphReport { label: string; frames: number; avg: number; p95: number; max: number; over: number; cpuMax: number; gpuAvg: number | null; gpuMax: number | null; programsAdded: number }

const MAX = 600;

/** Measures real frame intervals, main-thread cost and (where the browser allows) GPU time during each morph. */
export class Perf {
  readonly reports: MorphReport[] = [];
  readonly gpu: string;
  private readonly gl: WebGL2RenderingContext;
  private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private readonly delta = new Float32Array(MAX);
  private readonly cpu = new Float32Array(MAX);
  private readonly gpuMs = new Float32Array(MAX);
  private n = 0;
  private g = 0;
  private label = '';
  private programs = 0;
  private last = 0;
  private readonly queries: WebGLQuery[] = [];
  private readonly pending: { q: WebGLQuery; run: number }[] = [];
  private run = 0;
  private timing = false;
  onReport: (() => void) | null = null;

  constructor(private readonly renderer: WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    const info = this.gl.getExtension('WEBGL_debug_renderer_info');
    this.gpu = String(info ? this.gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : this.gl.getParameter(this.gl.RENDERER));
    this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (this.ext) for (let i = 0; i < 24; i++) this.queries.push(this.gl.createQuery()!);
  }

  begin(label: string): void {
    this.label = label;
    this.n = this.g = 0;
    this.run++;
    this.programs = this.renderer.info.programs?.length ?? 0;
  }

  frameStart(now: number): void {
    const d = now - this.last;
    this.last = now;
    if (this.label && this.n < MAX) this.delta[this.n] = d;
    this.timing = false;
    if (this.label && this.ext && this.queries.length) {
      const q = this.queries.pop()!;
      this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
      this.pending.push({ q, run: this.run });
      this.timing = true;
    }
  }

  frameEnd(cpu: number): void {
    if (this.timing && this.ext) this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    if (this.label && this.n < MAX) this.cpu[this.n++] = cpu;
    this.poll();
  }

  private poll(): void {
    if (!this.ext) return;
    while (this.pending.length && this.gl.getQueryParameter(this.pending[0].q, this.gl.QUERY_RESULT_AVAILABLE)) {
      const { q, run } = this.pending.shift()!;
      const bad = this.gl.getParameter(this.ext.GPU_DISJOINT_EXT) as boolean;
      if (!bad && run === this.run && this.g < MAX) this.gpuMs[this.g++] = (this.gl.getQueryParameter(q, this.gl.QUERY_RESULT) as number) / 1e6;
      this.queries.push(q);
    }
  }

  end(): void {
    if (!this.label) return;
    // The first interval belongs to the frame before the morph.
    const d = Array.from(this.delta.subarray(1, this.n)).sort((a, b) => a - b), g = Array.from(this.gpuMs.subarray(0, this.g));
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
    if (d.length) {
      const r: MorphReport = {
        label: this.label, frames: d.length, avg: mean(d), p95: d[Math.floor(d.length * 0.95)], max: d[d.length - 1], over: d.filter((x) => x > 17.2).length,
        cpuMax: Math.max(...this.cpu.subarray(0, this.n)), gpuAvg: g.length ? mean(g) : null, gpuMax: g.length ? Math.max(...g) : null,
        programsAdded: (this.renderer.info.programs?.length ?? 0) - this.programs,
      };
      this.reports.push(r);
      const f = (x: number | null) => (x === null ? 'n/a' : `${x.toFixed(2)}ms`);
      console.info(`[morph ${r.label}] ${r.frames} frames, interval avg ${f(r.avg)} p95 ${f(r.p95)} max ${f(r.max)}, cpu max ${f(r.cpuMax)}, gpu avg ${f(r.gpuAvg)} max ${f(r.gpuMax)}, new programs ${r.programsAdded}`);
    }
    this.label = '';
    this.onReport?.();
  }
}
