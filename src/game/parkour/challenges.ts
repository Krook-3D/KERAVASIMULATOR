import type { WorldXZ } from '../world/projection';
import { findPath, pathLength, smooth, type Passable } from '../world/nav';
import { Flow } from './flow';
import { YARD_AT } from './yard';

/**
 * Parkour courses: a start, gates to pass in order (the last one is the
 * finish) and medal times. A gate is a spot on a surface: you pass it by
 * being within its radius at or above its height, so a gate on top of a
 * block needs you to get up there. A run is a small state machine: a
 * countdown, the clock, the gates, the last gate passed (where R takes you
 * back) and the style points (flow.ts) scored on the way.
 */

export interface Gate {
  x: number;
  z: number;
  /** Surface height to be at or above (m, world). */
  y: number;
  /** Horizontal radius (m). */
  r: number;
  /** What to do there (Finnish, shown when it is the next gate). */
  hint?: string;
}

export interface Course {
  id: string;
  name: string;
  desc: string;
  start: { x: number; z: number; yaw: number };
  gates: Gate[];
  /** Medal times (s): gold, silver, bronze. */
  medals: [number, number, number];
}

type Ground = (x: number, z: number, y: number) => number;

/** Gate helper: a yard-relative spot, standing on whatever is there (block tops included). */
function gateAt(at: WorldXZ, ground: Ground, lx: number, lz: number, r: number, hint?: string, above = 0): Gate {
  const x = at[0] + lx, z = at[1] + lz;
  return { x, z, y: ground(x, z, 50) + above, r, hint };
}

/**
 * The courses in the parkour yard (yard.ts block layout), with their gates
 * on the actual surfaces. `ground` must include the yard's blocks.
 */
export function yardCourses(ground: Ground, at: WorldXZ = YARD_AT): Course[] {
  const g = (lx: number, lz: number, r: number, hint?: string, above = 0) => gateAt(at, ground, lx, lz, r, hint, above);
  return [
    {
      id: 'holvikuja',
      name: 'Holvikuja',
      desc: 'Kolme muuria peräkkäin. Juokse täysillä ja holvaa jokainen (Space).',
      start: { x: at[0] - 10, z: at[1] - 12, yaw: 0 },
      gates: [g(-10, -3.6, 1.6, 'Holvaa muuri'), g(-10, 0.9, 1.6, 'Holvaa muuri'), g(-10, 6, 1.8, 'Viimeinen muuri ja maaliin')],
      medals: [2.9, 3.6, 5],
    },
    {
      id: 'portaat',
      name: 'Portaat ja rako',
      desc: 'Muurin yli, kahdelle lohkolle ylös, alas ja rakohyppy tasolta toiselle.',
      start: { x: at[0] - 13.8, z: at[1] - 5, yaw: 0 },
      gates: [
        g(-10, -3.6, 1.6, 'Holvaa muuri'),
        g(-3.5, 0.5, 1.2, 'Nouse lohkon päälle'),
        g(-3.5, 4.2, 1.2, 'Seuraavan päälle'),
        g(-5, 8.5, 1.2, 'Alas ja tasolle'),
        g(-11.5, 8.5, 1.2, 'Hyppää rako'),
        g(-13.5, 2, 1.8, 'Maaliin'),
      ],
      medals: [7, 9.5, 14],
    },
    {
      id: 'seinat',
      name: 'Seinät ja tanko',
      desc: 'Kiipeä, tartu reunaan, juokse seinää ylös ja pitkin, ja liu’u lopuksi tangon alta.',
      start: { x: at[0] + 3, z: at[1] - 10.8, yaw: 0 },
      gates: [
        g(3, -7, 1.3, 'Kiipeä seinälle (Space)'),
        g(3, -1.5, 1.3, 'Reunalle: hyppää ja tartu'),
        g(3, 4, 1.3, 'Juokse seinää ylös'),
        g(10.6, 0, 1.4, 'Seinäjuoksu (Shift + hyppy seinän vierestä)', 1.0),
        g(3, 10.6, 1.8, 'Liu’u tangon alta maaliin (C)'),
      ],
      medals: [11, 15, 22],
    },
  ];
}

/**
 * A course through town from the yard to a goal (the station), along a
 * walkable path, with a gate every ~35 m. Null when there is no path.
 * `ground` is the bare ground (no cars or shelters): a gate counts from
 * there up, so running over a car through one is fine.
 */
export function townCourse(ground: (x: number, z: number) => number, passable: Passable, goal: WorldXZ, at: WorldXZ = YARD_AT): Course | null {
  const from: WorldXZ = [at[0] - 4, at[1] - 15];
  const raw = findPath(from, goal, passable, { cell: 2, margin: 60, maxNodes: 40000 });
  if (!raw) return null;
  const path = smooth(raw, passable);
  const len = pathLength(path);
  if (len < 40) return null;
  const n = Math.max(2, Math.round(len / 35));
  const gates: Gate[] = [];
  for (let i = 1; i <= n; i++) {
    const p = pointAlong(path, (len * i) / n);
    gates.push({ x: p[0], z: p[1], y: ground(p[0], p[1]), r: i === n ? 3 : 2.6, hint: i === n ? 'Asemalle!' : undefined });
  }
  const yaw = Math.atan2(path[1]![0] - from[0], path[1]![1] - from[1]);
  return {
    id: 'asemalle',
    name: 'Asemalle!',
    desc: `Pihalta Keravan asemalle ${Math.round(len)} m. Oikaise esteiden yli, kunhan kuljet porttien kautta.`,
    start: { x: from[0], z: from[1], yaw },
    gates,
    // gold: a clean flat-out sprint with no falls only just makes it (measured on the real map: 26.4 s for 211 m)
    medals: [round1(len / 8.1 + 0.5), round1(len / 6.6 + 3), round1(len / 5 + 8)],
  };
}

const round1 = (v: number) => Math.round(v * 10) / 10;

function pointAlong(p: WorldXZ[], s: number): WorldXZ {
  let left = s;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1]!, b = p[i]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (left <= l || i === p.length - 1) {
      const k = l > 0 ? Math.min(1, left / l) : 0;
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    }
    left -= l;
  }
  return p[p.length - 1]!;
}

/** Inside a gate? */
export function inGate(g: Gate, x: number, y: number, z: number) {
  return Math.hypot(x - g.x, z - g.z) <= g.r && y >= g.y - 0.35 && y <= g.y + 4;
}

export type Medal = 'kulta' | 'hopea' | 'pronssi';
export const MEDAL_NAMES: Record<Medal, string> = { kulta: 'Kulta', hopea: 'Hopea', pronssi: 'Pronssi' };

export function medalFor(c: Course, time: number): Medal | null {
  return time <= c.medals[0] ? 'kulta' : time <= c.medals[1] ? 'hopea' : time <= c.medals[2] ? 'pronssi' : null;
}

export const COUNTDOWN = 3;

export interface Run {
  course: Course;
  state: 'countdown' | 'running' | 'done';
  /** Countdown left (s), then the clock (s). */
  countdown: number;
  time: number;
  /** Index of the next gate. */
  next: number;
  splits: number[];
  /** Where R takes you back: the start or the last gate. */
  checkpoint: { x: number; y: number; z: number; yaw: number };
  falls: number;
  resets: number;
  flow: Flow;
}

export type RunEvent = { type: 'go' } | { type: 'gate'; index: number; time: number } | { type: 'finish'; time: number; style: number; medal: Medal | null };

export function startRun(course: Course, startY: number): Run {
  return {
    course,
    state: 'countdown',
    countdown: COUNTDOWN,
    time: 0,
    next: 0,
    splits: [],
    checkpoint: { x: course.start.x, y: startY, z: course.start.z, yaw: course.start.yaw },
    falls: 0,
    resets: 0,
    flow: new Flow(),
  };
}

/**
 * Advances a run by dt with the player at (x, y, z) facing `yaw`. Returns
 * what happened (the start, gates, the finish).
 */
export function stepRun(run: Run, dt: number, x: number, y: number, z: number, yaw: number): RunEvent[] {
  const out: RunEvent[] = [];
  if (run.state === 'done') return out;
  if (run.state === 'countdown') {
    run.countdown -= dt;
    if (run.countdown <= 0) {
      run.state = 'running';
      run.time = -run.countdown;
      out.push({ type: 'go' });
    }
    return out;
  }
  run.time += dt;
  const g = run.course.gates[run.next];
  if (g && inGate(g, x, y, z)) {
    run.splits.push(run.time);
    run.checkpoint = { x, y, z, yaw };
    run.next++;
    if (run.next >= run.course.gates.length) {
      run.state = 'done';
      run.flow.bank(run.time);
      const style = run.flow.total;
      out.push({ type: 'finish', time: run.time, style, medal: medalFor(run.course, run.time) });
    } else out.push({ type: 'gate', index: run.next - 1, time: run.time });
  }
  return out;
}
