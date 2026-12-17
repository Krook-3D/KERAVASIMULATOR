import type RAPIER from '@dimforge/rapier3d-compat';
import { MOTION, type BlockedFn, type GroundFn, type MotionInput, type MotionResult, type MotionState, type MotionStepper } from '../../movement/groundMotion';
import { BODY } from '../../parkour/solids';
import type { PhysicsWorld } from './physicsWorld';
import { GROUPS } from './groups';
import type { FloorFn, TerrainStreamer } from './terrainStreamer';

const deg = (d: number) => (d * Math.PI) / 180;

/** The character's capsule and controller settings. */
export const CAPSULE = {
  radius: BODY.radius,
  /** Gap Rapier keeps between the capsule and the world (m); the feet sit this much above the ground. */
  offset: 0.02,
  /** Highest step climbed without a jump: the same as the old motion's step, so the parkour sensing (which calls lower things ground) agrees. */
  stepHeight: MOTION.stepUp,
  /** A step needs this much room on top (m). */
  stepMinWidth: 0.12,
  /** Ground that falls away by up to this much under a walking body is followed (stairs, kerbs, slopes down). */
  snap: 0.35,
  /** Steepest walkable slope (the old maxGrade 1.3 ≈ 52°) and where standing on a slope starts to slide. */
  climb: deg(52),
  slide: deg(62),
  /** A contact whose normal is flatter than this (|ny| below) is a wall, not ground or a ceiling. */
  wallNy: 0.7,
  /** Body mass for pushing loose objects (kg). */
  mass: 72,
} as const;

export interface CharacterPhysicsOpts {
  /** 2D gameplay no-go rules that aren't geometry (the track bed, water). */
  rules?: BlockedFn;
  /** Lowest walking surface: a body found below it is put back on it (a safety net, counted in `rescues`). */
  floor?: FloorFn;
  /** Streamed ground: the chunk under the body is built before it moves. */
  terrain?: TerrainStreamer;
  /** Streamed static colliders: the cells around the body are built before it moves. */
  statics?: { ensure(x: number, z: number): void };
}

/**
 * The player's physical body: a capsule moved by Rapier's kinematic
 * character controller (collide and slide, auto-step, slope limits, snap to
 * ground) plus a kinematic rigid body that follows it, so loose objects and
 * sensors feel the player. It plugs into the movement controller as its
 * motion step: the controller still decides velocities, states and parkour
 * moves; Rapier decides where the body can actually go.
 */
export class CharacterPhysics {
  readonly kcc: RAPIER.KinematicCharacterController;
  /** Parentless capsule the controller moves (teleports are exact, the solver never pushes it). */
  readonly query: RAPIER.Collider;
  /** Kinematic body with the same capsule, for contacts with dynamic bodies and sensors. */
  readonly body: RAPIER.RigidBody;
  readonly bodyCollider: RAPIER.Collider;
  private height = BODY.stand as number;
  private rules?: BlockedFn;
  private floor?: FloorFn;
  private terrain?: TerrainStreamer;
  private statics?: { ensure(x: number, z: number): void };
  private readonly flags: number;
  private readonly pos = { x: 0, y: 0, z: 0 };
  /** Fixed motion steps taken, and times the safety net had to lift the body out of the floor. */
  steps = 0;
  rescues = 0;
  /** The last step's wall contact normal (x, z), if it touched a wall. */
  wallNormal: [number, number] | null = null;

  constructor(private pw: PhysicsWorld, opts: CharacterPhysicsOpts = {}) {
    const R = pw.R;
    this.rules = opts.rules;
    this.floor = opts.floor;
    this.terrain = opts.terrain;
    this.statics = opts.statics;
    this.flags = R.QueryFilterFlags.EXCLUDE_SENSORS;
    const k = pw.world.createCharacterController(CAPSULE.offset);
    k.setUp({ x: 0, y: 1, z: 0 });
    k.enableAutostep(CAPSULE.stepHeight, CAPSULE.stepMinWidth, false);
    k.enableSnapToGround(CAPSULE.snap);
    k.setMaxSlopeClimbAngle(CAPSULE.climb);
    k.setMinSlopeSlideAngle(CAPSULE.slide);
    k.setSlideEnabled(true);
    k.setApplyImpulsesToDynamicBodies(true);
    k.setCharacterMass(CAPSULE.mass);
    this.kcc = k;
    const half = this.half(this.height);
    this.query = pw.add(R.ColliderDesc.capsule(half, CAPSULE.radius), { kind: 'player', material: 'body', tag: 'query' }, GROUPS.playerQuery);
    this.body = pw.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
    this.bodyCollider = pw.add(
      R.ColliderDesc.capsule(half, CAPSULE.radius).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS),
      { kind: 'player', material: 'body', tag: 'body' },
      GROUPS.player,
      this.body,
    );
  }

  private half(h: number) {
    return Math.max(0.02, (h - 2 * CAPSULE.radius) / 2);
  }

  /** Capsule centre height for feet at y. */
  centreY(y: number, h = this.height) {
    return y + CAPSULE.offset + h / 2;
  }

  /** Changes the body height (standing, crouched, sliding), keeping the feet where they are. */
  setHeight(h: number) {
    if (Math.abs(h - this.height) < 1e-4) return;
    this.height = h;
    const half = this.half(h);
    this.query.setHalfHeight(half);
    this.bodyCollider.setHalfHeight(half);
  }

  /** Puts the capsule with its feet at (x, y, z) (a teleport: no collision on the way). */
  place(x: number, y: number, z: number) {
    this.terrain?.ensure(x, z);
    this.statics?.ensure(x, z);
    this.pos.x = x;
    this.pos.y = this.centreY(y);
    this.pos.z = z;
    this.query.setTranslation(this.pos);
  }

  /** Moves the kinematic body to the capsule for the next physics step. */
  syncBody() {
    this.body.setNextKinematicTranslation(this.query.translation());
  }

  /**
   * Asks Rapier how far the capsule at the state's feet can go by (dx, dy,
   * dz). Returns the move and whether it touched ground / a wall.
   */
  private move(s: MotionState, dx: number, dy: number, dz: number) {
    this.place(s.x, s.y, s.z);
    this.kcc.computeColliderMovement(this.query, { x: dx, y: dy, z: dz }, this.flags, GROUPS.characterObstacles);
    const mv = this.kcc.computedMovement();
    let wall: [number, number] | null = null, ceiling = false;
    for (let i = 0; i < this.kcc.numComputedCollisions(); i++) {
      const c = this.kcc.computedCollision(i);
      if (!c) continue;
      const n = c.normal1;
      if (Math.abs(n.y) < CAPSULE.wallNy) {
        const l = Math.hypot(n.x, n.z) || 1;
        wall = [n.x / l, n.z / l];
      } else if (n.y < -CAPSULE.wallNy) ceiling = true;
    }
    return { x: mv.x, y: mv.y, z: mv.z, grounded: this.kcc.computedGrounded(), wall, ceiling };
  }

  /**
   * The movement controller's motion step (same contract as stepMotion):
   * advances `s` by dt with Rapier collision instead of the old column
   * checks. `ground` only feeds the slope speed factor upstream; `blocked`
   * is ignored (walls are colliders now), the 2D rules still apply.
   */
  readonly stepper: MotionStepper = (s: MotionState, input: MotionInput, dt: number, _ground: GroundFn, _blocked?: BlockedFn): MotionResult => {
    const res: MotionResult = { moved: 0, blocked: false, tookOff: false, landed: null };
    if (dt <= 0) return res;
    this.steps++;
    this.wallNormal = null;
    if (input.height !== undefined) this.setHeight(input.height);
    if (s.grounded && input.jump && input.jump > 0) {
      s.grounded = false;
      s.vy = input.jump;
      s.airTime = 0;
      res.tookOff = true;
    }
    let vx = input.vel ? input.vel[0] : input.dirX * input.speed;
    let vz = input.vel ? input.vel[1] : input.dirZ * input.speed;
    if (!input.vel && !s.grounded && !res.tookOff) {
      vx = s.vx;
      vz = s.vz;
    }
    s.vx = vx;
    s.vz = vz;
    let dx = vx * dt, dz = vz * dt;
    const want0 = Math.hypot(dx, dz);
    if (input.maxDist !== undefined && want0 > input.maxDist) {
      const k = input.maxDist / want0;
      dx *= k;
      dz *= k;
    }
    const want = Math.hypot(dx, dz);
    // vertical: stick to the ground when walking, gravity in the air
    const g = input.gravity ?? MOTION.gravity;
    const vy0 = s.vy;
    let dy: number;
    if (s.grounded) dy = -0.02;
    else {
      s.vy -= g * dt;
      dy = (vy0 + s.vy) * 0.5 * dt;
    }
    let r = this.move(s, dx, dy, dz);
    // gameplay no-go areas (tracks, water) that aren't colliders: slide along one axis or stop
    if (this.rules && want > 1e-6 && this.rules(s.x + r.x, s.z + r.z, s.x, s.z)) {
      res.blocked = true;
      const tries: [number, number][] = [[dx, 0], [0, dz], [0, 0]];
      for (const [tx, tz] of tries) {
        r = this.move(s, tx, dy, tz);
        if (!(tx || tz) || !this.rules(s.x + r.x, s.z + r.z, s.x, s.z)) break;
      }
      if (this.rules(s.x + r.x, s.z + r.z, s.x, s.z)) r = { ...r, x: 0, z: 0 };
    }
    s.x += r.x;
    s.y += r.y;
    s.z += r.z;
    res.moved = Math.hypot(r.x, r.z);
    if (r.wall && want > 1e-6) {
      res.blocked = true;
      this.wallNormal = r.wall;
    }
    if (res.blocked) res.vel = [r.x / dt, r.z / dt];
    if (s.grounded) {
      if (!r.grounded) {
        // walked off a ledge: fall, keeping the walking speed
        s.grounded = false;
        s.vy = 0;
        s.airTime = 0;
        res.tookOff = true;
      } else s.vy = 0;
    } else {
      s.airTime += dt;
      if (r.grounded && s.vy <= 0) {
        res.landed = -s.vy;
        s.vy = 0;
        s.grounded = true;
        s.airTime = 0;
      } else if (s.vy > 0 && (r.ceiling || r.y < dy * 0.5)) s.vy = 0; // head against something
      // in the air a wall takes the speed into it and keeps the speed along it
      if (res.blocked && dt > 0) {
        s.vx = r.x / dt;
        s.vz = r.z / dt;
      }
    }
    // safety net: never below the lowest floor
    if (this.floor) {
      const f = this.floor(s.x, s.z);
      if (Number.isFinite(f) && s.y < f - 0.3) {
        s.y = f;
        s.vy = 0;
        s.grounded = true;
        s.airTime = 0;
        this.rescues++;
      }
    }
    this.place(s.x, s.y, s.z);
    return res;
  };

  free() {
    this.pw.world.removeCharacterController(this.kcc);
    this.pw.remove(this.query);
    this.pw.world.removeRigidBody(this.body);
  }
}
