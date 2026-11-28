/** Walking speed in metres per second. Running skill will raise it later. */
export const WALK_SPEED = 7;
/** Distance at which the player counts as arrived. */
export const ARRIVE_EPSILON = 0.15;

/** Jump: take-off speed (m/s) and gravity (m/s²): about 0.8 m high, 0.6 s in the air. */
export const JUMP = { speed: 5, gravity: 16 };
/** Dodge roll: how long it takes (s), how fast it carries you (m/s), and the pause before the next one (s). */
export const ROLL = { time: 0.6, speed: 9.5, cooldown: 0.25 };

/** One step of a jump: height above the ground and vertical speed after `dt`; lands at 0. */
export function stepJump(y: number, vy: number, dt: number): { y: number; vy: number; landed: boolean } {
  const nvy = vy - JUMP.gravity * dt;
  const ny = y + (vy + nvy) * 0.5 * dt;
  if (ny <= 0 && nvy < 0) return { y: 0, vy: 0, landed: true };
  return { y: ny, vy: nvy, landed: false };
}

/** Body spin of a roll at progress 0–1: a full turn forward, eased in and out. */
export const rollSpin = (k: number) => Math.PI * 2 * (k < 0 ? 0 : k > 1 ? 1 : k * k * (3 - 2 * k));
