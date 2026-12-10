/**
 * Street traffic: NPC cars and police patrols drive along the road network,
 * keep to the right, wait behind each other and for people in front of them,
 * and turn onto a connecting road at the end of a street (or turn back).
 * Also the police rules: who gets pulled over, when a patrol sees a theft,
 * and when a chase is won or lost. Pure functions; the 3D layer moves the cars.
 */
import type { WorldXZ } from '../world/projection';
import type { Road } from '../world/worldData';
import { ROAD_WIDTH, type RoadKind } from '../world/worldData';

export interface Lane {
  points: WorldXZ[];
  /** Cumulative length at each point. */
  cum: number[];
  length: number;
  width: number;
  /** Lanes that start or end near each end: [lane, end] with end 0 = start, 1 = end. */
  links: [[number, 0 | 1][], [number, 0 | 1][]];
}

const LINK_DIST = 9;

/**
 * Drivable lanes from the road network (major roads and streets). `cut` marks
 * points where the road is not drivable (it ends at the tracks), so the
 * polyline is split there.
 */
export function buildLanes(roads: Road[], cut: (p: WorldXZ) => boolean = () => false): Lane[] {
  const lanes: Lane[] = [];
  const drivable = roads.filter((r) => r.kind === 'major' || r.kind === 'street');
  // OSM junctions are shared nodes, often in the middle of a way: split there,
  // or cars only find the other road at its ends and turn round at every T-junction
  const key = (p: WorldXZ) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
  const uses = new Map<string, number>();
  for (const r of drivable) for (const k of new Set(r.points.map(key))) uses.set(k, (uses.get(k) ?? 0) + 1);
  const pieces: { points: WorldXZ[]; kind: RoadKind }[] = [];
  for (const r of drivable) {
    let cur: WorldXZ[] = [r.points[0]!];
    for (let i = 1; i < r.points.length; i++) {
      cur.push(r.points[i]!);
      if (i < r.points.length - 1 && (uses.get(key(r.points[i]!)) ?? 0) > 1) {
        pieces.push({ points: cur, kind: r.kind });
        cur = [r.points[i]!];
      }
    }
    pieces.push({ points: cur, kind: r.kind });
  }
  for (const r of pieces) {
    let run: WorldXZ[] = [];
    const flush = () => {
      if (run.length >= 2) {
        const cum = [0];
        for (let i = 1; i < run.length; i++) cum.push(cum[i - 1]! + Math.hypot(run[i]![0] - run[i - 1]![0], run[i]![1] - run[i - 1]![1]));
        if (cum[cum.length - 1]! > 6) lanes.push({ points: run, cum, length: cum[cum.length - 1]!, width: ROAD_WIDTH[r.kind], links: [[], []] });
      }
      run = [];
    };
    for (const p of densify(r.points, 10)) {
      if (cut(p)) flush();
      else run.push(p);
    }
    flush();
  }
  // connect lane ends that meet (junctions), through a coarse grid
  const cell = (p: WorldXZ) => `${Math.floor(p[0] / LINK_DIST)},${Math.floor(p[1] / LINK_DIST)}`;
  const grid = new Map<string, [number, 0 | 1][]>();
  lanes.forEach((l, i) => {
    for (const end of [0, 1] as const) {
      const p = end ? l.points[l.points.length - 1]! : l.points[0]!;
      const k = cell(p);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k)!.push([i, end]);
    }
  });
  lanes.forEach((l, i) => {
    for (const end of [0, 1] as const) {
      const p = end ? l.points[l.points.length - 1]! : l.points[0]!;
      const cx = Math.floor(p[0] / LINK_DIST), cz = Math.floor(p[1] / LINK_DIST);
      for (let dx = -1; dx <= 1; dx++)
        for (let dz = -1; dz <= 1; dz++)
          for (const [j, e] of grid.get(`${cx + dx},${cz + dz}`) ?? []) {
            if (j === i && e === end) continue;
            const q = e ? lanes[j]!.points[lanes[j]!.points.length - 1]! : lanes[j]!.points[0]!;
            if (Math.hypot(p[0] - q[0], p[1] - q[1]) < LINK_DIST) l.links[end].push([j, e]);
          }
    }
  });
  return lanes;
}

function densify(pts: WorldXZ[], step: number): WorldXZ[] {
  const out: WorldXZ[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!, b = pts[i + 1]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  if (pts.length) out.push(pts[pts.length - 1]!);
  return out;
}

/** A point `s` metres along a lane, `side` metres to the right of travel (dir +1 runs start→end). */
export function lanePoint(l: Lane, s: number, dir: 1 | -1, side: number): { x: number; z: number; yaw: number } {
  const d = Math.max(0, Math.min(l.length, s));
  let i = 1;
  while (i < l.cum.length - 1 && l.cum[i]! < d) i++;
  const a = l.points[i - 1]!, b = l.points[i]!;
  const seg = Math.max(1e-6, l.cum[i]! - l.cum[i - 1]!);
  const k = (d - l.cum[i - 1]!) / seg;
  let fx = (b[0] - a[0]) / seg, fz = (b[1] - a[1]) / seg;
  if (dir < 0) (fx = -fx), (fz = -fz);
  // right of travel, with +x east and +z south seen from above: (−fz, fx)
  const rx = -fz, rz = fx;
  return { x: a[0] + (b[0] - a[0]) * k + rx * side, z: a[1] + (b[1] - a[1]) * k + rz * side, yaw: Math.atan2(fx, fz) };
}

export interface TrafficCar {
  id: number;
  police: boolean;
  color: string;
  /** Body style: sedan, hatch, wagon, van or pickup (police drive wagons). */
  body: 'sedan' | 'hatch' | 'wagon' | 'van' | 'pickup';
  lane: number;
  /** Distance along the lane from its start. */
  s: number;
  dir: 1 | -1;
  speed: number;
  cruise: number;
  x: number;
  z: number;
  yaw: number;
}

export const TRAFFIC = {
  cars: 16,
  police: 3,
  /** Only cars this close to the player are simulated in detail and shown. */
  near: 420,
  colors: ['#c8312b', '#2b3a55', '#e9e6df', '#4a4f57', '#6f7a3c', '#1d2433', '#9aa0a8', '#2a5fb8', '#7a2e48'],
};

/** Street mix of body styles from a 0–1 roll. */
export function bodyRoll(r: number): TrafficCar['body'] {
  return r < 0.32 ? 'sedan' : r < 0.56 ? 'hatch' : r < 0.76 ? 'wagon' : r < 0.9 ? 'van' : 'pickup';
}

/** Places a car at a random point of a random lane (rng 0–1). */
export function spawnCar(lanes: Lane[], id: number, police: boolean, rng: () => number, near?: WorldXZ, radius = 300): TrafficCar | null {
  for (let tries = 0; tries < 40; tries++) {
    const lane = Math.floor(rng() * lanes.length);
    const l = lanes[lane];
    if (!l) return null;
    const s = rng() * l.length;
    const dir = rng() < 0.5 ? 1 : -1;
    const p = lanePoint(l, s, dir, l.width * 0.22);
    if (near && Math.hypot(p.x - near[0], p.z - near[1]) > radius) continue;
    const cruise = (l.width > 10 ? 12 : 8.5) * (0.85 + rng() * 0.3);
    return { id, police, color: police ? '#f4f6f8' : TRAFFIC.colors[Math.floor(rng() * TRAFFIC.colors.length)]!, body: police ? 'wagon' : bodyRoll(rng()), lane, s, dir, speed: cruise, cruise, ...p };
  }
  return null;
}

/**
 * Moves a traffic car along its lane. `clearAhead` is the free distance in
 * front (another car, a person); the car brakes to keep a gap. At the end of
 * a lane it takes a random connecting lane, or turns round.
 */
export function stepTraffic(c: TrafficCar, lanes: Lane[], dt: number, clearAhead: number, rng: () => number): TrafficCar {
  const l = lanes[c.lane]!;
  const want = clearAhead < 5 ? 0 : clearAhead < 14 ? c.cruise * ((clearAhead - 5) / 9) : c.cruise;
  const acc = want > c.speed ? 2.5 : 7;
  let speed = c.speed + Math.sign(want - c.speed) * Math.min(Math.abs(want - c.speed), acc * dt);
  let s = c.s + c.dir * speed * dt;
  let lane = c.lane, dir = c.dir;
  if (s < 0 || s > l.length) {
    const end = s > l.length ? 1 : 0;
    const links = l.links[end];
    // carry on mostly straight, sometimes turn, never straight back where we came from
    const here = lanePoint(l, end ? l.length : 0, dir, 0);
    const fx = Math.sin(here.yaw), fz = Math.cos(here.yaw);
    const options = links
      .map(([j, e]) => {
        const nl = lanes[j]!;
        const q = lanePoint(nl, e === 0 ? Math.min(8, nl.length) : nl.length - Math.min(8, nl.length), e === 0 ? 1 : -1, 0);
        const st = lanePoint(nl, e === 0 ? 0 : nl.length, e === 0 ? 1 : -1, 0);
        const vx = q.x - st.x, vz = q.z - st.z, vl = Math.hypot(vx, vz) || 1;
        const dot = (vx * fx + vz * fz) / vl;
        return { j, e, w: dot < -0.5 ? 0 : 0.3 + Math.max(0, dot) * 1.2 };
      })
      .filter((o) => o.w > 0);
    if (options.length) {
      let r = rng() * options.reduce((a, o) => a + o.w, 0);
      let pick = options[0]!;
      for (const o of options) if ((r -= o.w) <= 0) { pick = o; break; }
      const { j, e } = pick;
      lane = j;
      dir = e === 0 ? 1 : -1;
      s = e === 0 ? 0.5 : lanes[j]!.length - 0.5;
    } else {
      // dead end: turn round
      dir = (dir * -1) as 1 | -1;
      s = Math.max(0, Math.min(l.length, s));
      speed *= 0.3;
    }
  }
  const nl = lanes[lane]!;
  const p = lanePoint(nl, s, dir, nl.width * 0.22);
  // turn smoothly into the new heading
  let dy = p.yaw - c.yaw;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  // glide onto the new line (a lane change at a junction or a turn-round is a few metres sideways)
  const gap = Math.hypot(p.x - c.x, p.z - c.z);
  const k = gap < 0.3 ? 1 : Math.min(1, ((speed * 1.25 + 2.5) * dt) / gap);
  const x = c.x + (p.x - c.x) * k, z = c.z + (p.z - c.z) * k;
  const turnRate = lane !== c.lane || dir !== c.dir || gap > 0.5 ? 3 : 8;
  return { ...c, lane, dir, s, speed, x, z, yaw: c.yaw + Math.max(-3 * dt, Math.min(3 * dt, dy * Math.min(1, dt * turnRate))) };
}

/** Free distance in front of a car at (x, z) heading `yaw`, to the nearest of `others` inside a narrow cone. */
export function clearDistance(x: number, z: number, yaw: number, others: { x: number; z: number; yaw?: number; speed?: number }[], range = 18): number {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  let best = range;
  // where each moving car is now and will be in a second: a car about to cross in front counts too
  const pts: { x: number; z: number }[] = [];
  for (const o of others) {
    pts.push(o);
    if (o.yaw !== undefined && o.speed) pts.push({ x: o.x + Math.sin(o.yaw) * o.speed, z: o.z + Math.cos(o.yaw) * o.speed });
  }
  for (const o of pts) {
    const dx = o.x - x, dz = o.z - z;
    const along = dx * fx + dz * fz;
    if (along <= 0.5 || along >= best) continue;
    const across = Math.abs(dx * fz - dz * fx);
    if (across < 2.2) best = along - 2.2;
  }
  return Math.max(0, best);
}

// ---------------------------------------------------------------- police

/** Chance per check (every few seconds, with a patrol in sight) that the police pull you over. */
export function stopChance(drugUnits: number, stolenCar: boolean, karma = 0): number {
  const p = 0.05 + Math.min(0.45, drugUnits * 0.025) + (stolenCar ? 0.3 : 0) + (karma < -40 ? 0.05 : 0);
  return Math.min(0.85, p);
}

/** How far a patrol sees you, metres. */
export const POLICE_SIGHT = 75;
/** A theft is reported by a witness with this chance when no patrol saw it. */
export const WITNESS_REPORT = 0.35;
/** You shake off a chase by staying this far from every patrol for `escapeHold` seconds. */
export const ESCAPE_DIST = 90;
export const ESCAPE_HOLD = 5;
/** Seconds you must stay clear to escape: a little less with each Kyttien pakoilu level (never under 3). */
export const escapeHold = (evasionLevel = 1) => Math.max(3, ESCAPE_HOLD - (evasionLevel - 1) * 0.03);
/** A patrol this close while you are (nearly) stopped catches you. */
export const CATCH_DIST = 5;

/** Chase bookkeeping: seconds spent far away grow towards an escape, close calls reset them. */
export function chaseTick(farFor: number, nearest: number, dt: number, evasionLevel = 1): { farFor: number; escaped: boolean } {
  const f = nearest > ESCAPE_DIST ? farFor + dt : Math.max(0, farFor - dt);
  return { farFor: f, escaped: f >= escapeHold(evasionLevel) };
}
