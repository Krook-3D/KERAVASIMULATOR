import type { WorldXZ } from './projection';
import type { Building } from './worldData';

/** Player body radius in metres, kept clear of walls. */
const BODY_RADIUS = 0.35;
const CELL = 25;

/**
 * Grid-indexed building footprints so the player cannot walk through walls.
 * Proper pathfinding (walk around buildings) comes later; for now movement
 * slides along walls and stops when fully blocked.
 */
/** A footprint with its vertical extent (absolute heights). */
export interface BuildingSolid { poly: WorldXZ[]; base: number; top: number }
type Solid = BuildingSolid;

export class BuildingCollider {
  private cells = new Map<string, Solid[]>();
  private list: Solid[] = [];

  /** Every footprint once, with its heights (for building physics colliders from the same data). */
  solids(): readonly BuildingSolid[] {
    return this.list;
  }

  /**
   * `span` gives a building's floor and roof heights, so the player can stand
   * on low roofs; without it every building fills the whole column.
   */
  constructor(buildings: Building[], span?: (b: Building) => [number, number] | null) {
    for (const b of buildings) {
      if (b.footprint.length < 3) continue;
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (const [x, z] of b.footprint) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      }
      const [base, top] = span?.(b) ?? [-Infinity, Infinity];
      const solid: Solid = { poly: b.footprint, base, top };
      this.list.push(solid);
      for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++) {
        for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
          const key = `${cx},${cz}`;
          const list = this.cells.get(key);
          if (list) list.push(solid);
          else this.cells.set(key, [solid]);
        }
      }
    }
  }

  isBlocked([x, z]: WorldXZ, radius = BODY_RADIUS): boolean {
    // Sample the body circle at its centre and four edges.
    const r = radius;
    const samples: WorldXZ[] = [[x, z], [x + r, z], [x - r, z], [x, z + r], [x, z - r]];
    return samples.some((p) => this.insideAny(p));
  }

  private insideAny(p: WorldXZ, lo = -Infinity, hi = Infinity): boolean {
    const list = this.cells.get(`${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`);
    return !!list && list.some((s) => s.top > lo && s.base < hi && pointInPolygon(p, s.poly));
  }

  /** Highest roof at (x, z) no higher than y + tol (something to stand on), or -Infinity. */
  topBelow(x: number, z: number, y: number, tol: number): number {
    const list = this.cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    let best = -Infinity;
    if (!list) return best;
    for (const s of list) if (s.top <= y + tol && s.top > best && pointInPolygon([x, z], s.poly)) best = s.top;
    return best;
  }

  /** Does a body of `radius` at (x, z), spanning heights lo..hi, overlap a building? */
  blocks(x: number, z: number, radius: number, lo: number, hi: number): boolean {
    const r = radius;
    const samples: WorldXZ[] = [[x, z], [x + r, z], [x - r, z], [x, z + r], [x, z - r]];
    return samples.some((p) => this.insideAny(p, lo, hi));
  }
}

export function pointInPolygon([x, z]: WorldXZ, poly: WorldXZ[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!;
    const [xj, zj] = poly[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
