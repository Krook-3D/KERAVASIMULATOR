import type { MoveState } from './movementController';

/**
 * How the procedural body moves for a movement state and speed: how fast the
 * stride cycles, how big it is, how far the body leans and how low the hips
 * sit. Pure numbers for the animation layer; the full animation overhaul
 * builds on these later.
 */
export interface Gait {
  /** Stride phase speed (rad/s): two footsteps per 2π. */
  cadence: number;
  /** Stride size 0–1.15 (0 = standing). */
  stride: number;
  /** Extra forward lean of the spine (radians, + forward). */
  lean: number;
  /** Hips lowered with the feet kept on the ground (m). */
  crouch: number;
}

/** Steps per second at a speed (m/s): ~2 walking, ~3 jogging, ~3.9 sprinting. */
export const stepRate = (speed: number) => 1.5 + 0.28 * Math.max(0, speed);

/** Crouch depth (m) while crouching. */
export const CROUCH_DEPTH = 0.26;

export function gaitFor(state: MoveState, speed: number): Gait {
  const sp = Math.max(0, speed);
  const cadence = Math.PI * stepRate(sp);
  // stride grows with speed: a short walking step, a long sprinting one
  const stride = sp < 0.05 ? 0 : Math.min(1.15, 0.35 + sp * 0.095);
  switch (state) {
    case 'crouch':
      return { cadence: Math.PI * (1.2 + 0.45 * sp), stride: Math.min(0.55, sp * 0.3), lean: 0.3, crouch: CROUCH_DEPTH };
    case 'skid':
      // feet planted, leaning back against the slide
      return { cadence: 0, stride: 0.35, lean: -0.3, crouch: 0.12 };
    case 'sprint':
      return { cadence, stride, lean: 0.14, crouch: 0.02 };
    default:
      return { cadence, stride, lean: Math.min(0.08, sp * 0.012), crouch: 0 };
  }
}

/**
 * The legs giving on a landing: hips drop quickly, then rise back. `t` is the
 * time since touchdown (s), `impact` the landing speed (m/s). Returns the
 * extra crouch (m). A harder landing goes deeper and holds longer.
 */
export function landingDip(t: number, impact: number, hold = 0): number {
  if (t < 0) return 0;
  const depth = Math.min(0.32, Math.max(0, impact - 2) * 0.03);
  if (depth <= 0) return 0;
  const down = 0.07, up = 0.28 + hold;
  if (t < down) return depth * Math.sin((t / down) * Math.PI * 0.5);
  if (t < down + hold) return depth;
  const k = (t - down - hold) / (up - hold);
  return k >= 1 ? 0 : depth * (1 - k * k * (3 - 2 * k));
}
