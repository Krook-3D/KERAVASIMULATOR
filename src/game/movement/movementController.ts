import { createMotion, MOTION, sampleGround, slopeSpeedFactor, stepMotion, type BlockedFn, type GroundFn, type MotionState, type MotionStepper } from './groundMotion';
import { airMantle, chooseGroundMove, climbUpFrom, findLedge, ledgeAt, PK, reachFor, traversalAt, wallJumpVelocity, wallRunContact, type Ledge, type Traversal, type TraversalKind, type WallContact } from '../parkour/moves';
import { freeSpot, senseAhead, roomAt, wallNormal } from '../parkour/sense';
import { BODY } from '../parkour/solids';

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
export type MoveState = 'idle' | 'walk' | 'jog' | 'sprint' | 'crouch' | 'skid' | 'jump' | 'fall' | 'land' | 'roll' | 'slide' | 'vault' | 'mantle' | 'climb' | 'hang' | 'wallrun' | 'tumble' | 'getup';

export const PARKOUR = {
  /** Top speed (m/s) along a narrow top (a wall's coping, a barrier), and the width (m) under which a top counts as narrow. */
  balanceSpeed: 3.2,
  narrowWidth: 0.6,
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
  /**
   * Knocked down: running into a wall faster than this (m/s lost in a step)
   * or a very hard landing puts the body on the ground (a ragdoll, see
   * game/physics). The physics hands control back with endTumble; if nothing
   * does, the controller stands up by itself after tumbleMax (s). Getting up
   * takes getupTime (s).
   */
  bonkSpeed: 6.5,
  tumbleMax: 3.5,
  getupTime: 1.4,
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
  /** Freestyle modifier (F): flashier variants of moves (a kong vault instead of a speed vault). */
  freestyle?: boolean;
}

/** A parkour move that started this step (for sounds, animation and scoring). */
export type MoveAction = TraversalKind | 'grab' | 'wallrun' | 'walljump' | 'slide' | 'drop' | 'knockdown';

export interface MoveEvents {
  jumped: boolean;
  landed: number | null;
  /** 'roll' when a roll took the landing, otherwise how hard it was. */
  landing: 'soft' | 'hard' | 'veryHard' | 'roll' | null;
  rolled: boolean;
  /** Something stopped the move (a wall). */
  blocked: boolean;
  moved: number;
  action: MoveAction | null;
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
  /** A traversal in progress (vault, climb…), the ledge hung from, the wall run along. */
  trav: Traversal | null;
  ledge: Ledge | null;
  wall: (WallContact & { t: number }) | null;
  /** Wall jumps and wall runs since the last landing, and the pause before the next wall move / grab (s). */
  wallJumps: number;
  wallRuns: number;
  wallCool: number;
  grabCool: number;
  /** Crouch key held last step (a slide starts on the press), and time sliding (s). */
  prevCrouch: boolean;
  slideT: number;
  /** Knocked down: the velocity the body went down with (m/s), and why. */
  knock: { vx: number; vy: number; vz: number; cause: 'landing' | 'wall' | 'hit' } | null;
  /** 0–1: how much the feet are on a narrow top (balancing), eased in and out. */
  narrow: number;
}

export function createMover(x: number, y: number, z: number, yaw = 0): Mover {
  return {
    motion: createMotion(x, y, z), vx: 0, vz: 0, yaw, state: 'idle', stateTime: 0,
    sinceGround: 0, sinceJumpPress: 99, sinceRollPress: 99, jumpHolding: false,
    recover: 0, recoverSpeed: 1, rollDir: [0, 1], rollSpeed: 0, rollCool: 0, sprintTakeoff: false,
    trav: null, ledge: null, wall: null, wallJumps: 0, wallRuns: 0, wallCool: 0, grabCool: 0, prevCrouch: false, slideT: 0, knock: null, narrow: 0,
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
export function stepMover(m: Mover, input: MoveInput, dtIn: number, ground: GroundFn, blocked?: BlockedFn, motion: MotionStepper = stepMotion): MoveEvents {
  const ev: MoveEvents = { jumped: false, landed: null, landing: null, rolled: false, blocked: false, moved: 0, action: null };
  if (dtIn <= 0) return ev;
  if (input.jumpPressed) m.sinceJumpPress = 0;
  if (input.rollPressed) m.sinceRollPress = 0;
  const chunks = Math.min(10, Math.max(1, Math.ceil(dtIn / (1 / 60))));
  const dt = dtIn / chunks;
  for (let c = 0; c < chunks; c++) {
    stepOnce(m, input, dt, ground, ev, blocked, motion);
    if (input.arriveDist !== undefined && ev.moved >= input.arriveDist - 1e-6) break;
  }
  return ev;
}

const TRAV_STATE: Record<TraversalKind, MoveState> = { vault: 'vault', kong: 'vault', mantle: 'mantle', climb: 'climb', wallClimb: 'climb', climbUp: 'climb' };

const noWalls: BlockedFn = () => false;

/** Body height for the state: low in a slide, lower crouching. */
function bodyHeight(m: Mover, input: MoveInput) {
  if (m.state === 'slide') return BODY.slide;
  if (m.state === 'crouch' || (input.crouch && m.motion.grounded)) return BODY.crouch;
  return BODY.stand;
}

/** Facing or running direction (unit), or the keys' direction if any are held. */
function headingOf(m: Mover, input: MoveInput): [number, number] {
  if (input.dirX !== 0 || input.dirZ !== 0) return [input.dirX, input.dirZ];
  const sp = speedOf(m);
  if (sp > 0.5) return [m.vx / sp, m.vz / sp];
  return [Math.sin(m.yaw), Math.cos(m.yaw)];
}

function startTraversal(m: Mover, tr: Traversal, ev: MoveEvents) {
  m.trav = tr;
  m.sinceJumpPress = 99;
  m.jumpHolding = false;
  m.motion.grounded = false;
  m.motion.vy = 0;
  m.yaw = Math.atan2(tr.dir[0], tr.dir[1]);
  setState(m, TRAV_STATE[tr.kind]);
  ev.action = tr.kind;
}

function stepTraversal(m: Mover, dt: number, ev: MoveEvents) {
  const tr = m.trav!;
  const mo = m.motion;
  tr.t += dt;
  const k = Math.min(1, tr.t / tr.dur);
  const [x, y, z] = traversalAt(tr, k);
  ev.moved += Math.hypot(x - mo.x, z - mo.z);
  // velocity of the path, for the animation and for what comes after
  const inv = 1 / Math.max(dt, 1e-6);
  m.vx = (x - mo.x) * inv;
  m.vz = (z - mo.z) * inv;
  mo.vy = (y - mo.y) * inv;
  mo.x = x;
  mo.y = y;
  mo.z = z;
  if (k < 1) return;
  m.trav = null;
  mo.vy = 0;
  if (tr.thenHang) {
    m.ledge = tr.thenHang;
    m.vx = m.vz = 0;
    mo.grounded = false;
    setState(m, 'hang');
    return;
  }
  mo.grounded = true;
  mo.airTime = 0;
  m.vx = tr.dir[0] * tr.exitSpeed;
  m.vz = tr.dir[1] * tr.exitSpeed;
  m.wallJumps = m.wallRuns = 0;
  setState(m, tr.exitSpeed > PARKOUR.jog + 0.4 ? 'sprint' : tr.exitSpeed > 0.25 ? 'jog' : 'idle');
}

function stepHang(m: Mover, input: MoveInput, dt: number, ground: GroundFn, blocked: BlockedFn, ev: MoveEvents) {
  const l = m.ledge!;
  const mo = m.motion;
  m.vx = m.vz = 0;
  mo.vy = 0;
  mo.grounded = false;
  m.yaw = Math.atan2(l.dx, l.dz);
  const fwd = input.dirX * l.dx + input.dirZ * l.dz;
  const crouchPress = input.crouch && !m.prevCrouch;
  if (m.sinceJumpPress < PARKOUR.buffer && fwd < -0.5) {
    // kick off backwards, away from the wall
    m.ledge = null;
    m.vx = -l.dx * PK.wallJumpPush;
    m.vz = -l.dz * PK.wallJumpPush;
    mo.vy = PK.wallJumpUp;
    m.sinceJumpPress = 99;
    m.jumpHolding = true;
    m.grabCool = 0.35;
    m.yaw = Math.atan2(-l.dx, -l.dz);
    setState(m, 'jump');
    ev.jumped = true;
    ev.action = 'walljump';
    return;
  }
  if (m.sinceJumpPress < PARKOUR.buffer || (fwd > 0.7 && m.stateTime > 0.25)) {
    m.ledge = null;
    startTraversal(m, climbUpFrom(l), ev);
    return;
  }
  if (crouchPress) {
    // let go
    m.ledge = null;
    m.grabCool = 0.45;
    setState(m, 'fall');
    ev.action = 'drop';
    return;
  }
  // shimmy along the ledge
  const rx = l.dz, rz = -l.dx;
  const side = input.dirX * rx + input.dirZ * rz;
  if (Math.abs(side) > 0.3) {
    const step = Math.sign(side) * PK.shimmy * dt;
    const next = ledgeAt(ground, blocked, l, l.x + rx * step, l.z + rz * step);
    if (next) {
      ev.moved += Math.abs(step);
      m.ledge = next;
      mo.x = next.x;
      mo.z = next.z;
      mo.y = next.top - PK.hang;
    }
  }
}

function stepOnce(m: Mover, input: MoveInput, dt: number, ground: GroundFn, ev: MoveEvents, blockedIn: BlockedFn | undefined, motion: MotionStepper) {
  const mo = m.motion;
  const walls = blockedIn ?? noWalls;
  m.stateTime += dt;
  m.sinceJumpPress += dt;
  m.sinceRollPress += dt;
  if (m.rollCool > 0) m.rollCool -= dt;
  if (m.recover > 0) m.recover -= dt;
  if (m.wallCool > 0) m.wallCool -= dt;
  if (m.grabCool > 0) m.grabCool -= dt;
  const crouchPress = input.crouch && !m.prevCrouch;
  const done = () => {
    m.prevCrouch = input.crouch;
  };
  if (m.trav) {
    stepTraversal(m, dt, ev);
    return done();
  }
  if (m.state === 'hang' && m.ledge) {
    stepHang(m, input, dt, ground, walls, ev);
    return done();
  }
  if (m.state === 'tumble') {
    // the body is down: physics moves it (game/physics/tumble), the keys do nothing
    m.vx = m.vz = 0;
    if (m.stateTime >= PARKOUR.tumbleMax) endTumble(m, m.motion.x, m.motion.y, m.motion.z, m.yaw);
    return done();
  }
  if (mo.grounded && m.state !== 'wallrun') unstick(m, ground, walls, Math.min(BODY.crouch, bodyHeight(m, input)));
  if (m.state === 'getup') {
    m.vx = m.vz = 0;
    m.motion.vy = 0;
    m.motion.grounded = true;
    m.motion.y = ground(m.motion.x, m.motion.z, m.motion.y + MOTION.stepUp);
    if (m.stateTime >= PARKOUR.getupTime) setState(m, standOrCrouch(m, input, walls));
    return done();
  }
  const wants = input.dirX !== 0 || input.dirZ !== 0;
  let jump = 0;
  const h = bodyHeight(m, input);
  const blocked: BlockedFn = (x, z, fx, fz, y, hh) => walls(x, z, fx, fz, y, hh ?? h);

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
    } else if (m.sinceJumpPress < PARKOUR.buffer && m.recover <= 0 && (!input.crouch || m.state === 'slide')) {
      // Space is contextual: over, onto or up an obstacle ahead, otherwise a jump
      const dir = headingOf(m, input);
      const tr = m.state === 'slide' ? null : chooseGroundMove(senseAhead(ground, walls, mo.x, mo.y, mo.z, dir[0], dir[1], reachFor(sp)), mo.x, mo.y, mo.z, dir, sp, !!input.freestyle);
      if (tr) {
        startTraversal(m, tr, ev);
        return done();
      }
      m.sprintTakeoff = m.state === 'sprint' || (m.state === 'slide' && sp > PARKOUR.jog);
      jump = PARKOUR.jump + (m.sprintTakeoff ? PARKOUR.sprintJumpBonus : 0);
      m.sinceJumpPress = 99;
    } else if (crouchPress && sp >= PK.slideSpeed && m.recover <= 0 && m.state !== 'slide') {
      setState(m, 'slide');
      m.slideT = 0;
      ev.action = 'slide';
      slideVelocity(m, input, dt, ground);
    } else if (m.state === 'slide') {
      slideVelocity(m, input, dt, ground);
    } else {
      groundVelocity(m, input, dt, ground);
    }
  } else {
    const sp = speedOf(m);
    // coyote time: just ran off an edge, a jump still counts
    if (m.sinceJumpPress < PARKOUR.buffer && m.sinceGround < PARKOUR.coyote && m.state === 'fall' && mo.vy <= 0) {
      jump = PARKOUR.jump;
      m.sinceJumpPress = 99;
    }
    if (m.state === 'wallrun' && m.wall) {
      if (wallRunStep(m, input, dt, walls, ev)) return done();
    } else if (jump === 0) {
      // hands catch a ledge in reach
      if (m.grabCool <= 0 && mo.vy < 2.5 && (wants || sp > 1)) {
        const dir = headingOf(m, input);
        const ledge = findLedge(ground, walls, mo.x, mo.y, mo.z, dir);
        const catchTop = ledge ? null : airMantle(ground, walls, mo.x, mo.y, mo.z, dir);
        if (catchTop) {
          startTraversal(m, catchTop, ev);
          return done();
        }
        if (ledge) {
          m.ledge = ledge;
          mo.x = ledge.x;
          mo.z = ledge.z;
          mo.y = ledge.top - PK.hang;
          m.vx = m.vz = 0;
          mo.vy = 0;
          m.jumpHolding = false;
          m.yaw = Math.atan2(ledge.dx, ledge.dz);
          setState(m, 'hang');
          ev.action = 'grab';
          return done();
        }
      }
      // Space against a wall: kick off it
      if (m.sinceJumpPress < PARKOUR.buffer && m.wallJumps < PK.wallJumps && m.wallCool <= 0) {
        const n = wallNormal(walls, mo.x, mo.y, mo.z, 0.45);
        if (n) {
          [m.vx, m.vz] = wallJumpVelocity(m.vx, m.vz, n[0], n[1]);
          mo.vy = PK.wallJumpUp;
          m.wallJumps++;
          m.wallCool = 0.2;
          m.sinceJumpPress = 99;
          m.jumpHolding = true;
          ev.jumped = true;
          ev.action = 'walljump';
          setState(m, 'jump');
        }
      }
      // sprinting along a wall in the air: run on it
      if (input.sprint && m.wallCool <= 0 && m.wallRuns < 2 && mo.airTime > 0.05 && (m.state === 'jump' || m.state === 'fall')) {
        const c = wallRunContact(walls, mo.x, mo.y, mo.z, m.vx, m.vz);
        if (c) {
          m.wall = { ...c, t: 0 };
          m.wallRuns++;
          mo.vy = Math.max(mo.vy, PK.wallRunLift);
          m.jumpHolding = false;
          setState(m, 'wallrun');
          ev.action = 'wallrun';
        }
      }
      if (m.state !== 'wallrun') airVelocity(m, input, dt);
    }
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
  const gravity = m.state === 'wallrun' ? PK.wallRunGravity : mo.vy > 0 ? PARKOUR.gravityUp : PARKOUR.gravityDown;
  const want = Math.hypot(m.vx, m.vz) * dt;
  const r = motion(mo, { dirX: 0, dirZ: 0, speed: 0, vel: [m.vx, m.vz], jump, gravity, height: h, maxDist: input.arriveDist !== undefined ? Math.max(0, input.arriveDist - ev.moved) : undefined }, dt, ground, blocked);
  ev.moved += r.moved;
  if (r.blocked) {
    ev.blocked = true;
    // running flat out into a wall: bounced off it onto the ground
    const lost = want > 1e-6 ? (1 - Math.min(1, r.moved / want)) * Math.hypot(m.vx, m.vz) : 0;
    if (lost >= PARKOUR.bonkSpeed && m.state !== 'slide' && m.state !== 'wallrun') {
      const sp0 = Math.hypot(m.vx, m.vz);
      knockDown(m, -m.vx / sp0 * 2.4, 1.4, -m.vz / sp0 * 2.4, 'wall', ev);
      return done();
    }
    // a wall takes the speed you push into it
    if (r.vel) {
      // a body that slid along the wall keeps the speed along it
      m.vx = r.vel[0];
      m.vz = r.vel[1];
    } else if (want > 1e-6) {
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
    m.wallJumps = m.wallRuns = 0;
    m.wall = null;
    const sp = speedOf(m);
    if (m.sinceRollPress < PARKOUR.rollWindow && m.rollCool <= 0) {
      // a roll takes the landing: no stumble, the speed carries on
      startRoll(m, sp > 0.5 ? [m.vx / sp, m.vz / sp] : [Math.sin(m.yaw), Math.cos(m.yaw)], sp);
      m.sinceRollPress = 99;
      ev.landing = 'roll';
      ev.rolled = true;
    } else if (r.landed >= PARKOUR.veryHardLand) {
      // too hard for the legs: down onto the ground, carried on a little by the speed
      ev.landing = 'veryHard';
      knockDown(m, m.vx * 0.5, -r.landed * 0.25, m.vz * 0.5, 'landing', ev);
      return done();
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
  else if (m.state === 'wallrun' && sp > 0.3) m.yaw = Math.atan2(m.vx, m.vz);
  else if (sp > 0.3 && mo.grounded) m.yaw = Math.atan2(m.vx, m.vz);
  else if (!mo.grounded && wants && sp < 1) m.yaw = turnYaw(m.yaw, Math.atan2(input.dirX, input.dirZ), 6 * dt);
  else if (mo.grounded && wants && sp <= 0.3) m.yaw = turnYaw(m.yaw, Math.atan2(input.dirX, input.dirZ), 14 * dt);

  // ground states follow the speed and the keys
  if (mo.grounded && m.state !== 'roll' && m.state !== 'jump') {
    if (m.state === 'slide') {
      m.slideT += dt;
      if (m.slideT > PK.slideTime || sp < PK.slideEnd || !input.crouch) setState(m, standOrCrouch(m, input, walls));
    } else {
      const landing = m.state === 'land' && m.stateTime < Math.max(0.12, m.recover);
      if (!landing && m.state !== 'skid') setState(m, standOrCrouch(m, input, walls));
      if (m.state === 'skid' && sp < 1.2) setState(m, standOrCrouch(m, input, walls));
    }
  }
  done();
}

/** The ground state, but staying crouched under something too low to stand up in. */
function standOrCrouch(m: Mover, input: MoveInput, walls: BlockedFn): MoveState {
  const s = groundState(m, input);
  if (s !== 'crouch' && !roomAt(walls, m.motion.x, m.motion.z, m.motion.y)) return 'crouch';
  return s;
}

/** On a wall: run along it. Returns true when the step is fully handled (jumped off). */
function wallRunStep(m: Mover, input: MoveInput, dt: number, walls: BlockedFn, ev: MoveEvents): boolean {
  const w = m.wall!;
  const mo = m.motion;
  w.t += dt;
  const along = Math.max(PK.wallRunSpeed, m.vx * w.tx + m.vz * w.tz);
  if (m.sinceJumpPress < PARKOUR.buffer) {
    // jump off, away from the wall and on along it
    m.vx = w.tx * along * 0.85 + w.nx * PK.wallJumpPush;
    m.vz = w.tz * along * 0.85 + w.nz * PK.wallJumpPush;
    mo.vy = PK.wallJumpUp;
    m.wall = null;
    m.wallCool = 0.3;
    m.sinceJumpPress = 99;
    m.jumpHolding = true;
    ev.jumped = true;
    ev.action = 'walljump';
    setState(m, 'jump');
    return false;
  }
  const c = w.t < PK.wallRunTime && input.sprint ? wallRunContact(walls, mo.x, mo.y, mo.z, w.tx * along, w.tz * along) : null;
  if (!c) {
    // ran out of wall (or time): fall on, carrying the speed
    m.wall = null;
    m.wallCool = 0.35;
    setState(m, 'fall');
    return false;
  }
  m.wall = { ...c, t: w.t };
  m.vx = c.tx * along;
  m.vz = c.tz * along;
  return false;
}

function slideVelocity(m: Mover, input: MoveInput, dt: number, ground: GroundFn) {
  const sp = speedOf(m);
  if (sp < 1e-6) return;
  let dx = m.vx / sp, dz = m.vz / sp;
  // a little steering, and the slope: downhill keeps a slide going
  if (input.dirX !== 0 || input.dirZ !== 0) [dx, dz] = norm(turnTowards(dx, dz, input.dirX, input.dirZ, 1.2 * dt));
  const g = sampleGround(ground, m.motion.x, m.motion.z, m.motion.y);
  const downhill = -g.grade * (g.uphill[0] * dx + g.uphill[1] * dz);
  const ns = Math.max(0, sp + (9.81 * downhill * 0.6 - PK.slideFriction) * dt);
  m.vx = dx * ns;
  m.vz = dz * ns;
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

/**
 * Is the body standing on a narrow top: the ground drops away on both sides
 * across the heading (a wall's coping, a barrier, a beam)? Read from the
 * ground query alone, so any narrow solid counts.
 */
export function onNarrowTop(ground: GroundFn, x: number, y: number, z: number, hx: number, hz: number): boolean {
  const off = PARKOUR.narrowWidth / 2;
  const px = -hz, pz = hx;
  const drop = (k: number) => ground(x + px * off * k, z + pz * off * k, y) < y - 0.3;
  // the feet must be on something the ground query knows about (not a surface only the physics sees)
  return ground(x, z, y) > y - 0.1 && drop(1) && drop(-1);
}

function groundVelocity(m: Mover, input: MoveInput, dt: number, ground: GroundFn) {
  const [hx, hz] = headingOf(m, input);
  const narrow = onNarrowTop(ground, m.motion.x, m.motion.y, m.motion.z, hx, hz) ? 1 : 0;
  m.narrow += (narrow - m.narrow) * Math.min(1, dt * 6);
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
  let target = targetSpeed(m, input) * slope;
  // along a narrow top: careful steps, no sprinting and no skidding turns
  if (narrow) target = Math.min(target, PARKOUR.balanceSpeed);
  const off = sp > 0.3 ? angleBetween(m.vx, m.vz, input.dirX, input.dirZ) : 0;

  // a hard reversal at speed: plant the feet and skid first
  if (!narrow && (m.state === 'skid' || (off > PARKOUR.skidAngle && sp > PARKOUR.skidSpeed))) {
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

/**
 * Puts the body on the ground (a ragdoll takes over the animation and moves
 * it). `vx, vy, vz` is the velocity it goes down with. Also for outside hits.
 */
export function knockDown(m: Mover, vx: number, vy: number, vz: number, cause: 'landing' | 'wall' | 'hit', ev?: MoveEvents) {
  m.trav = null;
  m.ledge = null;
  m.wall = null;
  m.vx = m.vz = 0;
  m.motion.vy = 0;
  m.jumpHolding = false;
  m.knock = { vx, vy, vz, cause };
  setState(m, 'tumble');
  if (ev) ev.action = 'knockdown';
}

/** The body has come to rest at (x, y, z) lying along `yaw`: get up from there. */
export function endTumble(m: Mover, x: number, y: number, z: number, yaw: number) {
  if (m.state !== 'tumble') return;
  m.motion = createMotion(x, y, z);
  m.yaw = yaw;
  m.knock = null;
  m.recover = PARKOUR.getupTime;
  m.recoverSpeed = PARKOUR.recoverSpeed;
  setState(m, 'getup');
}

/**
 * A body on the ground inside something solid even crouched (or as low as it is, sliding) (a ragdoll came to
 * rest with the hips against a trunk, a teleport onto a post) could not move at
 * all, since every step from inside is blocked: step it out to the nearest free
 * spot. Nothing happens for a body that fits where it is.
 */
function unstick(m: Mover, ground: GroundFn, walls: BlockedFn, height: number) {
  const mo = m.motion;
  const to = freeSpot(walls, mo.x, mo.z, mo.y, height);
  if (!to) return;
  mo.x = to[0];
  mo.z = to[1];
  mo.y = ground(to[0], to[1], mo.y + MOTION.stepUp);
}

/** Resets the controller at a new place (teleport, door, respawn). */
export function placeMover(m: Mover, x: number, y: number, z: number) {
  m.motion = createMotion(x, y, z);
  m.vx = m.vz = 0;
  m.recover = 0;
  m.jumpHolding = false;
  m.trav = null;
  m.ledge = null;
  m.wall = null;
  m.knock = null;
  setState(m, 'idle');
}

export { MOTION };
