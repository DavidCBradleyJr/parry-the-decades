import type { AudioEngine } from './audio/engine';
import { YEARS } from './config';
import type { Game } from './game';

const $ = (id: string) => document.getElementById(id) as HTMLElement;

/** Touch controls: the left half of the screen parries and the right half attacks. The clip keys live behind one menu button. */
export class TouchUi {
  private readonly root = $('touch');
  private readonly menu = $('menu');
  private readonly sheet = $('sheet');
  private readonly toast = $('toast');
  private readonly pads = [$('pad-parry'), $('pad-attack')];
  private readonly toggles: [HTMLElement, () => boolean][] = [];
  private open = false;
  private scrubbing = false;
  private hidden = false;

  constructor(private readonly game: Game, audio: AudioEngine) {
    const years = this.row();
    YEARS.forEach((y, i) => this.add(years, String(y), () => game.jump(i)));
    const show = this.row();
    this.add(show, 'Demo', () => game.playDemo());
    this.add(show, 'Scrub', () => game.toggleScrub());
    this.add(show, 'Restart', () => game.restart());
    const set = this.row();
    this.add(set, 'Cinema', () => game.toggleCinema(), () => game.cinema);
    this.add(set, 'Mute', () => audio.setMuted(!audio.muted), () => audio.muted);
    this.add(set, 'Hide HUD', () => {
      game.hud = !game.hud;
      if (!game.hud) this.say('Tap the right edge for the menu');
    }, () => !game.hud);
    // iPhones have no page fullscreen, so the button only appears where it works.
    if (document.fullscreenEnabled) this.add(set, 'Full screen', () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}), () => !!document.fullscreenElement);
    this.menu.addEventListener('click', () => {
      if (game.scrub) game.toggleScrub();
      else this.setOpen(!this.open);
    });
  }

  /** True when a touch belongs to the menu, or only closes it, and so must not parry. */
  claims(e: PointerEvent): boolean {
    if (this.root.contains(e.target as Node)) return true;
    if (!this.open) return false;
    this.setOpen(false);
    return true;
  }

  /** Lights the pad under a press. */
  press(left: boolean): void {
    const p = this.pads[left ? 0 : 1];
    p.classList.remove('hit');
    void p.offsetWidth;
    p.classList.add('hit');
  }

  reveal(): void {
    this.root.classList.add('on');
  }

  /** Called every frame; touches the page only when something changed. */
  sync(): void {
    const g = this.game;
    if (g.scrub !== this.scrubbing) {
      this.menu.classList.toggle('close', (this.scrubbing = g.scrub));
      this.root.classList.toggle('scrubbing', g.scrub);
      this.menu.setAttribute('aria-label', g.scrub ? 'Close scrub bar' : 'Menu');
    }
    if (g.hud === this.hidden) this.root.classList.toggle('ghost', (this.hidden = !g.hud));
  }

  private row(): HTMLElement {
    const d = document.createElement('div');
    this.sheet.append(d);
    return d;
  }

  private add(row: HTMLElement, label: string, act: () => void, on?: () => boolean): void {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', () => {
      act();
      this.setOpen(false);
    });
    row.append(b);
    if (on) this.toggles.push([b, on]);
  }

  private setOpen(open: boolean): void {
    this.open = open;
    for (const [b, on] of this.toggles) b.setAttribute('aria-pressed', String(on()));
    this.sheet.classList.toggle('on', open);
    this.root.classList.toggle('open', open);
    this.menu.setAttribute('aria-expanded', String(open));
  }

  private say(text: string): void {
    this.toast.textContent = text;
    this.toast.classList.remove('on');
    void this.toast.offsetWidth;
    this.toast.classList.add('on');
  }
}
