import type RAPIER from '@dimforge/rapier3d-compat';
import type { BuildingSolid } from '../../world/collision';
import type { PropShape } from '../../world/propCollider';
import { crossingLocal, wallOffset, type Crossing } from '../../world/crossings';
import type { PhysicsWorld } from './physicsWorld';
import { GROUPS } from './groups';
import type { FloorFn } from './terrainStreamer';

/** A wall or post with no top in the old data (it filled the whole column) stands this far above the highest ground. */
export const TALL = 12;
/** Buildings with no roof height (pitched roofs, the station) reach this high. */
const BUILDING_TALL = 60;

export interface StaticSceneInput {
  /** Building footprints with their heights (BuildingCollider.solids()). */
  buildings?: readonly BuildingSolid[];
  /** Posts, trunks, cars, shelters, parkour blocks (PropCollider.shapes()). */
  props?: readonly PropShape[];
  /** Road bridges (Terrain.crossings): their decks become colliders over the ground beneath. */
  crossings?: readonly Crossing[];
  /** Lowest walking surface (under a bridge: the track bed). */
  floor: FloorFn;
  /** Highest walking surface (on a bridge: the deck). */
  high: FloorFn;
}

export interface StaticScene {
  buildings: RAPIER.Collider[];
  props: RAPIER.Collider[];
  decks: RAPIER.Collider[];
}

/** One static thing to build when the player comes near: its ground footprint (AABB) and how to make its colliders. */
export interface StaticItem {
  kind: 'building' | 'prop' | 'deck';
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  make(pw: PhysicsWorld): RAPIER.Collider[];
}

/**
 * The town's static colliders, described but not built yet, from the same
 * data the old 2D colliders use, so nothing has to be placed twice:
 * building footprints extruded between their floor and roof heights, props
 * as boxes and cylinders, bridge decks as meshes on the deck surface.
 * Geometry is simple on purpose (no visual meshes as colliders).
 */
export function staticItems(input: StaticSceneInput): StaticItem[] {
  const items: StaticItem[] = [];
  for (const b of input.buildings ?? []) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of b.poly) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    items.push({
      kind: 'building', minX, maxX, minZ, maxZ,
      make: (pw) => {
        let lo = Infinity, hi = -Infinity;
        for (const [x, z] of b.poly) {
          lo = Math.min(lo, input.floor(x, z));
          hi = Math.max(hi, input.high(x, z));
        }
        const base = Number.isFinite(b.base) ? b.base : lo - 4;
        const top = Number.isFinite(b.top) ? b.top : hi + BUILDING_TALL;
        return pw.addPrism(b.poly, base, top, { kind: 'building', material: 'brick' });
      },
    });
  }
  for (const sh of input.props ?? []) {
    const reach = sh.kind === 'circle' ? sh.r : Math.hypot(sh.hw, sh.hd);
    items.push({
      kind: 'prop', minX: sh.x - reach, maxX: sh.x + reach, minZ: sh.z - reach, maxZ: sh.z + reach,
      make: (pw) => {
        const base = Number.isFinite(sh.base) ? sh.base : input.floor(sh.x, sh.z) - 1;
        const top = Number.isFinite(sh.top) ? sh.top : input.high(sh.x, sh.z) + TALL;
        if (!(top > base)) return [];
        if (sh.kind === 'circle') return [pw.addCylinder(sh.x, sh.z, sh.r, base, top, { kind: 'prop', material: sh.material ?? 'metal' })];
        const hh = (top - base) / 2;
        return [pw.addBox(sh.x, base + hh, sh.z, sh.hw, hh, sh.hd, Math.atan2(sh.sin, sh.cos), { kind: 'prop', material: sh.material ?? 'concrete' })];
      },
    });
  }
  for (const c of input.crossings ?? []) {
    if (c.kind !== 'over' || c.back !== undefined) continue;
    const r = c.span + c.halfWidth + 2;
    items.push({
      kind: 'deck', minX: c.at[0] - r, maxX: c.at[0] + r, minZ: c.at[1] - r, maxZ: c.at[1] + r,
      make: (pw) => {
        const d = deckMesh(c, input.high);
        return [pw.addTrimesh(d.vertices, d.indices, { kind: 'deck', material: 'asphalt' }, GROUPS.terrain)];
      },
    });
  }
  return items;
}

/** Builds every static collider at once (small scenes and tests; the town streams them with StaticStreamer). */
export function buildStaticScene(pw: PhysicsWorld, input: StaticSceneInput): StaticScene {
  const out: StaticScene = { buildings: [], props: [], decks: [] };
  for (const it of staticItems(input)) {
    const cs = it.make(pw);
    if (it.kind === 'building') out.buildings.push(...cs);
    else if (it.kind === 'prop') out.props.push(...cs);
    else out.decks.push(...cs);
  }
  return out;
}

/**
 * Static colliders streamed in square cells around the player. Rapier's
 * step time grows with every collider in the world (the whole town is about
 * 26 000, over a millisecond per step), while the body and the parkour
 * queries only ever touch what is within a few metres. An item is built
 * when any cell its footprint overlaps comes into range, and freed once
 * none of them is in range.
 */
export class StaticStreamer {
  private grid = new Map<string, number[]>();
  private live = new Map<number, { colliders: RAPIER.Collider[]; cells: number }>();
  private loaded = new Set<string>();
  /** Items built so far (profiling). */
  built = 0;

  constructor(private pw: PhysicsWorld, private items: readonly StaticItem[], readonly cell = 32, readonly rings = 3) {
    items.forEach((it, i) => {
      for (let cx = Math.floor(it.minX / cell); cx <= Math.floor(it.maxX / cell); cx++)
        for (let cz = Math.floor(it.minZ / cell); cz <= Math.floor(it.maxZ / cell); cz++) {
          const k = `${cx},${cz}`;
          const l = this.grid.get(k);
          if (l) l.push(i);
          else this.grid.set(k, [i]);
        }
    });
  }

  get loadedCells() {
    return this.loaded.size;
  }

  get liveItems() {
    return this.live.size;
  }

  private load(k: string) {
    if (this.loaded.has(k)) return false;
    this.loaded.add(k);
    for (const i of this.grid.get(k) ?? []) {
      const l = this.live.get(i);
      if (l) l.cells++;
      else {
        this.live.set(i, { colliders: this.items[i]!.make(this.pw), cells: 1 });
        this.built++;
      }
    }
    return true;
  }

  private unload(k: string) {
    if (!this.loaded.delete(k)) return;
    for (const i of this.grid.get(k) ?? []) {
      const l = this.live.get(i);
      if (!l) continue;
      if (--l.cells <= 0) {
        for (const c of l.colliders) this.pw.remove(c);
        this.live.delete(i);
      }
    }
  }

  /** The cells right around (x, z), now (a teleport, the first frame): the body never stands where nothing is built. */
  ensure(x: number, z: number) {
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    let any = false;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) any = this.load(`${cx + i},${cz + j}`) || any;
    if (any) this.pw.flush();
  }

  /** Keeps the rings loaded (at most `budget` new cells this call, nearest first) and frees cells out of range. */
  update(x: number, z: number, budget = 2) {
    this.ensure(x, z);
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    const r = this.rings;
    const want: [string, number][] = [];
    for (let i = -r; i <= r; i++)
      for (let j = -r; j <= r; j++) {
        const k = `${cx + i},${cz + j}`;
        if (!this.loaded.has(k)) want.push([k, i * i + j * j]);
      }
    want.sort((a, b) => a[1] - b[1]);
    for (let n = 0; n < Math.min(budget, want.length); n++) this.load(want[n]![0]);
    for (const k of [...this.loaded]) {
      const [ix, iz] = k.split(',').map(Number) as [number, number];
      if (Math.abs(ix - cx) > r + 1 || Math.abs(iz - cz) > r + 1) this.unload(k);
    }
  }
}

/**
 * The walking surface of a road bridge between its abutments (and a metre
 * past them, over the ramp ground, so there is no crack at the seam), as a
 * grid of triangles at the deck heights.
 */
export function deckMesh(c: Crossing, high: FloorFn): { vertices: Float32Array; indices: Uint32Array } {
  const s0 = -c.span - 1, s1 = c.span + 1;
  const w = wallOffset(c);
  const ns = Math.max(2, Math.ceil((s1 - s0) / 1)), nd = Math.max(2, Math.ceil((2 * w) / 1));
  const nx = -c.dir[1], nz = c.dir[0];
  const vertices = new Float32Array((ns + 1) * (nd + 1) * 3);
  let k = 0;
  for (let i = 0; i <= ns; i++)
    for (let j = 0; j <= nd; j++) {
      const s = s0 + ((s1 - s0) * i) / ns, d = -w + (2 * w * j) / nd;
      const x = c.at[0] + c.dir[0] * s + nx * d, z = c.at[1] + c.dir[1] * s + nz * d;
      vertices.set([x, high(x, z), z], k);
      k += 3;
    }
  const indices = new Uint32Array(ns * nd * 6);
  k = 0;
  for (let i = 0; i < ns; i++)
    for (let j = 0; j < nd; j++) {
      const a = i * (nd + 1) + j, b = a + 1, cc = a + nd + 1, dd = cc + 1;
      indices.set([a, cc, b, b, cc, dd], k);
      k += 6;
    }
  return { vertices, indices };
}

/** Is (x, z) on a bridge deck's footprint (for tests and debugging)? */
export function onDeck(c: Crossing, x: number, z: number) {
  const [s, d] = crossingLocal(c, [x, z]);
  return Math.abs(s) < c.span && Math.abs(d) <= wallOffset(c);
}
