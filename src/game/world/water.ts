import { pointInPolygon } from './collision';
import type { WorldXZ } from './projection';
import { RoadIndex } from './vegetation';
import type { WorldData } from './worldData';

/** RoadIndex's margin around a river's half width. */
const RIVER_PAD = 0.5;

/**
 * Where the water is: ponds and lakes (world.water outlines) and rivers
 * (river centre lines). Roads, streets and paths that cross the water are
 * bridges, so those stay walkable. Used to keep people and cars on land.
 */
export class WaterIndex {
  private ponds: { outline: WorldXZ[]; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  private rivers: RoadIndex;
  private bridges: RoadIndex;

  constructor(world: Pick<WorldData, 'water' | 'roads'>) {
    for (const a of world.water) {
      if (a.outline.length < 3) continue;
      const xs = a.outline.map((p) => p[0]), zs = a.outline.map((p) => p[1]);
      this.ponds.push({ outline: a.outline, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) });
    }
    // the channel itself; its sloping banks (see terrain.ts) stay walkable
    this.rivers = new RoadIndex(world.roads.filter((r) => r.kind === 'river'));
    this.bridges = new RoadIndex(world.roads.filter((r) => r.kind === 'major' || r.kind === 'street' || r.kind === 'path'));
  }

  /** Open water at `p` (not counting bridges). */
  isWater(p: WorldXZ): boolean {
    if (!this.wet(p)) return false;
    return !this.bridges.near(p, 0);
  }

  private wet([x, z]: WorldXZ): boolean {
    for (const w of this.ponds) if (x >= w.minX && x <= w.maxX && z >= w.minZ && z <= w.maxZ && pointInPolygon([x, z], w.outline)) return true;
    // RoadIndex pads every road by 0.5 m: take it back to the channel's edge
    return this.rivers.near([x, z], -RIVER_PAD);
  }
}

/**
 * May a walker (or a car) step from `from` to `to`? Stepping into water is
 * refused; stepping out of it always works, so nobody gets stuck in a pond.
 */
export function waterBlocks(water: Pick<WaterIndex, 'isWater'>, to: WorldXZ, from?: WorldXZ): boolean {
  return water.isWater(to) && !(from && water.isWater(from));
}
