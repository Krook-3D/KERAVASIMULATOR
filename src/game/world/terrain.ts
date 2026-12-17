import { pointInPolygon } from './collision';
import { landformHeight, landformsFor } from './landforms';
import type { WorldXZ } from './projection';
import { toLocal, type StationLayout } from './station';
import { findSavioStation } from './savio';
import { crossingLift, crossingLocal, crossingReach, findCrossings, findFeeders, underBridge, walkLift, wallOffset, type Crossing } from './crossings';
import { ROAD_WIDTH, worldBounds, type Area, type Bounds, type ElevationGrid, type Road, type WorldData } from './worldData';

/**
 * Terrain heightfield in world metres (y = 0 at the station).
 *
 * Source: the real elevation grid written by scripts/fetch-osm.mjs when
 * available, otherwise procedural landforms: a flat town centre, the
 * Keravanjoki valley, and rolling forested hills rising towards Talma in the
 * north-east. On top of that, the ground is shaped for the town: roads and
 * rails get a level bed, the station area is flat, and rivers and ponds are
 * carved in.
 *
 * Heights are stored on a regular grid and sampled with the same triangle
 * split the mesh uses, so things placed with heightAt() sit exactly on the
 * rendered ground.
 */
export class Terrain {
  /** Final ground (with rivers and ponds carved in). */
  readonly h: Float32Array;
  /** Ground before carving water: roads use it so they bridge over rivers. */
  readonly surface: Float32Array;
  /** Ground for the rails: no road ramps or underpass cuts, so rails cross over underpasses. */
  readonly rail: Float32Array;
  /** Road–rail crossings (bridges, underpasses, roads ending at the station yard). */
  crossings: Crossing[] = [];

  constructor(
    readonly minX: number,
    readonly minZ: number,
    readonly step: number,
    readonly cols: number,
    readonly rows: number,
    h: Float32Array,
    surface: Float32Array,
    /** Water surface height per world.water entry. */
    readonly waterLevels: number[],
    readonly bounds: Bounds,
    rail?: Float32Array,
  ) {
    this.h = h;
    this.surface = surface;
    this.rail = rail ?? surface;
  }

  get maxX() {
    return this.minX + (this.cols - 1) * this.step;
  }
  get maxZ() {
    return this.minZ + (this.rows - 1) * this.step;
  }

  private sample(arr: Float32Array, x: number, z: number): number {
    const fx0 = (x - this.minX) / this.step;
    const fz0 = (z - this.minZ) / this.step;
    const ix = Math.max(0, Math.min(this.cols - 2, Math.floor(fx0)));
    const iz = Math.max(0, Math.min(this.rows - 2, Math.floor(fz0)));
    const fx = Math.max(0, Math.min(1, fx0 - ix));
    const fz = Math.max(0, Math.min(1, fz0 - iz));
    const i = iz * this.cols + ix;
    const h00 = arr[i]!, h10 = arr[i + 1]!, h01 = arr[i + this.cols]!, h11 = arr[i + this.cols + 1]!;
    // Same diagonal (00 → 11) as buildTerrainGeometry.
    return fx > fz ? h00 + (h10 - h00) * fx + (h11 - h10) * fz : h00 + (h11 - h01) * fx + (h01 - h00) * fz;
  }

  heightAt(x: number, z: number): number {
    return this.sample(this.h, x, z);
  }

  /**
   * Height for road surfaces and walking (ignores river carving, so roads
   * bridge water). Bridge ramps and underpasses are worked out exactly from
   * the crossing, not from the coarse grid, so roads stay flat across.
   */
  surfaceAt(x: number, z: number): number {
    if (!this.crossings.length) return this.sample(this.surface, x, z);
    const g0 = this.sample(this.rail, x, z);
    // ramps up (bridges) and down (underpasses) from the old ground; overlapping ones merge smoothly
    let up: number | null = null, down: number | null = null;
    for (const c of this.crossings) {
      if (c.kind === 'end') continue;
      const r = c.span + c.ramp + crossingReach(c);
      if (Math.abs(x - c.at[0]) > r || Math.abs(z - c.at[1]) > r) continue;
      const l = walkLift(c, [x, z]);
      if (l === 0) continue;
      const t = g0 + (c.base + c.lift - g0) * (l / c.lift);
      if (c.kind === 'over') up = up === null ? t : smoothMax(up, t, BLEND);
      else down = down === null ? t : -smoothMax(-down, -t, BLEND);
    }
    const hit = up !== null || down !== null;
    let v = g0;
    if (up !== null) v = Math.max(v, up);
    if (down !== null) v = Math.min(v, down);
    return hit ? v : this.sample(this.surface, x, z);
  }

  /**
   * Where feet go: the walking surface, but never below the ground mesh you
   * can see (the coarse grid can sit a little above the exact ramp profile
   * beside a bridge approach, and you would sink into it).
   */
  groundAt(x: number, z: number): number {
    return Math.max(this.surfaceAt(x, z), this.heightAt(x, z));
  }

  /** Height for rails (no road ramps or underpass cuts). */
  railAt(x: number, z: number): number {
    return this.sample(this.rail, x, z);
  }

  /** The road bridge whose deck is overhead at (x, z), if any (between its abutments, inside its parapets). */
  deckOver(x: number, z: number): Crossing | null {
    for (const c of this.crossings) {
      if (c.kind !== 'over' || c.back !== undefined) continue;
      if (Math.abs(x - c.at[0]) > c.span + c.halfWidth + 2 || Math.abs(z - c.at[1]) > c.span + c.halfWidth + 2) continue;
      const [s, d] = crossingLocal(c, [x, z]);
      if (Math.abs(s) < c.span && Math.abs(d) <= wallOffset(c)) return c;
    }
    return null;
  }

  /**
   * The ground under something at height y: like groundAt, but under a road
   * bridge, anything well below the deck stands on the ground beneath it
   * (the track bed) instead of being lifted onto the deck. Heights at one
   * (x, z) are layered there; everywhere else this is groundAt.
   */
  groundBelow(x: number, z: number, y: number): number {
    const g = this.groundAt(x, z);
    const c = this.deckOver(x, z);
    if (!c) return g;
    return y < g - DECK_CLEARANCE ? this.railAt(x, z) : g;
  }
}

/** How far below a bridge deck you must be to count as underneath it (deck thickness plus some headroom). */
export const DECK_CLEARANCE = 2;

/**
 * Where two ramps or embankments overlap (a side street joining a bridge
 * approach, two side streets close together) the surface is the higher of
 * them. A hard max leaves a crease along the seam; every road ribbon draped
 * over it then cuts the crease with its own straight edges, so overlapping
 * layers (asphalt, base pavement, paths) poke through each other there.
 * A polynomial smooth max rounds the seam over about BLEND metres of height.
 */
const BLEND = 0.6;
export function smoothMax(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + (h * h * k) / 4;
}

// ------------------------------------------------------------ noise

function hash(ix: number, iz: number): number {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function vnoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x: number, z: number, octaves = 4): number {
  let sum = 0, amp = 0.5, f = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += (vnoise(x * f + o * 17.3, z * f - o * 9.1) * 2 - 1) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Procedural Kerava-ish landforms (metres, before shaping). */
export function proceduralHeight(x: number, z: number): number {
  // Distance "towards Talma" (east-north-east of the station).
  const talma = x * 0.8 - z * 0.6;
  const hilly = smooth(250, 1700, talma);
  const rolling = fbm(x * 0.0024, z * 0.0024) * (4 + 20 * hilly);
  const detail = fbm(x * 0.011, z * 0.011, 3) * (0.8 + 2.5 * hilly);
  // A broad ridge with a ski-hill-like top near the north-east edge.
  const rx = x - 1750, rz = z + 1150;
  const ridge = 34 * Math.exp(-(rx * rx + rz * rz) / (2 * 420 * 420));
  // Keravanjoki valley along the west side of town: a few metres lower.
  const valley = -5 * smooth(-150, -450, x);
  return rolling + detail + ridge + valley + hilly * 6;
}

/** Catmull-Rom weights: a smooth curve through the samples (no flat spots at grid points). */
const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
  p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));

/** Real elevation (40 m grid) with bicubic interpolation, so slopes run smoothly between samples. */
export function sampleGrid(g: ElevationGrid, x: number, z: number): number {
  const fx = Math.max(0, Math.min(g.cols - 1.001, (x - g.minX) / g.step));
  const fz = Math.max(0, Math.min(g.rows - 1.001, (z - g.minZ) / g.step));
  const ix = Math.floor(fx), iz = Math.floor(fz);
  const tx = fx - ix, tz = fz - iz;
  const at = (c: number, r: number) => g.heights[Math.max(0, Math.min(g.rows - 1, r)) * g.cols + Math.max(0, Math.min(g.cols - 1, c))] ?? 0;
  const row = (r: number) => cr(at(ix - 1, r), at(ix, r), at(ix + 1, r), at(ix + 2, r), tx);
  return cr(row(iz - 1), row(iz), row(iz + 1), row(iz + 2), tz);
}

/**
 * Small natural relief the 40 m elevation data can't show: gentle hummocks
 * everywhere outside the built-up centre, and knobbly, rockier ground in the
 * forests (Finnish moraine). Roads and the station are levelled afterwards.
 */
export function microRelief(x: number, z: number, forest: number, urban: number): number {
  const hummock = fbm(x * 0.018 + 41, z * 0.018 - 7, 3) * 0.9 + fbm(x * 0.06, z * 0.06, 2) * 0.3;
  const knobs = Math.max(0, fbm(x * 0.035 - 13, z * 0.035 + 5, 3)) * 2.6 + fbm(x * 0.13, z * 0.13, 2) * 0.35;
  return (hummock * (1 - forest) + (hummock * 0.6 + knobs) * forest) * (1 - urban * 0.8);
}

// ------------------------------------------------------------ build

export const TERRAIN_STEP = 6;
/** Height of the railway embankment above the surrounding ground. */
const RAIL_BANK = 0.8;
const MARGIN = 260;

function densify(points: WorldXZ[], maxLen: number): WorldXZ[] {
  const out: WorldXZ[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i]!, [bx, bz] = points[i + 1]!;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / maxLen));
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  const last = points[points.length - 1];
  if (last) out.push(last);
  return out;
}

export { densify };

interface Grid {
  minX: number;
  minZ: number;
  cols: number;
  rows: number;
  step: number;
}

/** Calls fn for every grid node within `reach` of segment a-b with distance and segment parameter. */
function forNodesNearSegment(g: Grid, a: WorldXZ, b: WorldXZ, reach: number, fn: (i: number, d: number, t: number) => void) {
  const minX = Math.min(a[0], b[0]) - reach, maxX = Math.max(a[0], b[0]) + reach;
  const minZ = Math.min(a[1], b[1]) - reach, maxZ = Math.max(a[1], b[1]) + reach;
  const c0 = Math.max(0, Math.floor((minX - g.minX) / g.step)), c1 = Math.min(g.cols - 1, Math.ceil((maxX - g.minX) / g.step));
  const r0 = Math.max(0, Math.floor((minZ - g.minZ) / g.step)), r1 = Math.min(g.rows - 1, Math.ceil((maxZ - g.minZ) / g.step));
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz || 1;
  for (let r = r0; r <= r1; r++) {
    const z = g.minZ + r * g.step;
    for (let c = c0; c <= c1; c++) {
      const x = g.minX + c * g.step;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
      const d = Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t));
      if (d <= reach) fn(r * g.cols + c, d, t);
    }
  }
}

function forNodesInPolygon(g: Grid, poly: WorldXZ[], fn: (i: number) => void) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of poly) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const c0 = Math.max(0, Math.floor((minX - g.minX) / g.step)), c1 = Math.min(g.cols - 1, Math.ceil((maxX - g.minX) / g.step));
  const r0 = Math.max(0, Math.floor((minZ - g.minZ) / g.step)), r1 = Math.min(g.rows - 1, Math.ceil((maxZ - g.minZ) / g.step));
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++) if (pointInPolygon([g.minX + c * g.step, g.minZ + r * g.step], poly)) fn(r * g.cols + c);
}

/** Station-local rectangle that is kept perfectly flat at y = 0. */
const STATION_FLAT = { minX: -110, maxX: 110, minZ: -32, maxZ: 38 };

export function createTerrain(world: WorldData, layout: StationLayout | null): Terrain {
  const b = worldBounds(world);
  const step = TERRAIN_STEP;
  const minX = b.minX - MARGIN, minZ = b.minZ - MARGIN;
  const cols = Math.ceil((b.maxX + MARGIN - minX) / step) + 1;
  const rows = Math.ceil((b.maxZ + MARGIN - minZ) / step) + 1;
  const g: Grid = { minX, minZ, cols, rows, step };
  const n = cols * rows;
  const h = new Float32Array(n);

  const elev = world.elevation;
  const base = (x: number, z: number) => (elev ? sampleGrid(elev, x, z) : proceduralHeight(x, z));
  const origin = layout?.origin ?? [0, 0];
  const zero = base(origin[0], origin[1]);
  const forms = landformsFor(world);
  // land cover per node: forest (for relief) and how built-up it is (for keeping the centre flat)
  const forestW = new Float32Array(n);
  for (const f of world.forests ?? []) if (f.outline.length >= 3) forNodesInPolygon(g, f.outline, (k) => (forestW[k] = 1));
  const urbanW = new Float32Array(n);
  for (const bld of world.buildings) {
    const p = bld.footprint[0];
    if (!p) continue;
    const c = Math.round((p[0] - minX) / step), r = Math.round((p[1] - minZ) / step);
    for (let dr = -4; dr <= 4; dr++)
      for (let dc = -4; dc <= 4; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
        const k = rr * cols + cc;
        urbanW[k] = Math.min(1, urbanW[k]! + 0.12 * (1 - Math.hypot(dr, dc) / 6));
      }
  }
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = minX + c * step, z = minZ + r * step;
      // Fade to the station level beyond the playable area so the far plane meets it.
      const out = Math.max(b.minX - x, x - b.maxX, b.minZ - z, z - b.maxZ, 0);
      const fade = 1 - smooth(MARGIN * 0.35, MARGIN * 0.9, out);
      const b0 = base(x, z) - zero;
      const k = r * cols + c;
      h[k] = (b0 + landformHeight(forms, x, z, b0) + microRelief(x, z, forestW[k]!, urbanW[k]!)) * fade;
    }

  // Level beds for roads and rails, following the smoothed centre line.
  const flatW = new Float32Array(n);
  const flatH = new Float32Array(n);
  const roadHeight = (p: WorldXZ) => {
    // average a few samples so a road does not copy every bump
    let s = 0;
    for (const [ox, oz] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]] as const) s += sampleHeights(h, g, p[0] + ox, p[1] + oz);
    return s / 5;
  };
  for (const road of world.roads) {
    if (road.kind === 'river') continue;
    const half = ROAD_WIDTH[road.kind] / 2 + (road.kind === 'major' || road.kind === 'street' ? 2.4 : 0.6);
    const pts = densify(road.points, 12);
    const hs = pts.map(roadHeight);
    for (let i = 0; i < pts.length - 1; i++) {
      const ha = hs[i]!, hb = hs[i + 1]!;
      forNodesNearSegment(g, pts[i]!, pts[i + 1]!, half + 9, (k, d, t) => {
        const w = 1 - smooth(half + 1, half + 9, d);
        if (w > flatW[k]!) {
          flatW[k] = w;
          flatH[k] = ha + (hb - ha) * t;
        }
      });
    }
  }
  for (let k = 0; k < n; k++) if (flatW[k]! > 0) h[k] = h[k]! + (flatH[k]! - h[k]!) * flatW[k]!;

  // The railway runs on a low embankment with sloping shoulders, like real track.
  const bank = new Float32Array(n);
  for (const road of world.roads) {
    if (road.kind !== 'rail') continue;
    const half = ROAD_WIDTH.rail / 2;
    const pts = densify(road.points, 12);
    for (let i = 0; i < pts.length - 1; i++)
      forNodesNearSegment(g, pts[i]!, pts[i + 1]!, half + 8, (k, d) => {
        bank[k] = Math.max(bank[k]!, RAIL_BANK * (1 - smooth(half + 0.5, half + 8, d)));
      });
  }
  for (let k = 0; k < n; k++) h[k] = h[k]! + bank[k]!;

  // The station sits on a flat yard at y = 0.
  if (layout) {
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const k = r * cols + c;
        const [lx, lz] = toLocal(layout, [minX + c * step, minZ + r * step]);
        const dx = Math.max(STATION_FLAT.minX - lx, lx - STATION_FLAT.maxX, 0);
        const dz = Math.max(STATION_FLAT.minZ - lz, lz - STATION_FLAT.maxZ, 0);
        const w = 1 - smooth(0, 45, Math.hypot(dx, dz));
        if (w > 0) h[k] = h[k]! * (1 - w);
      }
  }

  // Road–rail crossings: ramps up to bridges and down into underpasses. The
  // rails keep their own height, so they cross over the underpass cut; under a
  // road bridge the ground stays at rail level and the road deck spans it.
  const rail = h.slice();
  const yardPad = 30;
  // Savio platform: about 120 m along the track either way from its centre
  const savio = findSavioStation(world);
  const nearSavio = (p: WorldXZ) => {
    const v: WorldXZ = [p[0] - savio.centre[0], p[1] - savio.centre[1]];
    return Math.abs(v[0] * savio.dir[0] + v[1] * savio.dir[1]) < 90 && Math.abs(v[0] * savio.side[0] + v[1] * savio.side[1]) < 40;
  };
  const crossings = findCrossings(world, {
    inYard: (p) => {
      if (nearSavio(p)) return true;
      if (!layout) return false;
      const [lx, lz] = toLocal(layout, p);
      return lx > STATION_FLAT.minX - yardPad && lx < STATION_FLAT.maxX + yardPad && lz > STATION_FLAT.minZ - yardPad && lz < STATION_FLAT.maxZ + yardPad;
    },
  });
  const walk = h.slice();
  for (const c of crossings) {
    if (c.kind === 'end') continue;
    // the deck/road level follows the ground at the tracks
    c.base = sampleHeights(rail, g, c.at[0], c.at[1]);
  }
  crossings.push(...findFeeders(world, crossings));
  for (const c of crossings) {
    if (c.kind === 'end') continue;
    const reach = crossingReach(c);
    const a: WorldXZ = c.back !== undefined ? [c.at[0] - c.dir[0] * c.back, c.at[1] - c.dir[1] * c.back] : [c.at[0] - c.dir[0] * (c.span + c.ramp), c.at[1] - c.dir[1] * (c.span + c.ramp)];
    const e: WorldXZ = [c.at[0] + c.dir[0] * (c.span + c.ramp), c.at[1] + c.dir[1] * (c.span + c.ramp)];
    const base = c.base;
    forNodesNearSegment(g, a, e, reach, (k) => {
      const p: WorldXZ = [minX + (k % cols) * step, minZ + Math.floor(k / cols) * step];
      const l = crossingLift(c, p, true);
      if (l === 0) return;
      // ramp from the local ground towards base + lift
      const target = base + c.lift;
      const w = l / c.lift;
      const v = rail[k]! + (target - rail[k]!) * w;
      // The walking grid only gets the embankments beside a ramp: the road
      // itself, the cut of an underpass (you walk on top of its walls) and the
      // deck (you stay down by the tracks beside it) are exact in surfaceAt.
      if (c.kind === 'over') {
        if (!underBridge(c, p)) {
          walk[k] = Math.max(walk[k]!, v);
          h[k] = Math.max(h[k]!, v);
        }
      } else {
        h[k] = Math.min(h[k]!, v);
      }
    });
  }

  const surface = walk;

  // Rivers: a channel ~1.8 m deep with sloping banks.
  for (const road of world.roads) {
    if (road.kind !== 'river') continue;
    const half = ROAD_WIDTH.river / 2;
    const pts = densify(road.points, 10);
    for (let i = 0; i < pts.length - 1; i++)
      forNodesNearSegment(g, pts[i]!, pts[i + 1]!, half + 6, (k, d) => {
        const depth = 1.8 * (1 - smooth(half, half + 6, d));
        h[k] = Math.min(h[k]!, surface[k]! - depth);
      });
  }

  // Ponds and lakes: a flat water level a little under the lowest shore point.
  const waterLevels = world.water.map((a: Area) => {
    if (a.outline.length < 3) return 0;
    let level = Infinity;
    for (const p of densify([...a.outline, a.outline[0]!], 8)) level = Math.min(level, sampleHeights(surface, g, p[0], p[1]));
    level -= 0.3;
    forNodesInPolygon(g, a.outline, (k) => {
      h[k] = Math.min(h[k]!, level - 1.4);
    });
    return level;
  });

  const t = new Terrain(minX, minZ, step, cols, rows, h, surface, waterLevels, b, rail);
  t.crossings = crossings;
  bedRoads(t, world, g);
  return t;
}

/** Depth of the road bed: the ground mesh stays this far under the pavement. */
export const ROAD_BED = 0.12;

/**
 * The road surface is exact (surfaceAt follows the ramp curves analytically),
 * but the ground mesh is a 6 m grid of flat triangles. Where the two meet at
 * the same height, the grid's straight chords cut through the curved road
 * (grass and dirt poking up through the asphalt at the foot of every ramp)
 * and flicker against it where they coincide. Every grid node under a road
 * or path is kept a road bed's depth below the road surface there, so the
 * pavement is always the top surface and the mesh never fights it.
 */
function bedRoads(t: Terrain, world: WorldData, g: Grid) {
  const h = t.h;
  // mark the nodes under roads first (segments overlap), then bed each node once
  const under = new Uint8Array(h.length);
  for (const road of world.roads) {
    if (road.kind === 'river' || road.kind === 'rail') continue;
    const half = ROAD_WIDTH[road.kind] / 2 + (road.kind === 'major' || road.kind === 'street' ? 2.4 : 0.6);
    // a narrow path can fall between grid nodes: reach the nearest ones whatever the width
    const reach = Math.max(half + 0.5, g.step * 0.75);
    for (let i = 0; i < road.points.length - 1; i++) forNodesNearSegment(g, road.points[i]!, road.points[i + 1]!, reach, (k) => (under[k] = 1));
  }
  const r = g.step / 2;
  const plain = !t.crossings.length;
  for (let k = 0; k < h.length; k++) {
    if (!under[k]) continue;
    const x = g.minX + (k % g.cols) * g.step, z = g.minZ + Math.floor(k / g.cols) * g.step;
    // under a bridge deck the ground stays down at the tracks
    if (!plain && t.deckOver(x, z)) continue;
    // the lowest road surface around the node: the flat triangles spanning it then stay under a curved ramp too
    const top = Math.min(t.surfaceAt(x, z), t.surfaceAt(x + r, z), t.surfaceAt(x - r, z), t.surfaceAt(x, z + r), t.surfaceAt(x, z - r)) - ROAD_BED;
    if (h[k]! > top) h[k] = top;
  }
}

function sampleHeights(arr: Float32Array, g: Grid, x: number, z: number): number {
  const c = Math.max(0, Math.min(g.cols - 1, Math.round((x - g.minX) / g.step)));
  const r = Math.max(0, Math.min(g.rows - 1, Math.round((z - g.minZ) / g.step)));
  return arr[r * g.cols + c]!;
}

export type { Road };
