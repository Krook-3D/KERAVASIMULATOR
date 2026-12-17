import type RAPIER from '@dimforge/rapier3d-compat';
import type { SolidSource } from '../../parkour/solids';
import type { PhysicsWorld } from './physicsWorld';
import { GROUPS } from './groups';

/** Longest drop a top query looks down (m). */
const DOWN = 80;

/**
 * The parkour queries (tops to stand on, walls to run into) answered by
 * Rapier from the actual colliders, so vaults, ledges and wall runs are
 * found on the same geometry the body collides with. Only solids (buildings,
 * props, parkour objects) count; the ground comes from the terrain query.
 */
export class RapierSolids implements SolidSource {
  private ray: RAPIER.Ray;
  private cyl = new Map<string, RAPIER.Cylinder>();
  private readonly rot = { x: 0, y: 0, z: 0, w: 1 };
  /** Queries answered (profiling). */
  queries = 0;

  constructor(private pw: PhysicsWorld, private mask: number = GROUPS.hitsSolids) {
    this.ray = new pw.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  }

  topBelow(x: number, z: number, y: number, tol: number): number {
    this.queries++;
    const from = y + tol + 1e-3;
    this.ray.origin = { x, y: from, z };
    let best = -Infinity;
    const p = { x, y: 0, z };
    this.pw.world.intersectionsWithRay(this.ray, DOWN, false, (hit) => {
      const t = from - hit.timeOfImpact;
      if (t <= best) return true;
      // a top, not the underside of something the ray started inside: just above the hit is free of that collider
      p.y = t + 0.02;
      if (!hit.collider.containsPoint(p)) best = t;
      return true;
    }, undefined, this.mask);
    return best;
  }

  blocks(x: number, z: number, radius: number, lo: number, hi: number): boolean {
    this.queries++;
    if (!(hi > lo)) return false;
    const a = Math.max(-1e4, Math.min(lo, 1e4)) + 1e-3, b = Math.max(-1e4, Math.min(hi, 1e4)) - 1e-3;
    if (!(b > a)) return false;
    const hh = Math.max(0.005, (b - a) / 2);
    const key = `${hh.toFixed(3)}:${radius.toFixed(3)}`;
    let shape = this.cyl.get(key);
    if (!shape) {
      shape = new this.pw.R.Cylinder(hh, radius);
      if (this.cyl.size > 64) this.cyl.clear();
      this.cyl.set(key, shape);
    }
    // a hair inside the band, so a top exactly at `lo` (a step) or a base exactly at `hi` doesn't count
    return !!this.pw.world.intersectionWithShape({ x, y: a + hh, z }, this.rot, shape, undefined, this.mask);
  }
}
