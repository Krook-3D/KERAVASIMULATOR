import { createMotion, MOTION, sampleGround, slopeSpeedFactor, stepMotion, type BlockedFn, type GroundFn, type MotionState } from './groundMotion';

/**
 * The player's movement controller: a small state machine over
 * groundMotion with momentum. Speed builds up and dies down with
 * acceleration, turning gets wider the faster you go, a sharp reversal at
 * speed skids before it turns, and the air keeps what you took off with
 * plus a little steering. Pure and deterministic: input + dt in, state out.
 *
 * States are what the body is doing, for animation and for the parkour moves
 * of the next phase to hook into (a vault starts from 'sprint', a wall run
 * from 'jump', and so on).
 */
export type MoveState = 'idle' | 'walk' | 'jog' | 'sprint' | 'crouch' | 'skid' | 'jump' | 'fall' | 'land' | 'roll';

export const PARKOUR = {
  /** Target speeds on flat ground (m/s). */
  walk: 2.2,
  jog: 5.6,
  sprint: 8.4,
  crouch: 2.0,
  /** Speeding up (m/s²): quick off the mark, slower to reach a full sprint. */
  accelLow: 18,
  accelHigh: 3,
  /** Above this speed acceleration falls from accelLow towards accelHigh. */
  accelKnee: 3,
  /** Slowing down with no input (m/s²), and braking against your own direction. */
  decel: 20,
  brake: 30,
  /** Turn rate of the running direction (rad/s): sharp at a walk, wide at a sprint. */
  turnSlow: 14,
  turnFast: 4.2,
  /** Reversing (more than this angle, radians) above this speed skids to a stop first. */
  skidAngle: 2.2,
  skidSpeed: 5,
  /** Steering in the air (m/s² towards the wanted velocity) and the most it can add. */
  airAccel: 5,
  airMax: 5.6,
  /** Take-off speed (m/s) and the extra a sprinting take-off gets. */
  jump: 5.4,
  sprintJumpBonus: 0.5,
  /** Let go of jump while rising and the rest of the rise is cut to this fraction. */
  jumpCut: 0.5,
  /** Gravity rising and falling (m/s²): falls are a little heavier than rises, which reads as weight. */
  gravityUp: 16,
  gravityDown: 21,
  /** Jump still allowed this long after running off an edge (s), and remembered this long before landing (s). */
  coyote: 0.12,
  buffer: 0.15,
  /** Landing faster than these (m/s, downward) is hard (a stumble) or very hard (a long recovery). */
  hardLand: 9.5,
  veryHardLand: 15,
  /** Recovery after a hard and a very hard landing (s), and how fast you can move meanwhile (fraction). */
  hardRecover: 0.32,
  veryHardRecover: 0.8,
  recoverSpeed: 0.35,
  /** Roll: duration (s), at least this speed (m/s), cooldown (s), and how long before touchdown Q still counts (s). */
  rollTime: 0.6,
  rollMinSpeed: 5.2,
  rollCooldown: 0.25,
  rollWindow: 0.25,
} as const;

export interface MoveInput {
  /** Wanted direction (unit) or 0, 0. */
  dirX: number;
  dirZ: number;
  /** Held keys. */
  sprint: boolean;
  crouch: boolean;
  walk?: boolean;
  jumpHeld: boolean;
  /** Pressed this frame. */
  jumpPressed: boolean;
  rollPressed: boolean;
  /** Walking to a point (E on a spot): arrive there without overshooting. */
  arriveDist?: number;
}

export interface MoveEvents {
  jumped: boolean;
  landed: number | null;
  /** 'roll' when a roll took the landing, otherwise how hard it was. */
  landing: 'soft' | 'hard' | 'veryHard' | 'roll' | null;
  rolled: boolean;
  /** Something stopped the move (a wall). */
  blocked: boolean;
  moved: number;
}

export interface Mover {
  motion: MotionState;
  /** Horizontal velocity (m/s). */
  vx: number;
  vz: number;
  /** Facing (yaw, radians, atan2(x, z)). */
  yaw: number;
  state: MoveState;
  /** Seconds in the current state. */
  stateTime: number;
  /** Time since leaving the ground without jumping (coyote), since jump was pressed (buffer), since roll was pressed. */
  sinceGround: number;
  sinceJumpPress: number;
  sinceRollPress: number;
  /** Jump is held from take-off (variable height); false once released or cut. */
  jumpHolding: boolean;
  /** Recovery left after a landing (s) and the speed fraction meanwhile. */
  recover: number;
  recoverSpeed: number;
  /** Roll in progress: direction and speed. */
  rollDir: [number, number];
  rollSpeed: number;
  rollCool: number;
  /** Took off from a sprint (for animation and the sprint-jump bonus). */
  sprintTakeoff: boolean;
}

export function createMover(x: number, y: number, z: number, yaw = 0): Mover {
  return {
    motion: createMotion(x, y, z), vx: 0, vz: 0, yaw, state: 'idle', stateTime: 0,
    sinceGround: 0, sinceJumpPress: 99, sinceRollPress: 99, jumpHolding: false,
    recover: 0, recoverSpeed: 1, rollDir: [0, 1], rollSpeed: 0, rollCool: 0, sprintTakeoff: false,
  };
}

/** Horizontal speed (m/s). */
export const speedOf = (m: Mover) => Math.hypot(m.vx, m.vz);

function setState(m: Mover, s: MoveState) {
  if (m.state !== s) {
    m.state = s;
    m.stateTime = 0;
  }
}

const angleBetween = (ax: number, az: number, bx: number, bz: number) => {
  const d = Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
  return Math.abs(d);
};

/** Turns (vx, vz) towards (dx, dz) by at most `max` radians, keeping its length. */
function turnTowards(vx: number, vz: number, dx: number, dz: number, max: number): [number, number] {
  const sp = Math.hypot(vx, vz);
  if (sp < 1e-6) return [dx * 1e-6, dz * 1e-6];
  const a = Math.atan2(vx, vz), b = Math.atan2(dx, dz);
  let d = b - a;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  const na = a + Math.max(-max, Math.min(max, d));
  return [Math.sin(na) * sp, Math.cos(na) * sp];
}

/**
 * One step of the controller. Call every frame with that frame's input; long
 * frames are split inside so the result doesn't depend on the frame rate.
 */
export function stepMover(m: Mover, input: MoveInput, dtIn: number, ground: GroundFn, blocked?: BlockedFn): MoveEvents {
  const ev: MoveEvents = { jumped: false, landed: null, landing: null, rolled: false, blocked: false, moved: 0 };
  if (dtIn <= 0) return ev;
  if (input.jumpPressed) m.sinceJumpPress = 0;
  if (input.rollPressed) m.sinceRollPress = 0;
  const chunks = Math.min(10, Math.max(1, Math.ceil(dtIn / (1 / 60))));
  const dt = dtIn / chunks;
  for (let c = 0; c < chunks; c++) {
    stepOnce(m, input, dt, ground, ev, blocked);
    if (input.arriveDist !== undefined && ev.moved >= input.arriveDist - 1e-6) break;
  }
  return ev;
}

function stepOnce(m: Mover, input: MoveInput, dt: number, ground: GroundFn, ev: MoveEvents, blocked?: BlockedFn) {
  const mo = m.motion;
  m.stateTime += dt;
  m.sinceJumpPress += dt;
  m.sinceRollPress += dt;
  if (m.rollCool > 0) m.rollCool -= dt;
  if (m.recover > 0) m.recover -= dt;
  const wants = input.dirX !== 0 || input.dirZ !== 0;
  let jump = 0;

  if (m.state === 'roll') {
    // a roll carries you along its direction whatever the keys say, steering only a little
    if (wants) [m.rollDir[0], m.rollDir[1]] = norm(turnTowards(m.rollDir[0], m.rollDir[1], input.dirX, input.dirZ, 1.5 * dt));
    m.vx = m.rollDir[0] * m.rollSpeed;
    m.vz = m.rollDir[1] * m.rollSpeed;
    if (m.stateTime >= PARKOUR.rollTime) {
      // come out of it running, at no more than a jog unless you sprint on
      const keep = Math.min(m.rollSpeed, input.sprint ? PARKOUR.sprint : PARKOUR.jog);
      m.vx = m.rollDir[0] * keep;
      m.vz = m.rollDir[1] * keep;
      m.rollCool = PARKOUR.rollCooldown;
      setState(m, 'jog');
    }
  } else if (mo.grounded) {
    const sp = speedOf(m);
    // roll from the ground
    if (m.sinceRollPress < PARKOUR.buffer && m.rollCool <= 0 && m.recover <= 0) {
      startRoll(m, wants ? [input.dirX, input.dirZ] : sp > 0.5 ? [m.vx / sp, m.vz / sp] : [Math.sin(m.yaw), Math.cos(m.yaw)], sp);
      m.sinceRollPress = 99;
      ev.rolled = true;
    } else if (m.sinceJumpPress < PARKOUR.buffer && m.recover <= 0 && !input.crouch) {
      m.sprintTakeoff = m.state === 'sprint';
      jump = PARKOUR.jump + (m.sprintTakeoff ? PARKOUR.sprintJumpBonus : 0);
      m.sinceJumpPress = 99;
    } else {
      groundVelocity(m, input, dt, ground);
    }
  } else {
    // coyote time: just ran off an edge, a jump still counts
    if (m.sinceJumpPress < PARKOUR.buffer && m.sinceGround < PARKOUR.coyote && m.state === 'fall' && mo.vy <= 0) {
      jump = PARKOUR.jump;
      m.sinceJumpPress = 99;
    }
    airVelocity(m, input, dt);
    // variable jump height: letting go while rising cuts the rise
    if (m.jumpHolding && !input.jumpHeld) {
      if (mo.vy > 0) mo.vy *= PARKOUR.jumpCut;
      m.jumpHolding = false;
    }
  }

  if (jump > 0) {
    if (!mo.grounded) {
      // a coyote jump: back on the ground for an instant
      mo.grounded = true;
    }
    m.jumpHolding = true;
    m.sinceGround = 99;
    ev.jumped = true;
    setState(m, 'jump');
  }

  const wasGrounded = mo.grounded;
  const gravity = mo.vy > 0 ? PARKOUR.gravityUp : PARKOUR.gravityDown;
  const want = Math.hypot(m.vx, m.vz) * dt;
  const r = stepMotion(mo, { dirX: 0, dirZ: 0, speed: 0, vel: [m.vx, m.vz], jump, gravity, maxDist: input.arriveDist !== undefined ? Math.max(0, input.arriveDist - ev.moved) : undefined }, dt, ground, blocked);
  ev.moved += r.moved;
  if (r.blocked) {
    ev.blocked = true;
    // a wall takes the speed you push into it
    if (want > 1e-6) {
      const k = Math.min(1, r.moved / want);
      m.vx *= k;
      m.vz *= k;
    }
    if (!mo.grounded) {
      m.vx = mo.vx;
      m.vz = mo.vz;
    }
  }

  if (wasGrounded && !mo.grounded && jump === 0) {
    m.sinceGround = 0;
    setState(m, 'fall');
  }
  if (!mo.grounded) {
    m.sinceGround += dt;
    if (m.state === 'jump' && mo.vy < 0 && m.stateTime > 0.05) setState(m, 'fall');
  }

  if (r.landed !== null) {
    ev.landed = r.landed;
    m.jumpHolding = false;
    const sp = speedOf(m);
    if (m.sinceRollPress < PARKOUR.rollWindow && m.rollCool <= 0) {
      // a roll takes the landing: no stumble, the speed carries on
      startRoll(m, sp > 0.5 ? [m.vx / sp, m.vz / sp] : [Math.sin(m.yaw), Math.cos(m.yaw)], sp);
      m.sinceRollPress = 99;
      ev.landing = 'roll';
      ev.rolled = true;
    } else if (r.landed >= PARKOUR.veryHardLand) {
      land(m, PARKOUR.veryHardRecover, 0.1);
      ev.landing = 'veryHard';
    } else if (r.landed >= PARKOUR.hardLand) {
      land(m, PARKOUR.hardRecover, 0.45);
      ev.landing = 'hard';
    } else {
      // a normal landing keeps most of the speed; the legs take a little of it
      m.vx *= 0.92;
      m.vz *= 0.92;
      setState(m, 'land');
      m.recover = 0;
      ev.landing = 'soft';
    }
  }

  // which way the body faces: where it is going (on the ground), or the run-up direction in the air
  const sp = speedOf(m);
  if (m.state === 'roll') m.yaw = Math.atan2(m.rollDir[0], m.rollDir[1]);
  else if (sp > 0.3 && mo.grounded) m.yaw = Math.atan2(m.vx, m.vz);
  else if (!mo.grounded && wants && sp < 1) m.yaw = turnYaw(m.yaw, Math.atan2(input.dirX, input.dirZ), 6 * dt);
  else if (mo.grounded && wants && sp <= 0.3) m.yaw = turnYaw(m.yaw, Math.atan2(input.dirX, input.dirZ), 14 * dt);

  // ground states follow the speed and the keys
  if (mo.grounded && m.state !== 'roll' && m.state !== 'jump') {
    const landing = m.state === 'land' && m.stateTime < Math.max(0.12, m.recover);
    if (!landing && m.state !== 'skid') setState(m, groundState(m, input));
    if (m.state === 'skid' && sp < 1.2) setState(m, groundState(m, input));
  }
}

function norm([x, z]: [number, number]): [number, number] {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
}

function turnYaw(from: number, to: number, max: number) {
  let d = to - from;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return from + Math.max(-max, Math.min(max, d));
}

function startRoll(m: Mover, dir: [number, number], speed: number) {
  m.rollDir = norm(dir);
  m.rollSpeed = Math.max(PARKOUR.rollMinSpeed, Math.min(speed, PARKOUR.sprint + 0.5));
  m.recover = 0;
  setState(m, 'roll');
}

function land(m: Mover, recover: number, keep: number) {
  m.vx *= keep;
  m.vz *= keep;
  m.recover = recover;
  m.recoverSpeed = PARKOUR.recoverSpeed;
  setState(m, 'land');
}

function groundState(m: Mover, input: MoveInput): MoveState {
  const sp = speedOf(m);
  if (input.crouch) return 'crouch';
  if (sp < 0.25) return 'idle';
  if (sp > PARKOUR.jog + 0.4) return 'sprint';
  if (sp > PARKOUR.walk + 0.6) return 'jog';
  return 'walk';
}

/** Target speed for the keys held, before the slope. */
function targetSpeed(m: Mover, input: MoveInput): number {
  let v: number = input.crouch ? PARKOUR.crouch : input.sprint ? PARKOUR.sprint : input.walk ? PARKOUR.walk : PARKOUR.jog;
  if (m.recover > 0) v *= m.recoverSpeed;
  if (input.arriveDist !== undefined) v = Math.min(v, Math.max(1.2, input.arriveDist * 4));
  return v;
}

function groundVelocity(m: Mover, input: MoveInput, dt: number, ground: GroundFn) {
  const sp = speedOf(m);
  const wants = input.dirX !== 0 || input.dirZ !== 0;
  if (!wants) {
    const ns = Math.max(0, sp - PARKOUR.decel * dt);
    const k = sp > 0 ? ns / sp : 0;
    m.vx *= k;
    m.vz *= k;
    return;
  }
  const slope = slopeSpeedFactor(sampleGround(ground, m.motion.x, m.motion.z, m.motion.y), input.dirX, input.dirZ);
  const target = targetSpeed(m, input) * slope;
  const off = sp > 0.3 ? angleBetween(m.vx, m.vz, input.dirX, input.dirZ) : 0;

  // a hard reversal at speed: plant the feet and skid first
  if (m.state === 'skid' || (off > PARKOUR.skidAngle && sp > PARKOUR.skidSpeed)) {
    setState(m, 'skid');
    const ns = Math.max(0, sp - PARKOUR.brake * dt);
    const k = sp > 0 ? ns / sp : 0;
    m.vx *= k;
    m.vz *= k;
    return;
  }
  // turn the running direction, wider the faster you go
  const f = Math.min(1, Math.max(0, (sp - PARKOUR.walk) / (PARKOUR.sprint - PARKOUR.walk)));
  const turn = (PARKOUR.turnSlow + (PARKOUR.turnFast - PARKOUR.turnSlow) * f) * dt;
  let [vx, vz] = sp < 0.3 ? [input.dirX * sp, input.dirZ * sp] : turnTowards(m.vx, m.vz, input.dirX, input.dirZ, turn);
  // speed up (slower near the top) or slow down to the target
  let ns: number;
  if (sp < target) {
    const accel = sp < PARKOUR.accelKnee ? PARKOUR.accelLow : PARKOUR.accelHigh + (PARKOUR.accelLow - PARKOUR.accelHigh) * Math.max(0, 1 - (sp - PARKOUR.accelKnee) / (PARKOUR.sprint - PARKOUR.accelKnee));
    ns = Math.min(target, sp + accel * dt);
  } else {
    ns = Math.max(target, sp - PARKOUR.decel * dt);
  }
  // turning sharply costs some speed
  const lost = sp > 0.3 ? angleBetween(vx, vz, input.dirX, input.dirZ) : 0;
  if (lost > 0.6) ns = Math.min(ns, Math.max(PARKOUR.walk, ns * (1 - 2 * dt * (lost / Math.PI))));
  const l = Math.hypot(vx, vz);
  if (l < 1e-6) {
    vx = input.dirX;
    vz = input.dirZ;
  } else {
    vx /= l;
    vz /= l;
  }
  m.vx = vx * ns;
  m.vz = vz * ns;
}

function airVelocity(m: Mover, input: MoveInput, dt: number) {
  if (input.dirX === 0 && input.dirZ === 0) return;
  // steer towards the wanted direction a little; never faster than you took off or airMax
  const cap = Math.max(PARKOUR.airMax, speedOf(m));
  const wx = input.dirX * cap, wz = input.dirZ * cap;
  let dx = wx - m.vx, dz = wz - m.vz;
  const d = Math.hypot(dx, dz), step = PARKOUR.airAccel * dt;
  if (d > step) {
    dx *= step / d;
    dz *= step / d;
  }
  m.vx += dx;
  m.vz += dz;
  const sp = speedOf(m);
  if (sp > cap) {
    m.vx *= cap / sp;
    m.vz *= cap / sp;
  }
}

/** Resets the controller at a new place (teleport, door, respawn). */
export function placeMover(m: Mover, x: number, y: number, z: number) {
  m.motion = createMotion(x, y, z);
  m.vx = m.vz = 0;
  m.recover = 0;
  m.jumpHolding = false;
  setState(m, 'idle');
}

export { MOTION };
