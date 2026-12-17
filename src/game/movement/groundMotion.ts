/**
 * Slope-aware character motion: ground probing, snapping, step limits,
 * falling and landing. Pure and deterministic (no three.js, no React), so it
 * is tested on its own and the parkour controller of the next phase builds on
 * it instead of on per-frame smoothing in a component.
 *
 * Heights always come from the world's own ground query (Terrain.groundAt /
 * groundBelow via the world setup), never from a second height system.
 */

/** Ground height under (x, z) for something currently at height y (y lets bridges and decks layer). */
export type GroundFn = (x: number, z: number, y: number) => number;
/**
 * Is moving from (fx, fz) to (x, z) blocked by a wall, prop or no-go area?
 * `y` is the feet height and `height` the body height there: solids lower
 * than a step (ground) or entirely above the head don't block. Callers that
 * leave them out get a plain 2D check.
 */
export type BlockedFn = (x: number, z: number, fx: number, fz: number, y?: number, height?: number) => boolean;

export const MOTION = {
  /** Gravity (m/s²). */
  gravity: 16,
  /** Highest rise the feet take in their stride, per sub-step (a kerb, a stair). Higher is a wall. */
  stepUp: 0.6,
  /**
   * How far the ground may fall away under a walking character and still be
   * followed (metres per metre walked, plus a fixed margin). Anything steeper
   * is a ledge: you walk off it and fall.
   */
  snapGrade: 1.2,
  snapMargin: 0.08,
  /** Steepest ground you can walk up (rise per metre, about 52°): steeper slopes stop you like a wall. */
  maxGrade: 1.3,
  /** Speed factor per unit of uphill grade (0.2 grade uphill = 16 % slower). */
  uphillLoss: 0.8,
  /** Speed factor per unit of downhill grade (0.2 grade downhill = 4 % faster), capped below. */
  downhillGain: 0.2,
  downhillCap: 1.08,
  /** Longest horizontal move between collision checks (m); the thinnest wall plus padding is 0.84 m. */
  maxSubstep: 0.2,
  /** Probe spacing for the ground normal (m): about the length of a foot. */
  probe: 0.3,
} as const;

export interface GroundSample {
  /** Ground height under the point. */
  height: number;
  /** Unit surface normal (x, y, z). */
  normal: [number, number, number];
  /** Grade (rise per metre) of the steepest direction, and that direction uphill (unit x, z). */
  grade: number;
  uphill: [number, number];
}

/** Height and surface normal of the ground at (x, z), from central differences of the ground query. */
export function sampleGround(ground: GroundFn, x: number, z: number, y: number, r: number = MOTION.probe): GroundSample {
  const h = ground(x, z, y);
  const gx = (ground(x + r, z, y) - ground(x - r, z, y)) / (2 * r);
  const gz = (ground(x, z + r, y) - ground(x, z - r, y)) / (2 * r);
  const grade = Math.hypot(gx, gz);
  const inv = 1 / Math.sqrt(1 + gx * gx + gz * gz);
  return {
    height: h,
    normal: [-gx * inv, inv, -gz * inv],
    grade,
    uphill: grade > 1e-6 ? [gx / grade, gz / grade] : [0, 0],
  };
}

/**
 * Speed factor for walking with unit direction (dx, dz) on ground with the
 * given sample: slower uphill, a little faster downhill, never more than the cap.
 */
export function slopeSpeedFactor(s: GroundSample, dx: number, dz: number): number {
  const along = s.grade * (s.uphill[0] * dx + s.uphill[1] * dz); // + uphill, − downhill
  if (along >= 0) return Math.max(0.35, 1 - MOTION.uphillLoss * along);
  return Math.min(MOTION.downhillCap, 1 - MOTION.downhillGain * along);
}

export interface MotionState {
  x: number;
  y: number;
  z: number;
  /** Vertical speed (m/s, + up). */
  vy: number;
  /** Horizontal velocity carried through the air (m/s). */
  vx: number;
  vz: number;
  grounded: boolean;
  /** Seconds since leaving the ground (0 while grounded). */
  airTime: number;
}

export interface MotionInput {
  /** Wanted horizontal direction (unit vector, or 0, 0 to stand). */
  dirX: number;
  dirZ: number;
  /** Wanted speed on flat ground (m/s). */
  speed: number;
  /** Take off this step with this vertical speed (only when grounded). */
  jump?: number;
  /** Don't move further than this horizontally this step (walking up to a target). */
  maxDist?: number;
  /**
   * Horizontal velocity to move with this step, on the ground or in the air
   * (a controller with its own momentum and air control). Overrides dir/speed.
   */
  vel?: [number, number];
  /** Gravity for this step (m/s²); MOTION.gravity when left out. */
  gravity?: number;
  /** Body height this step (standing, crouched, sliding), for steppers with a real body shape. */
  height?: number;
}

export interface MotionResult {
  /** Horizontal distance actually covered. */
  moved: number;
  /** Something stopped all or part of the move. */
  blocked: boolean;
  /** Took off this step (jump or walking off a ledge). */
  tookOff: boolean;
  /** Touched down this step, with this downward speed (m/s, > 0). */
  landed: number | null;
  /** Horizontal velocity left after sliding along what blocked the move (physics steppers). */
  vel?: [number, number];
}

/**
 * One motion step: stepMotion below (column checks on the ground and wall
 * queries), or a physics body (game/physics/rapier CharacterPhysics.stepper)
 * with the same contract.
 */
export type MotionStepper = (s: MotionState, input: MotionInput, dt: number, ground: GroundFn, blocked?: BlockedFn) => MotionResult;

export function createMotion(x: number, y: number, z: number): MotionState {
  return { x, y, z, vy: 0, vx: 0, vz: 0, grounded: true, airTime: 0 };
}

/**
 * Advances the character by dt. On the ground the feet follow the ground
 * exactly (no lag, so no sinking uphill or floating downhill), walking speed
 * depends on the slope, ground too steep to climb or a rise higher than a
 * step stops the move like a wall, and ground that drops away faster than a
 * walker can follow turns into a fall. In the air the character keeps its
 * take-off velocity under gravity and lands where its feet meet the ground.
 */
export function stepMotion(s: MotionState, input: MotionInput, dt: number, ground: GroundFn, blocked?: BlockedFn): MotionResult {
  const res: MotionResult = { moved: 0, blocked: false, tookOff: false, landed: null };
  if (dt <= 0) return res;

  if (s.grounded && input.jump && input.jump > 0) {
    s.grounded = false;
    s.vy = input.jump;
    s.airTime = 0;
    res.tookOff = true;
  }

  // horizontal velocity: steered on the ground, carried in the air
  let vx: number, vz: number;
  const wants = input.dirX !== 0 || input.dirZ !== 0;
  if (input.vel) {
    vx = input.vel[0];
    vz = input.vel[1];
  } else if (s.grounded) {
    const k = wants ? input.speed * slopeSpeedFactor(sampleGround(ground, s.x, s.z, s.y), input.dirX, input.dirZ) : 0;
    vx = input.dirX * k;
    vz = input.dirZ * k;
  } else if (res.tookOff) {
    vx = input.dirX * input.speed;
    vz = input.dirZ * input.speed;
  } else {
    vx = s.vx;
    vz = s.vz;
  }
  s.vx = vx;
  s.vz = vz;

  let dist = Math.hypot(vx, vz) * dt;
  if (input.maxDist !== undefined) dist = Math.min(dist, input.maxDist);
  const subs = Math.max(1, Math.ceil(dist / MOTION.maxSubstep));
  const ux = dist > 0 ? vx / Math.hypot(vx, vz) : 0, uz = dist > 0 ? vz / Math.hypot(vx, vz) : 0;
  const sub = dist / subs, subDt = dt / subs;

  for (let i = 0; i < subs; i++) {
    if (sub > 0) {
      // try the full step, then slide along whichever axis is free
      const tries: [number, number][] = [[ux * sub, uz * sub], [ux * sub, 0], [0, uz * sub]];
      let done = false;
      for (const [dx, dz] of tries) {
        if (Math.abs(dx) < 1e-6 && Math.abs(dz) < 1e-6) continue;
        const nx = s.x + dx, nz = s.z + dz;
        if (blocked?.(nx, nz, s.x, s.z, s.y)) continue;
        if (s.grounded) {
          const rise = ground(nx, nz, s.y) - s.y;
          // a wall of ground: too high a step, or a slope steeper than a person can walk up
          if (rise > MOTION.stepUp) continue;
          if (rise > 0.05) {
            const g = sampleGround(ground, nx, nz, s.y);
            const run = Math.hypot(dx, dz);
            if (g.grade * (g.uphill[0] * dx + g.uphill[1] * dz) / run > MOTION.maxGrade) continue;
          }
        } else {
          // in the air: you can't fly into ground that is above your feet
          if (ground(nx, nz, s.y) > s.y + 0.05) continue;
        }
        s.x = nx;
        s.z = nz;
        res.moved += Math.hypot(dx, dz);
        if (dx !== ux * sub || dz !== uz * sub) res.blocked = true;
        done = true;
        break;
      }
      if (!done) {
        res.blocked = true;
        // in the air a wall takes the speed away
        if (!s.grounded) s.vx = s.vz = 0;
      }
    }

    if (s.grounded) {
      const g = ground(s.x, s.z, s.y);
      const drop = s.y - g;
      if (drop <= MOTION.snapGrade * Math.max(sub, 0.05) + MOTION.snapMargin) {
        s.y = g; // feet stay on the ground, up or down
      } else {
        // walked off a ledge: fall, keeping the walking speed
        s.grounded = false;
        s.vy = 0;
        s.airTime = 0;
        res.tookOff = true;
      }
    } else {
      s.airTime += subDt;
      const vy0 = s.vy;
      s.vy -= (input.gravity ?? MOTION.gravity) * subDt;
      s.y += (vy0 + s.vy) * 0.5 * subDt;
      const g = ground(s.x, s.z, s.y + 0.3);
      if (s.y <= g && s.vy <= 0) {
        res.landed = -s.vy;
        s.y = g;
        s.vy = 0;
        s.grounded = true;
        s.airTime = 0;
      }
    }
  }
  return res;
}
