/**
 * Physical responses layered on the animated pose: the body's mass lagging
 * behind what the legs do. Each response is a damped spring (no keyframes):
 *
 *  - the torso leans into a turn and sways back out of it (sideways acceleration),
 *  - the head keeps the eyes level against the torso's lean,
 *  - a landing folds the chest forward and throws the arms up, a hard one more,
 *  - running into something at speed jolts the upper body back,
 *  - on a narrow top the arms go out and the body sways over the feet.
 *
 * Pure numbers in, angle offsets out; the caller adds them to the bones.
 */
export interface SecondaryInput {
  /** Horizontal velocity (m/s) and facing (rad, atan2(x, z)). */
  vx: number;
  vz: number;
  yaw: number;
  grounded: boolean;
  /** Landed this frame at this downward speed (m/s); 0 for a roll-out. */
  landed?: number | null;
  /** Ran into something this frame at this speed (m/s). */
  bump?: number;
  /** 0–1 balancing on a narrow top. */
  narrow?: number;
  /** Turn the whole thing off (moves with authored poses: vaults, climbs, ragdoll). */
  posed?: boolean;
}

export interface SecondaryOffsets {
  /** Chest pitch (+ forward) and roll (+ toward the body's left). */
  torsoPitch: number;
  torsoRoll: number;
  /** Head counter-rotation. */
  headPitch: number;
  headRoll: number;
  /** Arms out / up (rad, abduction, the same for both sides; the caller mirrors). */
  armOut: number;
  /** Elbows bent extra (rad). */
  elbow: number;
}

/** A damped spring toward a target, stepped semi-implicitly in small steps. */
class Spring {
  x = 0;
  v = 0;
  constructor(private k: number, private c: number) {}
  step(target: number, dt: number) {
    let left = dt;
    while (left > 1e-6) {
      const h = Math.min(left, 1 / 120);
      this.v += (-this.k * (this.x - target) - this.c * this.v) * h;
      this.x += this.v * h;
      left -= h;
    }
  }
  kick(dv: number) {
    this.v += dv;
  }
  reset() {
    this.x = 0;
    this.v = 0;
  }
}

const clamp = (v: number, a: number) => (v < -a ? -a : v > a ? a : v);

export const SECONDARY = {
  /** Lean per m/s² of sideways acceleration (rad), and the most. */
  turnLean: 0.022,
  maxLean: 0.28,
  /** Landing: chest kick and arm throw per m/s of landing speed. */
  landPitch: 0.55,
  landArms: 0.7,
  /** Bump: chest kick back per m/s. */
  bumpPitch: 0.6,
  /** Head keeps this much of the torso's lean off the eyes. */
  headHold: 0.7,
  /** Balancing: arms out (rad) and sway (rad, cycles/s). */
  balanceArms: 1.15,
  sway: 0.07,
  swayRate: 0.55,
};

export class SecondaryMotion {
  private roll = new Spring(60, 11);
  private pitch = new Spring(90, 13);
  private arms = new Spring(70, 10);
  private balance = new Spring(30, 11);
  private pvx = 0;
  private pvz = 0;
  private lat = 0;
  private t = 0;
  private primed = false;
  readonly out: SecondaryOffsets = { torsoPitch: 0, torsoRoll: 0, headPitch: 0, headRoll: 0, armOut: 0, elbow: 0 };

  update(dt: number, i: SecondaryInput): SecondaryOffsets {
    const o = this.out;
    if (!(dt > 0)) return o;
    this.t += dt;
    if (i.posed) {
      // authored moves own the body: let the springs rest so nothing snaps when they hand back
      this.roll.reset();
      this.pitch.reset();
      this.arms.reset();
      this.balance.step(0, dt);
      this.primed = false;
      this.pvx = i.vx;
      this.pvz = i.vz;
      o.torsoPitch = o.torsoRoll = o.headPitch = o.headRoll = o.armOut = o.elbow = 0;
      return o;
    }
    // sideways acceleration in body space (left = +), smoothed so foot plants don't jitter it
    if (!this.primed) {
      this.pvx = i.vx;
      this.pvz = i.vz;
      this.primed = true;
    }
    const ax = (i.vx - this.pvx) / dt, az = (i.vz - this.pvz) / dt;
    this.pvx = i.vx;
    this.pvz = i.vz;
    // body left (facing +z, left is +x) in world: (cos yaw, -sin yaw)
    const left = ax * Math.cos(i.yaw) - az * Math.sin(i.yaw);
    this.lat += (clamp(left, 40) - this.lat) * Math.min(1, dt * 8);

    const g = i.grounded ? 1 : 0.3;
    // a turn to the left accelerates the body left: lean into it
    this.roll.step(clamp(this.lat * SECONDARY.turnLean * g, SECONDARY.maxLean), dt);
    if (i.landed) {
      this.pitch.kick(Math.min(12, i.landed) * SECONDARY.landPitch);
      this.arms.kick(Math.min(12, i.landed) * SECONDARY.landArms);
    }
    if (i.bump && i.bump > 1) {
      this.pitch.kick(-Math.min(9, i.bump) * SECONDARY.bumpPitch);
      this.arms.kick(Math.min(9, i.bump) * 0.5);
    }
    this.pitch.step(0, dt);
    this.arms.step(0, dt);
    this.balance.step(i.grounded ? (i.narrow ?? 0) : 0, dt);

    const b = Math.max(0, Math.min(1, this.balance.x));
    const sway = Math.sin(this.t * Math.PI * 2 * SECONDARY.swayRate) * SECONDARY.sway * b;
    o.torsoRoll = clamp(this.roll.x + sway, 0.4);
    o.torsoPitch = clamp(this.pitch.x, 0.45);
    o.headRoll = -o.torsoRoll * SECONDARY.headHold;
    o.headPitch = -o.torsoPitch * SECONDARY.headHold;
    o.armOut = clamp(Math.max(0, this.arms.x) + b * SECONDARY.balanceArms - sway * 2, 1.6);
    o.elbow = b * 0.3 + Math.max(0, this.arms.x) * 0.4;
    return o;
  }
}
