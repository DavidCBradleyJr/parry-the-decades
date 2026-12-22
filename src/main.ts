import { LinearSRGBColorSpace, Vector2, WebGLRenderer } from 'three';
import { models } from 'virtual:models';
import { Baker } from './assets/textures';
import { AudioEngine } from './audio/engine';
import { Figure } from './boss/figure';
import { BossModel } from './boss/model';
import { ERA_COUNT, LAST_ERA, RENDER, TOUCH, YEARS } from './config';
import { Era1986 } from './eras/era1986';
import { Era1996 } from './eras/era1996';
import { Era2006 } from './eras/era2006';
import { Era2016 } from './eras/era2016';
import { Era2026 } from './eras/era2026';
import type { Cast, EraContext, EraView } from './eras/view';
import { Game } from './game';
import { makeHuds } from './hud/hud';
import { Perf } from './render/perf';
import type { Frame } from './render/frame';
import { TouchUi } from './touch';
import { Compositor } from './transition/shockwave';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');
const params = new URLSearchParams(location.search);

async function boot(): Promise<void> {
  const progress = async (k: number, text: string) => {
    $('boot-bar').style.width = `${Math.round(k * 100)}%`;
    $('boot-text').textContent = text;
    await new Promise((r) => setTimeout(r, 0));
  };
  await progress(0.02, 'PARRY THE DECADES');

  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  // Every pass writes display-ready values itself, so the canvas behaves like any other target.
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.setPixelRatio(1);

  const audio = new AudioEngine();
  const audioReady = audio.prepare().catch((e: unknown) => console.warn('Audio is unavailable:', e));
  // A file rigged to the game's joints is driven by the master pose; any other boss.glb plays its own clips.
  const cast = Object.fromEntries(await Promise.all(Object.entries(models).map(async ([k, read]) => [k, read ? await Figure.load(k, read) : null]))) as Cast;
  const model = models.boss && !cast.boss ? await BossModel.load(await models.boss()) : null;

  const baker = new Baker(renderer);
  const ctx: EraContext = { renderer, baker, noise: baker.noise(512), cast, model };
  const eras: EraView[] = [];
  for (const [i, Era] of [Era1986, Era1996, Era2006, Era2016, Era2026].entries()) {
    await progress(0.05 + i * 0.11, `BUILDING ${YEARS[i]}`);
    eras.push(new Era(ctx));
  }
  const huds = makeHuds();
  const compositor = new Compositor(ctx.noise);
  const game = new Game(audio, model);
  const perf = new Perf(renderer);

  let aspect = 16 / 9, maxPixels = Number(params.get('pixels')) || RENDER.maxPixels;
  const resize = () => {
    const dpr = window.devicePixelRatio || 1;
    let w = Math.max(320, Math.round(canvas.clientWidth * dpr)), h = Math.max(180, Math.round(canvas.clientHeight * dpr));
    const fit = Math.min(1, Math.sqrt(maxPixels / (w * h)));
    w = Math.round(w * fit);
    h = Math.round(h * fit);
    renderer.setSize(w, h, false);
    aspect = w / h;
    compositor.setSize(w, h);
    for (const e of eras) e.setSize(w, h);
  };
  resize();

  const drawEra = (i: number, f: Frame, incoming: boolean) => {
    const e = eras[i];
    e.update(f);
    e.render(f);
    if (game.hud) huds[i].render(renderer, e.hudTarget, game.hudFor(incoming));
    e.finish(f);
  };
  const mix = { from: 0, to: 0, k: 1, wave: false, energy: 0 };
  const center = new Vector2();
  const draw = (alpha: number) => {
    const f = game.snapshot(alpha, aspect);
    game.mix(mix);
    drawEra(mix.from, f, mix.from === mix.to);
    if (mix.wave) {
      const two = mix.from !== mix.to;
      if (two) drawEra(mix.to, f, true);
      compositor.wave(renderer, eras[mix.from].output.texture, two ? eras[mix.to].output.texture : null, game.project(center), mix.k, mix.energy, f.fx, f.hurt);
    } else compositor.still(renderer, eras[mix.to].output.texture, f.hurt);
  };

  // Warm everything a fight can touch: programs, textures, shadow maps, effects and each wipe.
  const warm = game.snapshot(1, aspect);
  for (const [i, e] of eras.entries()) {
    await progress(0.6 + i * 0.05, `COMPILING ${YEARS[i]}`);
    e.update({ ...warm, slashAge: 0.15, glint: 1, sparkAge: 0.1, impact: 1, flash: 1 });
    renderer.setRenderTarget(e.compileTarget);
    await renderer.compileAsync(e.scene, warm.camera);
  }
  const busy = { ...game.hudFor(true), prompt: 1, message: 'VICTORY', hint: 'WARM', combo: 9, year: 0.2 };
  const drawWarm = (i: number) => {
    const f = { ...warm, slashAge: 0.15, glint: 1, sparkAge: 0.1, impact: 1, flash: 1 };
    eras[i].update(f);
    eras[i].render(f);
    huds[i].render(renderer, eras[i].hudTarget, busy);
    eras[i].finish(f);
    compositor.still(renderer, eras[i].output.texture, 0);
  };
  const gl = renderer.getContext();
  const settle = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  for (let i = 0; i < ERA_COUNT; i++) {
    await progress(0.85 + i * 0.025, `WARMING ${YEARS[i]}`);
    drawWarm(i);
    if (i > 0) {
      drawWarm(i - 1);
      compositor.wave(renderer, eras[i - 1].output.texture, eras[i].output.texture, center.set(0.5, 0.4), 0.5, 1, 1, 0);
    }
    settle();
  }
  compositor.wave(renderer, eras[LAST_ERA].output.texture, null, center, 0.5, 1, 1, 0);
  settle();
  await progress(0.98, 'TUNING');
  if (TOUCH && !params.has('pixels')) {
    // Phones vary too much for one setting: time the heaviest morph here and pick a resolution before play, never during it.
    const morph = () => {
      drawWarm(LAST_ERA - 1);
      drawWarm(LAST_ERA);
      compositor.wave(renderer, eras[LAST_ERA - 1].output.texture, eras[LAST_ERA].output.texture, center.set(0.5, 0.4), 0.5, 1, 1, 0);
      settle();
    };
    for (let pass = 0; pass < 3; pass++) {
      morph();
      const t0 = performance.now();
      for (let i = 0; i < 4; i++) morph();
      const ms = (performance.now() - t0) / 4;
      if (ms <= 13 || maxPixels <= RENDER.minPixels) break;
      maxPixels = Math.max(RENDER.minPixels, maxPixels * Math.max(0.3, (12 / ms) * 0.95));
      resize();
      await progress(0.98, 'TUNING');
    }
  }
  await audioReady;

  // Automated captures drive the same clock by hand.
  const manual = params.has('manual');
  const touch = new TouchUi(game, audio);
  if (TOUCH) touch.reveal();
  bindInput(game, audio, touch);
  // Watching the canvas itself catches phone rotations, where the window reports its old size for a moment.
  let laid = `${canvas.clientWidth}x${canvas.clientHeight}`;
  new ResizeObserver(() => {
    const now = `${canvas.clientWidth}x${canvas.clientHeight}`;
    if (now === laid) return;
    laid = now;
    resize();
    if (manual) draw(1);
  }).observe(canvas);
  // Phones may drop the graphics context of a backgrounded page; the baked textures go with it.
  canvas.addEventListener('webglcontextlost', () => {
    $('boot-text').textContent = TOUCH ? 'TAP TO RELOAD' : 'CLICK TO RELOAD';
    $('boot').classList.remove('done');
    $('boot').addEventListener('click', () => location.reload());
  });

  game.onMorph = (from, to) => perf.begin(`${YEARS[from]} to ${YEARS[to]}`);
  game.onMorphEnd = () => perf.end();

  const programs = renderer.info.programs?.length ?? 0;
  Object.assign(window, { parry: { game, perf, audio, renderer, eras, programs, draw, step: (seconds: number) => { for (let i = 0; i < Math.round(seconds * 120); i++) game.step(); } } });
  game.restart();

  let last = performance.now();
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    perf.frameStart(now);
    const t0 = performance.now();
    draw(game.advance(Math.max(0, now - last) / 1000));
    last = now;
    perf.frameEnd(performance.now() - t0);
    syncScrub(game);
    touch.sync();
  };
  if (manual) draw(1);
  else requestAnimationFrame((t) => { last = t; loop(t); });
  await progress(1, 'READY');
  $('boot').classList.add('done');
  canvas.focus();
  if (params.has('bench') || location.hash === '#bench') bench(game, perf);
}

/** Open /?bench (or #bench on a host that drops query strings) to run the demo and print frame times for the four morphs on this machine. */
function bench(game: Game, perf: Perf): void {
  const box = document.createElement('pre');
  box.style.cssText = 'position:fixed;left:16px;top:16px;margin:0;padding:12px 16px;background:#000c;color:#9fe;font:min(13px,2.2vw)/1.5 Consolas,Menlo,monospace;pointer-events:none;white-space:pre';
  document.body.append(box);
  const show = () => {
    const f = (x: number | null) => (x === null ? '    n/a' : x.toFixed(2).padStart(7));
    box.textContent = [`${perf.gpu}`, `${canvas.width}x${canvas.height}  frame interval / cpu / gpu in ms`, '', 'morph            avg    p95    max  over  cpuMx  gpuAv  gpuMx',
      ...perf.reports.map((r) => `${r.label} ${f(r.avg)}${f(r.p95)}${f(r.max)}${String(r.over).padStart(6)}${f(r.cpuMax)}${f(r.gpuAvg)}${f(r.gpuMax)}`)].join('\n');
  };
  perf.onReport = show;
  setTimeout(() => {
    perf.reports.length = 0;
    game.playDemo();
    show();
  }, 1500);
}

const bar = $('scrub');
let barOn = false, barValue = -1, barGhost = false;
function syncScrub(game: Game): void {
  if (game.scrub !== barOn) bar.classList.toggle('on', (barOn = game.scrub));
  if (game.hud === barGhost) bar.classList.toggle('ghost', (barGhost = !game.hud));
  if (barOn && game.scrubValue !== barValue) {
    barValue = game.scrubValue;
    const x = `${(barValue / LAST_ERA) * 100}%`;
    const [, fill, knob, now] = bar.children as unknown as HTMLElement[];
    fill.style.width = knob.style.left = now.style.left = x;
    now.textContent = String(Math.round(1986 + barValue * 10));
  }
}

function bindInput(game: Game, audio: AudioEngine, touch: TouchUi): void {
  const wake = () => audio.start();
  for (const y of YEARS) {
    const tick = document.createElement('div');
    tick.className = 'tick';
    tick.style.left = `${((y - 1986) / 40) * 100}%`;
    bar.append(tick);
  }
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    wake();
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (e.repeat && !e.code.startsWith('Arrow')) return;
    switch (e.code) {
      case 'Space': game.parry(); break;
      case 'KeyJ': case 'Enter': game.attack(); break;
      case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': case 'Digit5': game.jump(Number(e.code[5]) - 1); break;
      case 'BracketLeft': game.nudge(-1); break;
      case 'BracketRight': game.nudge(1); break;
      case 'KeyE': game.toggleScrub(); break;
      case 'ArrowLeft': game.setScrub(game.scrubValue - 0.04); break;
      case 'ArrowRight': game.setScrub(game.scrubValue + 0.04); break;
      case 'KeyV': game.playDemo(); break;
      case 'KeyC': game.toggleCinema(); break;
      case 'KeyH': game.hud = !game.hud; break;
      case 'KeyM': audio.setMuted(!audio.muted); break;
      case 'KeyR': game.restart(); break;
      case 'KeyF': void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()); break;
    }
  });
  // With the bar open, a drag anywhere scrubs, so it still works with the HUD hidden.
  let dragging = false;
  const drag = (e: PointerEvent) => {
    const r = bar.getBoundingClientRect();
    game.setScrub(((e.clientX - r.left) / r.width) * LAST_ERA);
  };
  addEventListener('pointerdown', (e) => {
    wake();
    if (e.pointerType === 'touch') touch.reveal();
    if (touch.claims(e)) return;
    if (e.pointerType === 'touch' && !game.scrub) touch.press(e.clientX < innerWidth / 2);
    if (e.button === 2) game.parry();
    else if (e.button === 0 && game.scrub) {
      dragging = true;
      drag(e);
    } else if (e.pointerType !== 'touch') game.attack();
    else if (e.clientX < innerWidth / 2) game.parry();
    else game.attack();
  });
  addEventListener('pointermove', (e) => { if (dragging) drag(e); });
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => { dragging = false; });
  addEventListener('touchend', wake);
  addEventListener('gesturestart', (e) => e.preventDefault());
  addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', () => audio.setAsleep(document.hidden));
}

boot().catch((e: unknown) => {
  console.error(e);
  $('boot-text').textContent = 'COULD NOT START WEBGL2';
});
