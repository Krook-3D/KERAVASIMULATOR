import { MOTION, type BlockedFn, type GroundFn } from '../movement/groundMotion';

/**
 * Solid things with a height: buildings, parked cars, walls, benches, the
 * training yard's blocks. The player stands on their tops, steps onto the
 * low ones, and is stopped by the rest unless they pass entirely overhead.
 * Ground and walls come from the same solids, so a box is ground to stand on
 * and a wall to run into from the same data.
 */
export interface SolidSource {
  /** Highest top at (x, z) no higher than y + tol, or -Infinity. */
  topBelow(x: number, z: number, y: number, tol: number): number;
  /** Does a body of `radius` at (x, z), spanning heights lo..hi, overlap a solid? */
  blocks(x: number, z: number, radius: number, lo: number, hi: number): boolean;
}

/** Body heights (m): standing, crouching, sliding. */
export const BODY = { stand: 1.75, crouch: 1.15, slide: 0.9, radius: 0.3 };

/** A solid's top within this of the feet is a step (ground), above it a wall. Same as the motion's step. */
export const STEP_TOL = MOTION.stepUp;

/** Ground that includes the tops of solids you could step onto from height y. */
export function solidGround(base: GroundFn, sources: readonly (SolidSource | null | undefined)[]): GroundFn {
  return (x, z, y) => {
    let g = base(x, z, y);
    for (const s of sources) if (s) g = Math.max(g, s.topBelow(x, z, y, STEP_TOL));
    return g;
  };
}

/**
 * Walls from solids, on top of a plain 2D no-go check (track bed, water…).
 * Without a height (old callers) any solid in the column blocks.
 */
export function solidBlocked(sources: readonly (SolidSource | null | undefined)[], extra?: BlockedFn, radius = BODY.radius): BlockedFn {
  return (x, z, fx, fz, y, height = BODY.stand) => {
    if (extra?.(x, z, fx, fz)) return true;
    const lo = y === undefined ? -Infinity : y + STEP_TOL;
    const hi = y === undefined ? Infinity : y + height;
    for (const s of sources) if (s?.blocks(x, z, radius, lo, hi)) return true;
    return false;
  };
}

/** Axis-aligned or turned boxes for tests and small scenes. */
export class BoxSet implements SolidSource {
  readonly boxes: { x: number; z: number; hw: number; hd: number; cos: number; sin: number; base: number; top: number }[] = [];
  add(x: number, z: number, hw: number, hd: number, top: number, base = -Infinity, yaw = 0) {
    this.boxes.push({ x, z, hw, hd, cos: Math.cos(yaw), sin: Math.sin(yaw), base, top });
    return this;
  }
  private hits(b: BoxSet['boxes'][number], x: number, z: number, r: number) {
    const dx = x - b.x, dz = z - b.z;
    const lx = dx * b.cos - dz * b.sin, lz = dx * b.sin + dz * b.cos;
    return Math.abs(lx) < b.hw + r && Math.abs(lz) < b.hd + r;
  }
  topBelow(x: number, z: number, y: number, tol: number) {
    let best = -Infinity;
    for (const b of this.boxes) if (b.top <= y + tol && b.top > best && this.hits(b, x, z, 0)) best = b.top;
    return best;
  }
  blocks(x: number, z: number, r: number, lo: number, hi: number) {
    return this.boxes.some((b) => b.top > lo && b.base < hi && this.hits(b, x, z, r));
  }
}
