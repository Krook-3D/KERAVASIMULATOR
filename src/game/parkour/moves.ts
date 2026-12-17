import type { BlockedFn, GroundFn } from '../movement/groundMotion';
import { BODY } from './solids';
import { senseAhead, wallNormal, type Obstacle } from './sense';

/**
 * Parkour traversal moves: which one fits an obstacle, and the path the body
 * follows through it. Moves are short authored paths between two checked
 * spots (start, a top or a landing), not free physics, so they never clip
 * into the geometry they were chosen for. Pure functions over the same ground
 * and wall queries as the movement.
 */
export type TraversalKind = 'vault' | 'kong' | 'mantle' | 'climb' | 'wallClimb' | 'climbUp';

export const PK = {
  /** Obstacle heights above the feet (m): vaultable / mantle, climbable with a pull-up, reachable running up the wall. */
  lowMin: 0.6,
  lowMax: 1.35,
  climbMax: 2.4,
  wallClimbMax: 3.7,
  /** A vault needs at least this speed (m/s) and an obstacle no deeper than this (m). */
  vaultSpeed: 2.5,
  vaultDepth: 1.8,
  /** Kong vault (F held): this fast at least; keeps a little more speed. */
  kongSpeed: 6,
  /** Running up a wall needs this speed. */
  wallClimbSpeed: 4,
  /** Hanging: feet this far below the ledge top (m); a grab reaches tops this high above the feet. */
  hang: 1.95,
  grabMin: 1.15,
  grabMax: 2.35,
  /** Shimmy speed along a ledge (m/s). */
  shimmy: 1.2,
  /** Wall run: at least this speed (m/s), at most this long (s), gravity on the wall (m/s²), start lift (m/s). */
  wallRunSpeed: 5,
  wallRunTime: 0.9,
  wallRunGravity: 6,
  wallRunLift: 2.6,
  /** Wall run only along a wall: velocity within this angle of it (radians). */
  wallRunAngle: 0.7,
  /** Wall jump: push away from the wall (m/s), up (m/s), most in a row before touching the ground. */
  wallJumpPush: 4.6,
  wallJumpUp: 5.6,
  wallJumps: 3,
  /** Slide: at least this speed to start (m/s), friction (m/s²), longest (s), slowest before it ends (m/s). */
  slideSpeed: 5.5,
  slideFriction: 4.2,
  slideTime: 1.2,
  slideEnd: 2.4,
} as const;

export interface Ledge {
  /** Body position while hanging (feet), and the top's height. */
  x: number;
  z: number;
  top: number;
  /** Towards the wall (unit). */
  dx: number;
  dz: number;
}

export interface Traversal {
  kind: TraversalKind;
  t: number;
  dur: number;
  from: [number, number, number];
  to: [number, number, number];
  /** Highest the feet go (vaults: over the top). */
  over: number;
  dir: [number, number];
  /** Horizontal speed coming out (m/s). */
  exitSpeed: number;
  /** Ends hanging from this ledge instead of standing. */
  thenHang?: Ledge;
  /** Vaults: the part of the path (progress 0–1) over the obstacle, where the feet stay up. */
  hold?: [number, number];
  /** The obstacle's near top edge (where hands go) and its top height, for the animation. */
  edge: [number, number];
  top: number;
}

/** From a hanging body's centre to the wall's top edge (m): the grab spot is one probe step short of touching. */
export const LEDGE_GAP = BODY.radius + 0.09;

const smooth = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

/** How far ahead to look for an obstacle at a speed (m). */
export const reachFor = (speed: number) => Math.min(1.5, 0.55 + speed * 0.1);

/**
 * The move Space should do on the ground facing an obstacle, or null for a
 * plain jump. `dir` is the way the body goes (unit).
 */
export function chooseGroundMove(ob: Obstacle | null, x: number, y: number, z: number, dir: [number, number], speed: number, freestyle: boolean): Traversal | null {
  if (!ob) return null;
  const h = ob.height;
  const [dx, dz] = dir;
  const front = ob.face + BODY.radius;
  if (h > PK.lowMin && h <= PK.lowMax) {
    if (ob.depth <= PK.vaultDepth && ob.landing && speed >= PK.vaultSpeed) {
      const l = ob.landing;
      const dist = Math.hypot(l.x - x, l.z - z);
      const kong = freestyle && speed >= PK.kongSpeed;
      const dur = Math.min(0.8, Math.max(kong ? 0.26 : 0.32, dist / Math.max(speed, 3.5)));
      // feet stay above the top from a little before the near face to a little past the far one
      const kA = Math.max(0.2, (front - 0.2) / dist), kB = Math.min(0.9, (front + ob.depth + 0.2) / dist);
      return {
        kind: kong ? 'kong' : 'vault', t: 0, dur, from: [x, y, z], to: [l.x, l.y, l.z], over: ob.top + (kong ? 0.3 : 0.15), dir, hold: [kA, Math.max(kA, kB)],
        edge: [x + dx * front, z + dz * front], top: ob.top,
        exitSpeed: kong ? Math.min(speed * 1.03, 9) : Math.max(4, speed * 0.93),
      };
    }
    if (ob.roomOnTop) {
      const on = front + Math.min(0.45, ob.depth * 0.5);
      return { kind: 'mantle', t: 0, dur: 0.32 + h * 0.22, from: [x, y, z], to: [x + dx * on, ob.top, z + dz * on], over: ob.top, dir, exitSpeed: Math.min(speed, 2.5), edge: [x + dx * front, z + dz * front], top: ob.top };
    }
    return null;
  }
  if (h > PK.lowMax && h <= PK.climbMax && ob.roomOnTop) {
    const on = front + Math.min(0.45, ob.depth * 0.5);
    const dur = 0.55 + (h - PK.lowMax) * 0.3 + (speed < 3 ? 0.12 : 0);
    return { kind: 'climb', t: 0, dur, from: [x, y, z], to: [x + dx * on, ob.top, z + dz * on], over: ob.top, dir, exitSpeed: 1.5, edge: [x + dx * front, z + dz * front], top: ob.top };
  }
  if (h > PK.climbMax && h <= PK.wallClimbMax && speed >= PK.wallClimbSpeed && ob.roomOnTop) {
    const at = Math.max(0, ob.face - 0.09);
    const ledge: Ledge = { x: x + dx * at, z: z + dz * at, top: ob.top, dx, dz };
    return { kind: 'wallClimb', t: 0, dur: 0.32 + (h - PK.climbMax) * 0.12, from: [x, y, z], to: [ledge.x, ob.top - PK.hang, ledge.z], over: ob.top - PK.hang, dir, exitSpeed: 0, thenHang: ledge, edge: [x + dx * front, z + dz * front], top: ob.top };
  }
  return null;
}

/** Pulling up from a hang onto the top. */
export function climbUpFrom(l: Ledge): Traversal {
  const on = BODY.radius + 0.12 + 0.4;
  const e = LEDGE_GAP;
  return { kind: 'climbUp', t: 0, dur: 0.62, from: [l.x, l.top - PK.hang, l.z], to: [l.x + l.dx * on, l.top, l.z + l.dz * on], over: l.top, dir: [l.dx, l.dz], exitSpeed: 1.2, edge: [l.x + l.dx * e, l.z + l.dz * e], top: l.top };
}

/** Where the feet are at progress k (0–1) of a traversal. */
export function traversalAt(tr: Traversal, k: number): [number, number, number] {
  const [x0, y0, z0] = tr.from, [x1, y1, z1] = tr.to;
  if (tr.kind === 'vault' || tr.kind === 'kong') {
    // even speed across; up over the top, a moment there, then down to the landing
    const x = x0 + (x1 - x0) * k, z = z0 + (z1 - z0) * k;
    const [up, hold] = tr.hold ?? [0.38, 0.62];
    let y: number;
    if (k < up) y = y0 + (tr.over - y0) * Math.sin((k / up) * Math.PI * 0.5);
    else if (k < hold) y = tr.over;
    else y = tr.over + (y1 - tr.over) * smooth((k - hold) / (1 - hold));
    return [x, y, z];
  }
  if (tr.kind === 'wallClimb') {
    // a couple of steps up the wall: mostly up, a little in
    const s = smooth(k);
    return [x0 + (x1 - x0) * s, y0 + (y1 - y0) * Math.sin(k * Math.PI * 0.5), z0 + (z1 - z0) * s];
  }
  // mantle, climb, climb up: first up to the top, then in over it
  const rise = tr.kind === 'mantle' ? 0.5 : 0.6;
  if (k < rise) {
    const s = smooth(k / rise);
    // the feet clear the edge before going in: up to just above the top
    return [x0 + (x1 - x0) * 0.15 * s, y0 + (y1 + 0.05 - y0) * s, z0 + (z1 - z0) * 0.15 * s];
  }
  const s = smooth((k - rise) / (1 - rise));
  return [x0 + (x1 - x0) * (0.15 + 0.85 * s), y1 + 0.05 * (1 - s), z0 + (z1 - z0) * (0.15 + 0.85 * s)];
}

/**
 * A ledge the hands can catch in the air: a wall just ahead in `dir` whose
 * top is within reach and has room on it.
 */
export function findLedge(ground: GroundFn, blocked: BlockedFn, x: number, y: number, z: number, dir: [number, number]): Ledge | null {
  const ob = senseAhead(ground, blocked, x, y, z, dir[0], dir[1], 0.45, 1.2);
  if (!ob || !ob.roomOnTop || !Number.isFinite(ob.top)) return null;
  if (ob.height < PK.grabMin || ob.height > PK.grabMax) return null;
  const at = Math.max(0, ob.face - 0.09);
  const hx = x + dir[0] * at, hz = z + dir[1] * at;
  // only a ledge high enough to hang from: the feet must stay clear of the ground below
  if (ob.top - PK.hang < ground(hx, hz, y) + 0.15) return null;
  return { x: hx, z: hz, top: ob.top, dx: dir[0], dz: dir[1] };
}

/**
 * Jumping at a top you don't quite clear: the hands catch the edge and the
 * body mantles up onto it. Tops from just below the feet to chest height.
 */
export function airMantle(ground: GroundFn, blocked: BlockedFn, x: number, y: number, z: number, dir: [number, number]): Traversal | null {
  const ob = senseAhead(ground, blocked, x, y, z, dir[0], dir[1], 0.4, 1.2);
  if (!ob || !ob.roomOnTop || !Number.isFinite(ob.top)) return null;
  if (ob.height < -0.1 || ob.height >= PK.grabMin) return null;
  const on = ob.face + BODY.radius + Math.min(0.45, ob.depth * 0.5);
  const h = Math.max(0.1, ob.height);
  const front = ob.face + BODY.radius;
  return { kind: 'mantle', t: 0, dur: 0.22 + h * 0.22, from: [x, y, z], to: [x + dir[0] * on, ob.top, z + dir[1] * on], over: ob.top, dir, exitSpeed: 2, edge: [x + dir[0] * front, z + dir[1] * front], top: ob.top };
}

/** Still a ledge at (x, z) along the same wall (for shimmying)? Returns the ledge there or null. */
export function ledgeAt(ground: GroundFn, blocked: BlockedFn, l: Ledge, x: number, z: number): Ledge | null {
  const y = l.top - PK.hang;
  const ob = senseAhead(ground, blocked, x, y, z, l.dx, l.dz, 0.45, 1.2);
  if (!ob || !ob.roomOnTop || Math.abs(ob.top - l.top) > 0.3) return null;
  if (blocked(x, z, x, z, y, BODY.stand)) return null;
  return { ...l, x, z, top: ob.top };
}

export interface WallContact {
  /** Away from the wall (unit) and along it in the running direction (unit). */
  nx: number;
  nz: number;
  tx: number;
  tz: number;
  /** -1 wall on the left, 1 on the right. */
  side: -1 | 1;
}

/** A wall beside the body you are running along fast enough to run on, or null. */
export function wallRunContact(blocked: BlockedFn, x: number, y: number, z: number, vx: number, vz: number): WallContact | null {
  const sp = Math.hypot(vx, vz);
  if (sp < PK.wallRunSpeed) return null;
  const n = wallNormal(blocked, x, y, z, 0.42);
  if (!n) return null;
  const [nx, nz] = n;
  // only along the wall, not into it
  const into = -(vx * nx + vz * nz) / sp;
  if (into > Math.sin(PK.wallRunAngle) || into < -0.2) return null;
  let tx = vx + into * sp * nx, tz = vz + into * sp * nz;
  const l = Math.hypot(tx, tz);
  if (l < 1e-6) return null;
  tx /= l;
  tz /= l;
  // which side: the wall is opposite the normal; right of the run is (tz, -tx)
  const side = -nx * tz + nz * tx > 0 ? 1 : -1;
  return { nx, nz, tx, tz, side };
}

/** Velocity after kicking off a wall with normal n: the part into the wall turned outwards, plus a push. */
export function wallJumpVelocity(vx: number, vz: number, nx: number, nz: number): [number, number] {
  const dot = vx * nx + vz * nz;
  // reflect what goes into the wall, keep what goes along it
  let rx = vx - Math.min(0, dot) * 2 * nx, rz = vz - Math.min(0, dot) * 2 * nz;
  const out = rx * nx + rz * nz;
  if (out < PK.wallJumpPush) {
    rx += (PK.wallJumpPush - out) * nx;
    rz += (PK.wallJumpPush - out) * nz;
  }
  const l = Math.hypot(rx, rz);
  const cap = 7;
  return l > cap ? [(rx / l) * cap, (rz / l) * cap] : [rx, rz];
}
