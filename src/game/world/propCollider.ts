import type { WorldXZ } from './projection';
import type { SurfaceMaterial } from '../physics/rapier/materials';

const CELL = 8;

/** Vertical extent of a shape (absolute heights); props without one fill the whole column. */
interface Span { base: number; top: number; material?: SurfaceMaterial }

export type PropShape =
  | ({ kind: 'circle'; x: number; z: number; r: number } & Span)
  | ({ kind: 'box'; x: number; z: number; hw: number; hd: number; cos: number; sin: number } & Span);

/**
 * Small solid things in the street the player can't walk through: lamp posts
 * (circles), parked cars and bus shelter walls (rotated boxes). Stored in a
 * coarse grid so checks stay cheap.
 */
export class PropCollider {
  private cells = new Map<string, PropShape[]>();
  private list: PropShape[] = [];

  /** Every shape once (for building physics colliders from the same data). */
  shapes(): readonly PropShape[] {
    return this.list;
  }

  private add(s: PropShape, reach: number) {
    this.list.push(s);
    for (let cx = Math.floor((s.x - reach) / CELL); cx <= Math.floor((s.x + reach) / CELL); cx++)
      for (let cz = Math.floor((s.z - reach) / CELL); cz <= Math.floor((s.z + reach) / CELL); cz++) {
        const k = `${cx},${cz}`;
        const l = this.cells.get(k);
        if (l) l.push(s);
        else this.cells.set(k, [s]);
      }
  }

  /** A post or trunk of radius r; `top` / `base` (absolute) when it has a top you can stand on. */
  circle(x: number, z: number, r: number, top = Infinity, base = -Infinity, material?: SurfaceMaterial) {
    this.add({ kind: 'circle', x, z, r, base, top, material }, r + 1);
    return this;
  }

  /** Box of half-width `hw` (local x) and half-depth `hd` (local z), turned by `yaw` around Y. */
  box(x: number, z: number, hw: number, hd: number, yaw: number, top = Infinity, base = -Infinity, material?: SurfaceMaterial) {
    this.add({ kind: 'box', x, z, hw, hd, cos: Math.cos(yaw), sin: Math.sin(yaw), base, top, material }, Math.hypot(hw, hd) + 1);
    return this;
  }

  /** A box given in a parent's local frame (origin + yaw), e.g. a part of a bus shelter. */
  boxIn(ox: number, oz: number, yaw: number, lx: number, lz: number, hw: number, hd: number, top = Infinity, base = -Infinity, material?: SurfaceMaterial) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    // three.js rotation.y: world = (x c + z s, -x s + z c)
    return this.box(ox + lx * c + lz * s, oz - lx * s + lz * c, hw, hd, yaw, top, base, material);
  }

  private hits(s: PropShape, x: number, z: number, radius: number) {
    if (s.kind === 'circle') return Math.hypot(x - s.x, z - s.z) < s.r + radius;
    const dx = x - s.x, dz = z - s.z;
    // into the box's local frame (inverse of the rotation above)
    const lx = dx * s.cos - dz * s.sin, lz = dx * s.sin + dz * s.cos;
    return Math.abs(lx) < s.hw + radius && Math.abs(lz) < s.hd + radius;
  }

  isBlocked([x, z]: WorldXZ, radius = 0.3): boolean {
    const list = this.cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (!list) return false;
    for (const s of list) if (this.hits(s, x, z, radius)) return true;
    return false;
  }

  /** Highest top at (x, z) no higher than y + tol (something to stand on), or -Infinity. */
  topBelow(x: number, z: number, y: number, tol: number): number {
    const list = this.cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    let best = -Infinity;
    if (!list) return best;
    for (const s of list) if (s.top <= y + tol && s.top > best && this.hits(s, x, z, 0)) best = s.top;
    return best;
  }

  /** Does a body of `radius` at (x, z), spanning heights lo..hi, overlap a shape? */
  blocks(x: number, z: number, radius: number, lo: number, hi: number): boolean {
    const list = this.cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (!list) return false;
    for (const s of list) if (s.top > lo && s.base < hi && this.hits(s, x, z, radius)) return true;
    return false;
  }
}
