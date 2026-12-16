import type { WorldXZ } from './projection';
import { ROAD_WIDTH, type Road, type RoadKind, type WorldData } from './worldData';

/**
 * Where roads meet the railway. Nothing crosses the tracks at grade: a road
 * either goes over on a bridge, under through an underpass (the rails cross
 * on a short rail bridge), or, right at the station yard, stops before the
 * tracks. OSM `bridge` / `tunnel` tags decide when the data has them;
 * otherwise main roads go over and smaller streets and paths go under.
 */
export type CrossingKind = 'over' | 'under' | 'end';

export interface Crossing {
  kind: CrossingKind;
  /** Where the road centre line meets the middle of the tracks. */
  at: WorldXZ;
  /** Unit direction of the road. */
  dir: WorldXZ;
  /** Unit direction of the railway. */
  railDir: WorldXZ;
  /** Half the road's width incl. sidewalks. */
  halfWidth: number;
  /** Half the span along the road that the tracks take (all parallel tracks plus a margin). */
  span: number;
  /** Ramp length on each side. */
  ramp: number;
  /** Height change at the crossing (+ over, − under, 0 for an end). */
  lift: number;
  road: RoadKind;
  /** Ground height at the tracks (set by the terrain); the road sits at base + lift there. */
  base: number;
  /** The kind came from OSM bridge/tunnel tags (not guessed from the road class). */
  tagged?: boolean;
  /**
   * A side street joining a bridge ramp (or underpass ramp) part way up: it
   * ramps from the main road's height at the junction (`at`, s = 0) down to
   * its own ground along +dir; behind the junction (s < 0) it is flat for
   * `back` metres, across the main road, and nothing beyond.
   */
  back?: number;
  /** For a side street (`back` set): the crossing whose ramp it joins. Its road stays authoritative inside its own width. */
  host?: Crossing;
  /** For a main crossing: the side streets joining its ramps. */
  feeders?: Crossing[];
}

/** Road deck height above the rails on a bridge, and road depth in an underpass. */
export const BRIDGE_LIFT = 7.2;
export const UNDERPASS_DEPTH = -5.6;
const RAMP_OVER = 85;
const RAMP_UNDER = 65;
/** Intersections closer than this along one road are one crossing (several parallel tracks). */
const CLUSTER = 40;
const SIDEWALK = 2.4;

const sub = (a: WorldXZ, b: WorldXZ): WorldXZ => [a[0] - b[0], a[1] - b[1]];
const cross = (a: WorldXZ, b: WorldXZ) => a[0] * b[1] - a[1] * b[0];
const unit = (v: WorldXZ): WorldXZ => {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
};

/** Segment intersection: parameter t on a-b, or null. */
function intersect(a: WorldXZ, b: WorldXZ, c: WorldXZ, d: WorldXZ): number | null {
  const r = sub(b, a), s = sub(d, c);
  const den = cross(r, s);
  if (Math.abs(den) < 1e-9) return null;
  const q = sub(c, a);
  const t = cross(q, s) / den, u = cross(q, r) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

export interface CrossingOpts {
  /** True where a crossing would be inside the station yard (roads stop there). */
  inYard?: (p: WorldXZ) => boolean;
}

export function findCrossings(world: Pick<WorldData, 'roads'>, opts: CrossingOpts = {}): Crossing[] {
  const rails = world.roads.filter((r) => r.kind === 'rail');
  if (!rails.length) return [];
  const railSegs: { a: WorldXZ; b: WorldXZ; level?: Road['level'] }[] = [];
  for (const r of rails) for (let i = 0; i < r.points.length - 1; i++) railSegs.push({ a: r.points[i]!, b: r.points[i + 1]!, level: r.level });

  const out: Crossing[] = [];
  for (const road of world.roads) {
    if (road.kind === 'rail' || road.kind === 'river') continue;
    // all hits along this road, by distance along it
    const hits: { s: number; at: WorldXZ; dir: WorldXZ; railDir: WorldXZ; railLevel?: Road['level'] }[] = [];
    let s0 = 0;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i]!, b = road.points[i + 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (const rs of railSegs) {
        const t = intersect(a, b, rs.a, rs.b);
        if (t === null) continue;
        hits.push({ s: s0 + t * len, at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir: unit(sub(b, a)), railDir: unit(sub(rs.b, rs.a)), railLevel: rs.level });
      }
      s0 += len;
    }
    hits.sort((p, q) => p.s - q.s);
    for (let i = 0; i < hits.length; ) {
      let j = i;
      while (j + 1 < hits.length && hits[j + 1]!.s - hits[j]!.s < CLUSTER) j++;
      const first = hits[i]!, last = hits[j]!;
      const mid: WorldXZ = [(first.at[0] + last.at[0]) / 2, (first.at[1] + last.at[1]) / 2];
      const dir = unit(sub(last.at, first.at)[0] || sub(last.at, first.at)[1] ? sub(last.at, first.at) : first.dir);
      // how much road the tracks take: the spread of the hits plus one track bed, widened for a skewed crossing
      const sin = Math.max(0.35, Math.abs(cross(first.dir, first.railDir)));
      const span = (last.s - first.s) / 2 + (ROAD_WIDTH.rail / 2 + 3) / sin;
      const railUnder = hits.slice(i, j + 1).some((h) => h.railLevel === 'bridge');
      const railOver = hits.slice(i, j + 1).some((h) => h.railLevel === 'tunnel');
      let kind: CrossingKind;
      if (road.level === 'bridge' || railOver) kind = 'over';
      else if (road.level === 'tunnel' || railUnder) kind = 'under';
      else if (opts.inYard?.(mid)) kind = 'end';
      else kind = road.kind === 'major' ? 'over' : 'under';
      const halfWidth = ROAD_WIDTH[road.kind] / 2 + (road.kind === 'path' ? 0.8 : SIDEWALK);
      out.push({
        kind,
        at: mid,
        dir: first.dir[0] * dir[0] + first.dir[1] * dir[1] < 0 ? [-dir[0], -dir[1]] : dir,
        railDir: first.railDir,
        halfWidth,
        span,
        ramp: kind === 'over' ? RAMP_OVER : kind === 'under' ? RAMP_UNDER * (road.kind === 'path' ? 0.6 : 1) : 0,
        lift: kind === 'over' ? BRIDGE_LIFT : kind === 'under' ? (road.kind === 'path' ? UNDERPASS_DEPTH * 0.6 : UNDERPASS_DEPTH) : 0,
        road: road.kind,
        base: 0,
        tagged: !!road.level || railUnder || railOver,
      });
      i = j + 1;
    }
  }
  return mergeParallel(out);
}

/** Crossings this close (centre to centre) and this parallel are one structure. */
const MERGE_DIST = 22;
const RANK: Record<RoadKind, number> = { major: 3, street: 2, path: 1, rail: 0, river: 0 };

/**
 * OSM maps sidewalks and cycle paths as their own ways beside the road, so one
 * bridge (or underpass) turns up as two or three parallel crossings a few metres
 * apart, each with its own ramps and walls. Fold those into the biggest road's
 * crossing and widen it to cover them.
 */
export function mergeParallel(list: Crossing[]): Crossing[] {
  const order = list.map((_, i) => i).sort((a, b) => RANK[list[b]!.road] - RANK[list[a]!.road] || list[b]!.halfWidth - list[a]!.halfWidth);
  const kept: (Crossing & { idx: number })[] = [];
  for (const i of order) {
    const c = list[i]!;
    const host = c.kind === 'end' ? undefined : kept.find((k) => {
      // a guessed sidewalk underpass beside a road bridge is just the bridge's sidewalk
      if (k.kind !== c.kind && c.tagged) return false;
      if (Math.hypot(k.at[0] - c.at[0], k.at[1] - c.at[1]) > MERGE_DIST) return false;
      return Math.abs(k.dir[0] * c.dir[0] + k.dir[1] * c.dir[1]) > 0.85;
    });
    if (!host) {
      kept.push({ ...c, idx: i });
      continue;
    }
    // widen the host symmetrically around its own centre line to reach the folded crossing's far edge
    const [, d] = crossingLocal(host, c.at);
    host.halfWidth = Math.max(host.halfWidth, Math.abs(d) + c.halfWidth);
    host.span = Math.max(host.span, c.span);
  }
  // keep the original order (roads as listed)
  return kept.sort((a, b) => a.idx - b.idx).map(({ idx: _, ...c }) => c);
}

/** How steep a side street's own ramp is (rise per metre). */
const FEEDER_GRADE = 0.1;

/**
 * Side streets and paths that join a ramp part way up (or down): each gets a
 * short ramp of its own from the main road's height at the junction to its own
 * ground, instead of a cliff at the main road's wall. Call once the crossings
 * know their base height.
 */
export function findFeeders(world: Pick<WorldData, 'roads'>, crossings: Crossing[]): Crossing[] {
  const out: Crossing[] = [];
  for (const c of crossings) {
    if (c.kind === 'end' || c.back !== undefined) continue;
    for (const road of world.roads) {
      if (road.kind === 'rail' || road.kind === 'river') continue;
      const pts = road.points;
      for (let i = 0; i < pts.length; i++) {
        const [s, d] = crossingLocal(c, pts[i]!);
        if (Math.abs(s) <= c.span || Math.abs(s) >= c.span + c.ramp || Math.abs(d) > c.halfWidth + 1) continue;
        const lift = c.lift * liftProfile(c, s);
        if (Math.abs(lift) < 0.5) continue;
        // leave the ramp along this road, each way that leaves the footprint
        for (const step of [-1, 1]) {
          const q = pts[i + step];
          if (!q) continue;
          const dir = unit(sub(q, pts[i]!));
          if (Math.abs(dir[0] * c.dir[0] + dir[1] * c.dir[1]) > 0.7) continue; // runs along the ramp: part of it
          const [qs, qd] = crossingLocal(c, q);
          if (Math.abs(qd) <= c.halfWidth + 1 && Math.abs(qs) < c.span + c.ramp) continue;
          // The side street starts where it leaves the main road's edge, at the main road's height there:
          // inside the edge the main ramp decides the height, so the two meet without a step.
          const [s0, d0] = crossingLocal(c, pts[i]!);
          const dd = dir[0] * -c.dir[1] + dir[1] * c.dir[0], ds = dir[0] * c.dir[0] + dir[1] * c.dir[1];
          const edge = wallOffset(c);
          const t = Math.abs(dd) < 1e-3 ? 0 : Math.max(0, (Math.sign(dd) * edge - d0) / dd);
          const sExit = s0 + ds * t;
          if (Math.abs(sExit) <= c.span || Math.abs(sExit) >= c.span + c.ramp) continue;
          const exitLift = c.lift * liftProfile(c, sExit);
          if (Math.abs(exitLift) < 0.5) continue;
          const at: WorldXZ = [pts[i]![0] + dir[0] * t, pts[i]![1] + dir[1] * t];
          const halfWidth = ROAD_WIDTH[road.kind] / 2 + (road.kind === 'path' ? 0.8 : SIDEWALK);
          // OSM often has the same junction twice (both ways ending at one node): one feeder is enough
          if (out.some((f) => f.host === c && Math.hypot(f.at[0] - at[0], f.at[1] - at[1]) < 1 && f.dir[0] * dir[0] + f.dir[1] * dir[1] > 0.9)) continue;
          const f: Crossing = {
            kind: c.kind, at, dir, railDir: c.railDir, halfWidth, span: 0,
            ramp: Math.abs(exitLift) / FEEDER_GRADE * 1.6, lift: exitLift, road: road.kind, base: c.base, back: 1, host: c,
          };
          out.push(f);
          (c.feeders ??= []).push(f);
        }
      }
    }
  }
  return out;
}

/** Is the wall on `side` (±1) of crossing c open at s, because a side street's ramp joins there? */
export function inWallGap(c: Crossing, s: number, side: number, all: Crossing[]): boolean {
  if (c.back !== undefined) return false;
  const px = -c.dir[1], pz = c.dir[0];
  for (const f of all) {
    if (f.back === undefined) continue;
    const [fs, fd] = crossingLocal(c, f.at);
    if (Math.abs(fd) > c.halfWidth + 1.5) continue;
    if (Math.sign(f.dir[0] * px + f.dir[1] * pz) !== side) continue;
    const sin = Math.max(0.3, Math.abs(f.dir[0] * pz - f.dir[1] * px));
    if (Math.abs(s - fs) < f.halfWidth / sin + 0.6) return true;
  }
  return false;
}

/** Ramp easing 0–1 along the road: full at the tracks, easing to 0 at the end of the ramp. */
export function liftProfile(c: Crossing, s: number): number {
  if (c.back !== undefined && s < 0) return s > -c.back ? 1 : 0;
  const a = Math.abs(s);
  if (a <= c.span) return 1;
  if (a >= c.span + c.ramp) return 0;
  const t = (a - c.span) / c.ramp;
  return 0.5 + 0.5 * Math.cos(t * Math.PI);
}

/** Local coordinates of p in the crossing frame: s along the road, d across it. */
export function crossingLocal(c: Crossing, p: WorldXZ): [number, number] {
  const v = sub(p, c.at);
  return [v[0] * c.dir[0] + v[1] * c.dir[1], v[0] * -c.dir[1] + v[1] * c.dir[0]];
}

/**
 * Height change the crossing makes at p: the road profile across the road
 * width, fading out over a few metres to the sides (the walls hide the edge).
 */
export function crossingLift(c: Crossing, p: WorldXZ, wide = c.kind === 'over'): number {
  if (c.kind === 'end' || onHostRoad(c, p)) return 0;
  const [s, d] = crossingLocal(c, p);
  // full height out to `full`, then fading over `fade` metres
  const full = wide ? WIDE_FULL : 0.5, fade = wide ? WIDE_FADE : 4.5;
  const side = Math.abs(d) - c.halfWidth - full;
  if (side > fade) return 0;
  const lat = side <= 0 ? 1 : 1 - side / fade;
  return besideHost(c, p, c.lift * liftProfile(c, s) * lat, (q) => crossingLift(c.host!, q, true));
}

/** Steepest the ground may rise (or fall) away from a main road's edge where a side street's bank meets it. */
const BANK_SLOPE = 0.6;

/**
 * A side street's ramp and bank beside the main road it joins: its height
 * (lift `l`) may differ from the main road's ramp at the main road's edge by
 * at most BANK_SLOPE per metre away from that edge. The side street starts
 * at the main road's height where it leaves it, but its bank spreads along
 * the main road, where the main ramp is already higher or lower: without this
 * the bank stood as a cliff along the main road's edge.
 */
function besideHost(c: Crossing, p: WorldXZ, l: number, hostLift: (p: WorldXZ) => number): number {
  const host = c.host;
  if (!host || l === 0) return l;
  const [, d] = crossingLocal(host, p);
  const away = Math.max(0, Math.abs(d) - wallOffset(host));
  const h = hostLift(p);
  return c.lift > 0 ? Math.min(l, Math.max(0, h + away * BANK_SLOPE)) : Math.max(l, Math.min(0, h - away * BANK_SLOPE));
}

/**
 * Is p on the main road that side street c joins? The main road's own ramp
 * decides the height there: a side street's level (taken at one point of the
 * ramp) must not lay a flat shelf across a sloping ramp, which turned the
 * approach into a staircase of plateaus and drops.
 */
function onHostRoad(c: Crossing, p: WorldXZ): boolean {
  const host = c.host;
  if (!host) return false;
  const [s, d] = crossingLocal(host, p);
  return Math.abs(d) <= wallOffset(host) && Math.abs(s) <= host.span + host.ramp;
}

/** The road edge: where the parapets and retaining walls stand. */
export const wallOffset = (c: Crossing) => c.halfWidth + 0.25;

/**
 * Height change for walking and road surfaces at p. Like crossingLift, but
 * the walls are solid: beside an underpass you walk on the old ground (on top
 * of the retaining wall), and beside a bridge deck you stay down by the tracks
 * instead of being lifted onto the deck.
 */
export function walkLift(c: Crossing, p: WorldXZ): number {
  if (c.kind === 'end' || onHostRoad(c, p)) return 0;
  const [s, d] = crossingLocal(c, p);
  const beside = Math.abs(d) > wallOffset(c);
  if (c.kind === 'under') return beside ? 0 : besideHost(c, p, c.lift * liftProfile(c, s), (q) => walkLift(c.host!, q));
  if (beside && Math.abs(s) < c.span) return 0;
  // the bank beside the walls is earth; a side street leaving the ramp runs down its own gentler ramp through it
  if (beside && c.feeders?.some((f) => onFeederRoad(f, p))) return 0;
  return crossingLift(c, p, true);
}

/** Is p on the road surface of side street f (along its ramp, within its width)? */
function onFeederRoad(f: Crossing, p: WorldXZ): boolean {
  const [s, d] = crossingLocal(f, p);
  return s >= 0 && s <= f.ramp && Math.abs(d) <= f.halfWidth;
}

/** The terrain grid (6 m) carves and raises wider than the road so its coarse mesh never pokes through the road. */
export const WIDE_FULL = 6.5;
export const WIDE_FADE = 6;
/** How far from the road centre line a crossing can change the ground. */
export const crossingReach = (c: Crossing) => c.halfWidth + WIDE_FULL + WIDE_FADE;

/** Is p on the part of an 'end' crossing where the road is removed (too close to the tracks)? */
export function inEndGap(c: Crossing, p: WorldXZ): boolean {
  if (c.kind !== 'end') return false;
  const [s, d] = crossingLocal(c, p);
  return Math.abs(s) < c.span + 6 && Math.abs(d) < c.halfWidth + 1;
}

/** Is p under a road bridge, between the abutments (where the ground stays at rail level)? */
export function underBridge(c: Crossing, p: WorldXZ): boolean {
  if (c.kind !== 'over') return false;
  const [s, d] = crossingLocal(c, p);
  // the whole width the ramp raises, so its earth never covers the tracks beside the deck
  return Math.abs(s) < c.span && Math.abs(d) < crossingReach(c) + 2;
}
