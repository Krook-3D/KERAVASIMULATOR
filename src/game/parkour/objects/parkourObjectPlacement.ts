import type { WorldXZ } from '../../world/projection';
import { createRng } from '../../world/random';
import { ROAD_WIDTH, type Road, type RoadKind, type WorldData } from '../../world/worldData';
import { objectShape, type ParkourObjectKind } from './parkourObjectDefinitions';
import { toWorldXZ, type PlacedObject } from './parkourObjectGeometry';
import type { Zone } from './parkourZones';

/**
 * Deterministic placement of parkour objects over the whole map. Zones get a
 * dense, themed set; elsewhere objects go where the place calls for them:
 * rails along sloping footpaths, barriers and bollards at car parks,
 * planters and benches in front of shops, pallets, containers and docks at
 * industrial buildings, bars and walls at schools, walls and benches in
 * parks. Every spot is checked against the map: no object on a road or a
 * footpath, inside or against a building's door side, in the station, on the
 * tracks, in water, or in the places the game keeps free (the tori, plots,
 * quarries, bus stops, doors). The same map and seed always give the same
 * objects.
 */
export interface PlacementInput {
  world: WorldData;
  zones: readonly Zone[];
  /** Ground height to stand on (terrain + decks). */
  ground: (x: number, z: number) => number;
  /** Is a body of `clearance` at p inside or touching a building? */
  building: (p: WorldXZ, clearance: number) => boolean;
  /** Places kept free (station, tracks, water, tori, plots, quarries, yard, crossings…). */
  excluded: (p: WorldXZ) => boolean;
  /** Spots to keep a ring around (doors, bus stops, spawn): no object within r. */
  keepClear?: readonly { at: WorldXZ; r: number }[];
  seed?: number;
  /** Most objects outside zones. */
  maxContext?: number;
  /** Filled in with why candidates were turned down (debugging, tuning). */
  stats?: Record<string, number>;
}

const CELL = 32;

interface Seg {
  a: WorldXZ;
  b: WorldXZ;
  kind: RoadKind;
  half: number;
}

/** Roads and paths in a grid, for "how far is the nearest one, which way does it run". */
export class RoadNet {
  private cells = new Map<string, Seg[]>();
  constructor(roads: readonly Road[]) {
    for (const r of roads) {
      if (r.kind === 'rail' || r.kind === 'river') continue;
      const half = ROAD_WIDTH[r.kind] / 2;
      for (let i = 0; i < r.points.length - 1; i++) {
        const a = r.points[i]!, b = r.points[i + 1]!;
        const seg: Seg = { a, b, kind: r.kind, half };
        const m = half + 20;
        for (let cx = Math.floor((Math.min(a[0], b[0]) - m) / CELL); cx <= Math.floor((Math.max(a[0], b[0]) + m) / CELL); cx++)
          for (let cz = Math.floor((Math.min(a[1], b[1]) - m) / CELL); cz <= Math.floor((Math.max(a[1], b[1]) + m) / CELL); cz++) {
            const k = `${cx},${cz}`;
            const l = this.cells.get(k);
            if (l) l.push(seg);
            else this.cells.set(k, [seg]);
          }
      }
    }
  }
  /** Distance from p to the edge of the nearest road of `kinds` (negative = on it), and its direction. */
  nearest(p: WorldXZ, kinds?: readonly RoadKind[]): { edge: number; dir: WorldXZ; kind: RoadKind } | null {
    const l = this.cells.get(`${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`);
    if (!l) return null;
    let best: { edge: number; dir: WorldXZ; kind: RoadKind } | null = null;
    for (const s of l) {
      if (kinds && !kinds.includes(s.kind)) continue;
      const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1];
      const len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dz) / len2)) : 0;
      const d = Math.hypot(p[0] - s.a[0] - dx * t, p[1] - s.a[1] - dz * t) - s.half;
      if (!best || d < best.edge) {
        const len = Math.sqrt(len2) || 1;
        best = { edge: d, dir: [dx / len, dz / len], kind: s.kind };
      }
    }
    return best;
  }
}

/** three.js yaw that turns local +x along (ux, uz). */
export const yawAlong = (ux: number, uz: number) => Math.atan2(-uz, ux);

/** Room kept around roads (m past the edge): a car's door, a kerb, someone walking. */
const ROAD_GAP = 1.2;
const PATH_GAP = 0.4;
/** Free run between neighbouring objects (m). */
const SPACING = 2.2;

type Candidate = { kind: ParkourObjectKind; v: number; x: number; z: number; yaw: number };

export class Placer {
  readonly objects: PlacedObject[] = [];
  readonly roads: RoadNet;
  private grid = new Map<string, number[]>();
  readonly rejected: Record<string, number> = {};
  constructor(private input: PlacementInput) {
    this.roads = new RoadNet(input.world.roads);
  }

  private reject(why: string) {
    this.rejected[why] = (this.rejected[why] ?? 0) + 1;
    return false;
  }

  /** Is the candidate's footprint (plus a margin) clear of everything it must not block? */
  check(c: Candidate, opts: { flat?: number; wallSide?: boolean } = {}): boolean {
    const { half } = objectShape(c.kind, c.v);
    const m = 0.6;
    const pts: WorldXZ[] = [];
    for (const fx of [-1, -0.5, 0, 0.5, 1])
      for (const fz of [-1, 0, 1]) {
        // a dock stands against its wall: only its outer side is checked against buildings
        pts.push(toWorldXZ(c, fx * (half[0] + m), fz * (half[1] + m)));
      }
    let lo = Infinity, hi = -Infinity;
    for (const p of pts) {
      if (this.input.excluded(p)) return this.reject('excluded');
      const r = this.roads.nearest(p);
      if (r && r.edge < (r.kind === 'path' ? PATH_GAP : ROAD_GAP)) return this.reject('road');
      const g = this.input.ground(p[0], p[1]);
      lo = Math.min(lo, g);
      hi = Math.max(hi, g);
    }
    for (const fx of [-1, -0.5, 0, 0.5, 1])
      for (const fz of opts.wallSide ? [0.3, 1] : [-1, 0, 1]) {
        const p = toWorldXZ(c, fx * half[0], fz * half[1]);
        if (this.input.building(p, opts.wallSide ? 0.2 : 1.5)) return this.reject('building');
      }
    if (!(hi - lo <= (opts.flat ?? 0.4))) return this.reject('slope');
    for (const k of this.input.keepClear ?? []) if (Math.hypot(k.at[0] - c.x, k.at[1] - c.z) < k.r + Math.hypot(half[0], half[1])) return this.reject('keepClear');
    // spacing: bounding circles a run apart
    const r = Math.hypot(half[0], half[1]);
    for (const id of this.near(c.x, c.z)) {
      const o = this.objects[id]!;
      const oh = objectShape(o.kind, o.v).half;
      if (Math.hypot(o.x - c.x, o.z - c.z) < r + Math.hypot(oh[0], oh[1]) + SPACING) return this.reject('spacing');
    }
    return true;
  }

  private near(x: number, z: number): number[] {
    const out: number[] = [];
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(this.grid.get(`${cx + i},${cz + j}`) ?? []));
    return out;
  }

  add(c: Candidate, zone?: Zone): PlacedObject {
    const o: PlacedObject = { id: this.objects.length, kind: c.kind, v: c.v, x: c.x, z: c.z, yaw: c.yaw, ground: this.input.ground(c.x, c.z), zone: zone?.id };
    this.objects.push(o);
    const k = `${Math.floor(c.x / CELL)},${Math.floor(c.z / CELL)}`;
    const l = this.grid.get(k);
    if (l) l.push(o.id);
    else this.grid.set(k, [o.id]);
    return o;
  }

  /** Lined up with the nearest road or path within 18 m, else turned by a seeded multiple of 15°. */
  yawAt(p: WorldXZ, rng: () => number): number {
    const r = this.roads.nearest(p);
    if (r && r.edge < 18) return yawAlong(r.dir[0], r.dir[1]) + (rng() < 0.25 ? Math.PI / 2 : 0);
    return Math.round(rng() * 24) * (Math.PI / 12);
  }
}

function pickKind(mix: Partial<Record<ParkourObjectKind, number>>, u: number): ParkourObjectKind {
  const entries = Object.entries(mix) as [ParkourObjectKind, number][];
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let t = u * total;
  for (const [k, w] of entries) {
    t -= w;
    if (t <= 0) return k;
  }
  return entries[entries.length - 1]![0];
}

const centroid = (f: readonly WorldXZ[]): WorldXZ => {
  let x = 0, z = 0;
  for (const p of f) {
    x += p[0];
    z += p[1];
  }
  return [x / f.length, z / f.length];
};
const signedArea = (f: readonly WorldXZ[]) => {
  let a = 0;
  for (let i = 0; i < f.length; i++) {
    const p = f[i]!, q = f[(i + 1) % f.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
};
function inPoly(poly: readonly WorldXZ[], [x, z]: WorldXZ): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!, [xj, zj] = poly[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Kinds that go in front of a building of each OSM kind, and how far out from the wall (m). */
const FACADE: Record<string, { kinds: Partial<Record<ParkourObjectKind, number>>; gap: number; tries: number; chance: number }> = {
  parking: { kinds: { barrier: 2, bollards: 2 }, gap: 3, tries: 3, chance: 1 },
  carport: { kinds: { barrier: 1, bollards: 1 }, gap: 3, tries: 1, chance: 0.4 },
  garages: { kinds: { barrier: 1, bollards: 1, lowWall: 1 }, gap: 3, tries: 1, chance: 0.5 },
  retail: { kinds: { planter: 2, bench: 2, bikeRack: 2, lowWall: 1, plinth: 1 }, gap: 4, tries: 3, chance: 1 },
  commercial: { kinds: { planter: 1, bench: 1, bikeRack: 1 }, gap: 4, tries: 2, chance: 1 },
  industrial: { kinds: { pallets: 3, container: 2, dock: 2, scaffold: 1, barrier: 1 }, gap: 3, tries: 3, chance: 1 },
  warehouse: { kinds: { pallets: 2, container: 2, dock: 2 }, gap: 3, tries: 3, chance: 1 },
  school: { kinds: { barFrame: 2, rail: 1, lowWall: 2, bikeRack: 2, bench: 1 }, gap: 6, tries: 4, chance: 1 },
  kindergarten: { kinds: { lowWall: 1, bench: 1 }, gap: 5, tries: 1, chance: 0.6 },
  apartments: { kinds: { bikeRack: 2, bench: 1, lowWall: 2, planter: 1 }, gap: 4, tries: 2, chance: 0.6 },
  residential: { kinds: { lowWall: 2, bikeRack: 1, bench: 1 }, gap: 4, tries: 1, chance: 0.15 },
  train_station: { kinds: { rail: 2, bollards: 1, bikeRack: 2 }, gap: 4, tries: 4, chance: 1 },
  sports_centre: { kinds: { barFrame: 2, lowWall: 1, steps: 1, bench: 1 }, gap: 5, tries: 4, chance: 1 },
  church: { kinds: { lowWall: 2, steps: 1, bench: 1 }, gap: 6, tries: 2, chance: 1 },
  public: { kinds: { planter: 1, bench: 1, lowWall: 1, steps: 1 }, gap: 5, tries: 2, chance: 1 },
  civic: { kinds: { planter: 1, plinth: 1, steps: 1, lowWall: 1 }, gap: 5, tries: 2, chance: 1 },
  construction: { kinds: { scaffold: 3, pallets: 2, barrier: 1 }, gap: 2.5, tries: 3, chance: 1 },
};

export function placeParkourObjects(input: PlacementInput): PlacedObject[] {
  const placer = new Placer(input);
  const rng = createRng(input.seed ?? 7130);

  // 1. zones: dense themed sets in a disc, more tries than objects so tight spots still fill
  for (const zone of input.zones) {
    let placed = 0;
    for (let tries = 0; tries < zone.count * 30 && placed < zone.count; tries++) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * zone.radius;
      const p: WorldXZ = [zone.at[0] + Math.sin(a) * r, zone.at[1] + Math.cos(a) * r];
      const kind = pickKind(zone.mix, rng());
      const c = { kind, v: rng(), x: p[0], z: p[1], yaw: placer.yawAt(p, rng) };
      if (placer.check(c, { flat: kind === 'rail' ? 0.6 : 0.4 })) {
        placer.add(c, zone);
        placed++;
      }
    }
  }

  // 2. context over the whole map, capped
  const max = input.maxContext ?? 700;
  const start = placer.objects.length;
  const full = () => placer.objects.length - start >= max;
  const inZone = (p: WorldXZ) => input.zones.some((z) => Math.hypot(z.at[0] - p[0], z.at[1] - p[1]) < z.radius);

  // 2a. buildings: things in front of their walls, facing out
  const buildings = [...input.world.buildings].map((b, i) => ({ b, i, h: (i * 2654435761) % 1000 })).sort((p, q) => p.h - q.h);
  for (const { b } of buildings) {
    if (full()) break;
    const spec = b.kind ? FACADE[b.kind] : undefined;
    if (!spec || rng() > spec.chance) continue;
    const f = b.footprint;
    if (f.length < 3 || inZone(centroid(f))) continue;
    const ccw = signedArea(f) > 0;
    for (let t = 0; t < spec.tries && !full(); t++) {
      const i = Math.floor(rng() * f.length);
      const a = f[i]!, q = f[(i + 1) % f.length]!;
      const len = Math.hypot(q[0] - a[0], q[1] - a[1]);
      if (len < 5) continue;
      const ux = (q[0] - a[0]) / len, uz = (q[1] - a[1]) / len;
      // outward normal: right of the edge for a counter-clockwise ring (x right, z down the screen)
      const nx = ccw ? uz : -uz, nz = ccw ? -ux : ux;
      const kind = pickKind(spec.kinds, rng());
      const v = rng();
      const { half } = objectShape(kind, v);
      // never longer than most of the wall, so a door on it stays reachable
      if (half[0] * 2 > len * 0.6) continue;
      const s = 0.25 + rng() * 0.5;
      const dock = kind === 'dock';
      const out = dock ? half[1] + 0.05 : spec.gap + half[1];
      const x = a[0] + ux * len * s + nx * out, z = a[1] + uz * len * s + nz * out;
      // local -z faces the wall (docks: the step side is away from it)
      const yaw = yawAlong(ux, uz);
      const c = { kind, v, x, z, yaw: ((): number => {
        // make local +z point outward: local z in world is (sin yaw, cos yaw)
        const lz = [Math.sin(yaw), Math.cos(yaw)];
        return lz[0]! * nx + lz[1]! * nz >= 0 ? yaw : yaw + Math.PI;
      })() };
      if (placer.check(c, { wallSide: dock, flat: 0.4 })) placer.add(c);
    }
  }

  // 2b. rails along sloping footpaths (where stairs and ramps would have handrails)
  let rails = 0;
  for (const road of input.world.roads) {
    if (road.kind !== 'path' || full() || rails >= 220) continue;
    for (let i = 0; i < road.points.length - 1 && rails < 220; i++) {
      const a = road.points[i]!, b = road.points[i + 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 6) continue;
      const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
      for (let t = 3 + rng() * 10; t < len - 3; t += 22 + rng() * 16) {
        const cx = a[0] + ux * t, cz = a[1] + uz * t;
        const grade = Math.abs(input.ground(cx + ux * 2, cz + uz * 2) - input.ground(cx - ux * 2, cz - uz * 2)) / 4;
        if (grade < 0.04 || grade > 0.25) continue;
        const side = rng() < 0.5 ? 1 : -1;
        const off = ROAD_WIDTH.path / 2 + PATH_GAP + 0.15;
        const c = { kind: 'rail' as const, v: rng() * 0.75, x: cx - uz * off * side, z: cz + ux * off * side, yaw: yawAlong(ux, uz) };
        if (inZone([c.x, c.z])) continue;
        if (placer.check(c, { flat: 0.7 })) {
          placer.add(c);
          rails++;
        }
      }
    }
  }

  // 2c. parks: benches, walls and steps inside the outline
  for (const park of input.world.parks) {
    if (full()) break;
    const f = park.outline;
    if (f.length < 3) continue;
    const area = Math.abs(signedArea(f));
    const c0 = centroid(f);
    if (area < 1500 || inZone(c0)) continue;
    const n = Math.min(6, Math.floor(area / 2500));
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of f) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    let put = 0;
    for (let t = 0; t < n * 8 && put < n && !full(); t++) {
      const p: WorldXZ = [minX + rng() * (maxX - minX), minZ + rng() * (maxZ - minZ)];
      if (!inPoly(f, p)) continue;
      const kind = pickKind({ bench: 3, lowWall: 2, steps: 1, planter: 1, plinth: 1 }, rng());
      const c = { kind, v: rng(), x: p[0], z: p[1], yaw: placer.yawAt(p, rng) };
      if (placer.check(c)) {
        placer.add(c);
        put++;
      }
    }
  }
  if (input.stats) Object.assign(input.stats, placer.rejected, { zones: start, context: placer.objects.length - start });
  return placer.objects;
}
