import { PerspectiveCamera, Vector3 } from 'three';

export type Shot = 'play' | 'cinema' | 'hero' | 'finish';

interface View { pos: Vector3; look: Vector3; fov: number }
const view = (): View => ({ pos: new Vector3(), look: new Vector3(), fov: 50 });

/** The one camera every era shares. It lives on the fixed step, so a demo films the same way every time. */
export class CameraRig {
  readonly camera = new PerspectiveCamera(56, 16 / 9, 0.1, 200);
  shot: Shot = 'play';
  /** 0..1: the play camera chases the player's dash toward the boss. */
  follow = 0;
  private shotT = 0;
  private t = 0;
  private readonly want = view();
  private readonly now = view();
  private readonly before = view();
  private kick = 0;
  private kickV = 0;
  private fov = 0;
  private fovV = 0;
  private shake = 0;
  private blend = 8;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.t = this.shotT = this.kick = this.kickV = this.fov = this.fovV = this.shake = 0;
    this.shot = 'play';
    this.blend = 8;
    this.aim();
    this.copy(this.want, this.now);
    this.copy(this.now, this.before);
  }

  cut(shot: Shot, blend: number): void {
    if (shot === this.shot) return;
    this.shot = shot;
    this.shotT = 0;
    this.blend = blend;
  }

  /** Clean parry: shove in, snap the lens tighter, rattle. */
  punch(power: number): void {
    this.kickV -= 9 * power;
    this.fovV -= 150 * power;
    this.shake = Math.max(this.shake, 0.16 * power);
  }

  jolt(amount: number): void {
    this.shake = Math.max(this.shake, amount);
  }

  private copy(a: View, b: View): void {
    b.pos.copy(a.pos);
    b.look.copy(a.look);
    b.fov = a.fov;
  }

  private aim(): void {
    const w = this.want, t = this.t, s = this.shotT;
    switch (this.shot) {
      case 'play':
        w.pos.set(1.25 + Math.sin(t * 0.5) * 0.06, 1.42 + Math.sin(t * 0.8) * 0.03, 9.35 - 1.5 * this.follow);
        w.look.set(0.12, 2.95 - 0.2 * this.follow, 0);
        w.fov = 58;
        break;
      case 'cinema': {
        const a = Math.sin(s * 0.23) * 0.92, r = 8.8 + Math.sin(s * 0.31) * 0.9;
        w.pos.set(Math.sin(a) * r, 0.75 + 0.55 * (1 + Math.sin(s * 0.37)), 1.2 + Math.cos(a) * r);
        w.look.set(0.1, 2.75 + 0.25 * Math.sin(s * 0.29), 1.0);
        w.fov = 46;
        break;
      }
      case 'hero': {
        const k = Math.min(1, s / 4), e = k * k * (3 - 2 * k);
        w.pos.set(-2.5 + 1.1 * e + Math.sin(s * 0.3) * 0.05, 0.62 + 0.12 * e, 9.1 - 1.15 * e);
        w.look.set(0.05, 3.05 + 0.2 * e, 0);
        w.fov = 50 - 3 * e;
        break;
      }
      case 'finish':
        w.pos.set(3.9 - s * 0.16, 1.15, 7.0 - s * 0.1);
        w.look.set(0, 2.35, 1.0);
        w.fov = 47;
        break;
    }
  }

  step(dt: number): void {
    this.copy(this.now, this.before);
    this.t += dt;
    this.shotT += dt;
    this.aim();
    const k = 1 - Math.exp(-dt * this.blend);
    this.now.pos.lerp(this.want.pos, k);
    this.now.look.lerp(this.want.look, k);
    this.now.fov += (this.want.fov - this.now.fov) * k;
    this.kickV += (-this.kick * 210 - this.kickV * 17) * dt;
    this.kick += this.kickV * dt;
    this.fovV += (-this.fov * 190 - this.fovV * 15) * dt;
    this.fov += this.fovV * dt;
    this.shake *= Math.exp(-dt * 7.5);
  }

  /** Writes the interpolated view into the shared camera. */
  apply(alpha: number, aspect: number): void {
    const a = this.before, b = this.now, c = this.camera, s = this.shake, t = this.t;
    c.position.lerpVectors(a.pos, b.pos, alpha);
    look.lerpVectors(a.look, b.look, alpha);
    // Screens narrower than 3:2 step the camera back and give up some width, so an upright phone still holds both fighters.
    const tall = Math.min(1, Math.max(0, 1.5 - aspect)), back = 1 + 0.45 * tall;
    c.position.x = look.x + (c.position.x - look.x) * back;
    c.position.z = look.z + (c.position.z - look.z) * back;
    fwd.subVectors(look, c.position).normalize();
    c.position.addScaledVector(fwd, -this.kick);
    c.position.x += s * (Math.sin(t * 71) + Math.sin(t * 113 + 1)) * 0.5;
    c.position.y = Math.max(0.3, c.position.y + s * (Math.sin(t * 83 + 2) + Math.sin(t * 131)) * 0.5);
    look.y += s * Math.sin(t * 97) * 0.6;
    c.lookAt(look);
    c.aspect = aspect;
    const base = a.fov + (b.fov - a.fov) * alpha + this.fov;
    c.fov = tall ? (Math.atan((Math.tan((base * Math.PI) / 360) * 1.5 * (1 - 0.5 * tall)) / (aspect * back)) * 360) / Math.PI : base;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }
}

const look = new Vector3(), fwd = new Vector3();
