import type { BlockedFn, GroundFn } from '../movement/groundMotion';
import { BODY, STEP_TOL } from './solids';

/**
 * What is in front of the player, read only through the same ground and wall
 * queries the movement uses: how far the face of an obstacle is, how high
 * its top is, how deep it is, and whether there is room on top or behind it.
 */
export interface Obstacle {
  /** Distance from the body centre to the face (m). */
  face: number;
  /** Top above the feet (m); Infinity for something with no reachable top (a tall wall). */
  height: number;
  /** Absolute top height. */
  top: number;
  /** How far the top goes on along the direction (m) before it ends, up to the probe length. */
  depth: number;
  /** Room to stand on top just past the face. */
  roomOnTop: boolean;
  /** A clear landing past the far side (vaulting): where, and its ground height. */
  landing: { x: number; z: number; y: number } | null;
}

const STEP = 0.08;
/** Highest top the probe looks for (m above the feet). */
const MAX_PROBE = 4;

/** Height of whatever stands at (x, z) above feet height y, or Infinity if it reaches past MAX_PROBE. */
export function topAt(ground: GroundFn, x: number, z: number, y: number): number {
  // ground(x, z, y + k) takes in tops up to y + k + STEP_TOL: raise k until the top shows up
  for (let k = 0; k <= MAX_PROBE; k += 0.1) {
    const g = ground(x, z, y + k);
    if (g > y + STEP_TOL - 1e-6) return g;
  }
  return Infinity;
}

/** Is there room for a standing body at (x, z) with feet at y? */
export function roomAt(blocked: BlockedFn, x: number, z: number, y: number, height = BODY.stand): boolean {
  return !blocked(x, z, x, z, y, height);
}

/**
 * Looks along (dx, dz) (unit) from the body at (x, y, z) up to `reach` metres
 * for an obstacle face, then over it. Null when the way is clear.
 */
export function senseAhead(ground: GroundFn, blocked: BlockedFn, x: number, y: number, z: number, dx: number, dz: number, reach: number, length = 3): Obstacle | null {
  let face = -1;
  for (let d = STEP; d <= reach + 1e-9; d += STEP) {
    const px = x + dx * d, pz = z + dz * d;
    if (blocked(px, pz, x, z, y, BODY.stand)) {
      face = d;
      break;
    }
  }
  if (face < 0) return null;
  // the body touches at `face` (its radius ahead of the centre): the solid starts about there
  const front = face + BODY.radius;
  const fx = x + dx * (front + 0.12), fz = z + dz * (front + 0.12);
  const top = topAt(ground, fx, fz, y);
  if (!Number.isFinite(top)) return { face, height: Infinity, top: Infinity, depth: 0, roomOnTop: false, landing: null };
  const height = top - y;
  // walk along the top until it ends
  let depth = 0.12;
  for (let d = front + 0.12 + STEP; d <= front + length; d += STEP) {
    const px = x + dx * d, pz = z + dz * d;
    const g = ground(px, pz, top);
    if (g < top - 0.25 || g > top + STEP_TOL - 0.05) break;
    depth = d - front;
  }
  const on = front + Math.min(0.45, depth * 0.5) + BODY.radius * 0.5;
  const roomOnTop = roomAt(blocked, x + dx * on, z + dz * on, top);
  // the far side: a clear standing spot just past the end, no higher than the top
  let landing: Obstacle['landing'] = null;
  if (depth < length - 0.2) {
    for (const extra of [0.55, 0.8, 1.1]) {
      const d = front + depth + extra;
      const lx = x + dx * d, lz = z + dz * d;
      const ly = ground(lx, lz, top);
      if (ly <= top + 0.05 && top - ly < 6 && roomAt(blocked, lx, lz, ly)) {
        landing = { x: lx, z: lz, y: ly };
        break;
      }
    }
  }
  return { face, height, top, depth, roomOnTop, landing };
}

/**
 * The direction (unit, pointing away from the wall) of the nearest wall
 * touching a body at (x, y, z) within `reach`, at chest height, or null.
 */
export function wallNormal(blocked: BlockedFn, x: number, y: number, z: number, reach = 0.5, height = BODY.stand): [number, number] | null {
  let sx = 0, sz = 0, n = 0;
  const N = 16;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const ax = Math.sin(a), az = Math.cos(a);
    // a thin probe at chest height: only walls that reach up there count
    if (blocked(x + ax * reach, z + az * reach, x, z, y + 0.6, height - 0.6)) {
      sx += ax;
      sz += az;
      n++;
    }
  }
  if (!n || n === N) return null;
  const l = Math.hypot(sx, sz);
  if (l < 1e-6) return null;
  return [-sx / l, -sz / l];
}
