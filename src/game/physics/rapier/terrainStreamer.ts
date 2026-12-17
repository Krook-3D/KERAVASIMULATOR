import type RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from './physicsWorld';
import type { SurfaceMaterial } from './materials';

/** Ground height at (x, z) on the lowest walking layer (under a bridge: the ground beneath it). */
export type FloorFn = (x: number, z: number) => number;

export interface TerrainStreamOpts {
  /** Chunk edge (m). */
  size?: number;
  /** Cells per chunk edge: size / cells is the sample spacing. */
  cells?: number;
  /** Chunks kept loaded around the centre, in chunk rings (1 → 3 × 3). */
  rings?: number;
  /** Surface material for the friction of tumbling bodies. */
  material?: SurfaceMaterial;
}

/**
 * The walkable ground as Rapier heightfields, streamed in square chunks
 * around the player: the town is kilometres across but only the ground near
 * the body needs colliders. Heights are sampled from the same ground query
 * the rest of the game uses (terrain + road ramps + platforms), never a
 * second height system. The chunk under a point can be built right away
 * (`ensure`, for a teleport), the rings around it a few rows per frame.
 */
export class TerrainStreamer {
  readonly size: number;
  readonly cells: number;
  readonly rings: number;
  private material: SurfaceMaterial;
  private chunks = new Map<string, RAPIER.Collider>();
  /** Chunks built so far (profiling). */
  built = 0;

  constructor(private pw: PhysicsWorld, private floor: FloorFn, opts: TerrainStreamOpts = {}) {
    this.size = opts.size ?? 24;
    this.cells = opts.cells ?? 48;
    this.rings = opts.rings ?? 2;
    this.material = opts.material ?? 'asphalt';
  }

  get loaded() {
    return this.chunks.size;
  }

  private key(ix: number, iz: number) {
    return `${ix},${iz}`;
  }

  /** Chunk index containing (x, z). */
  chunkAt(x: number, z: number): [number, number] {
    return [Math.floor(x / this.size), Math.floor(z / this.size)];
  }

  has(x: number, z: number) {
    const [ix, iz] = this.chunkAt(x, z);
    return this.chunks.has(this.key(ix, iz));
  }

  /** A chunk being sampled a few rows per frame (streaming), so no frame pays for a whole chunk. */
  private pending: { ix: number; iz: number; h: Float32Array; row: number } | null = null;

  /** Samples rows of a chunk's heights from `row` on; returns the next row (n + 1 when done). */
  private sample(ix: number, iz: number, h: Float32Array, row: number, rows: number) {
    const n = this.cells, step = this.size / n;
    const x0 = ix * this.size, z0 = iz * this.size;
    const end = Math.min(n + 1, row + rows);
    for (let i = row; i < end; i++)
      for (let j = 0; j <= n; j++) {
        const v = this.floor(x0 + i * step, z0 + j * step);
        h[i * (n + 1) + j] = Number.isFinite(v) ? v : 0;
      }
    return end;
  }

  private finish(ix: number, iz: number, h: Float32Array) {
    const k = this.key(ix, iz), s = this.size;
    const c = this.pw.addHeightfield(ix * s + s / 2, iz * s + s / 2, s, this.cells, h, { kind: 'terrain', material: this.material, tag: k });
    this.chunks.set(k, c);
    this.built++;
  }

  /** Builds a whole chunk now. */
  private build(ix: number, iz: number) {
    if (this.chunks.has(this.key(ix, iz))) return false;
    if (this.pending && this.pending.ix === ix && this.pending.iz === iz) {
      const p = this.pending;
      this.pending = null;
      this.sample(ix, iz, p.h, p.row, this.cells + 1);
      this.finish(ix, iz, p.h);
      return true;
    }
    const h = new Float32Array((this.cells + 1) * (this.cells + 1));
    this.sample(ix, iz, h, 0, this.cells + 1);
    this.finish(ix, iz, h);
    return true;
  }

  /** Builds the chunk under (x, z) now and refreshes queries, so a body put there has ground at once. */
  ensure(x: number, z: number) {
    const [ix, iz] = this.chunkAt(x, z);
    let any = this.build(ix, iz);
    // a body near a chunk edge stands on two: build the neighbours it overlaps too
    const fx = x / this.size - ix, fz = z / this.size - iz;
    const nx = fx < 0.1 ? -1 : fx > 0.9 ? 1 : 0, nz = fz < 0.1 ? -1 : fz > 0.9 ? 1 : 0;
    if (nx) any = this.build(ix + nx, iz) || any;
    if (nz) any = this.build(ix, iz + nz) || any;
    if (nx && nz) any = this.build(ix + nx, iz + nz) || any;
    if (any) this.pw.flush();
  }

  /**
   * Keeps the rings around (x, z) loaded: samples at most `budget` ground
   * heights this call towards the nearest missing chunk (a chunk is
   * (cells + 1)² samples), and drops chunks well outside the rings. The chunk
   * under the body is always built at once (`ensure`).
   */
  update(x: number, z: number, budget = 400) {
    this.ensure(x, z);
    const [cx, cz] = this.chunkAt(x, z);
    const r = this.rings;
    let left = budget;
    while (left > 0) {
      if (!this.pending) {
        let best: [number, number] | null = null, bd = Infinity;
        for (let i = -r; i <= r; i++)
          for (let j = -r; j <= r; j++) {
            const d = i * i + j * j;
            if (d < bd && !this.chunks.has(this.key(cx + i, cz + j))) {
              bd = d;
              best = [cx + i, cz + j];
            }
          }
        if (!best) break;
        this.pending = { ix: best[0], iz: best[1], h: new Float32Array((this.cells + 1) * (this.cells + 1)), row: 0 };
      }
      const p = this.pending;
      const rows = Math.max(1, Math.floor(left / (this.cells + 1)));
      const from = p.row;
      p.row = this.sample(p.ix, p.iz, p.h, p.row, rows);
      left -= (p.row - from) * (this.cells + 1);
      if (p.row > this.cells) {
        this.pending = null;
        if (!this.chunks.has(this.key(p.ix, p.iz))) this.finish(p.ix, p.iz, p.h);
      }
    }
    // a margin of one ring before dropping, so walking along an edge doesn't rebuild chunks back and forth
    for (const [k, c] of this.chunks) {
      const [ix, iz] = k.split(',').map(Number) as [number, number];
      if (Math.abs(ix - cx) > r + 1 || Math.abs(iz - cz) > r + 1) {
        this.pw.remove(c);
        this.chunks.delete(k);
      }
    }
    // a half-built chunk the body has left behind
    if (this.pending && (Math.abs(this.pending.ix - cx) > r || Math.abs(this.pending.iz - cz) > r)) this.pending = null;
  }

  clear() {
    for (const c of this.chunks.values()) this.pw.remove(c);
    this.chunks.clear();
    this.pending = null;
  }
}
