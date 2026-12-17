import type { BlockedFn, GroundFn } from '../movement/groundMotion';
import { endTumble, type Mover } from '../movement/movementController';
import { copyPose, restPose, type Pose } from '../animation/pose';
import { Ragdoll, ragdollPose } from './ragdoll';
import { RapierRagdoll } from './rapier/ragdoll';
import type { PhysicsWorld } from './rapier/physicsWorld';
import type { Joint } from '../animation/pose';

/** What the tumble needs from a ragdoll: the Verlet one indoors, the Rapier one outdoors. */
export interface TumbleBody {
  readonly scale: number;
  step(dt: number, ground: GroundFn, blocked?: BlockedFn): void;
  at(j: Joint): [number, number, number];
  settled(): boolean;
  lying(): { faceDown: boolean; head: [number, number]; hips: [number, number, number] };
  free?(): void;
}

/** The Rapier world to put the body in (outdoors), with the lowest floor for the safety net. */
export interface TumblePhysics {
  pw: PhysicsWorld;
  floor?: (x: number, z: number) => number;
  /** The world is stepped by the caller once per frame (the game); false steps it here (tests). */
  external?: boolean;
}

/**
 * Active ragdoll at the start of a fall: the motors hold the pose the body
 * had (a brace) and fade out over this long (s), then it is a full ragdoll.
 */
export const BRACE = { stiffness: 260, time: 0.35 };
import { freeSpot } from '../parkour/sense';

/**
 * Runs the ragdoll while the movement controller says the body is down
 * ('tumble'): starts it from the pose the body had, moves the controller's
 * root with the hips, and once the body is at rest turns the root to the way
 * it will stand up and hands control back (endTumble → 'getup'). The
 * animation reads `pose` while down and `from` / `faceDown` while getting up.
 */
export class Tumble {
  rd: TumbleBody | null = null;
  /** The ragdoll's shape as a pose seen from the root, every frame while down. */
  readonly pose = restPose();
  /** Its last shape, seen from the getting-up root, and which way up it lay. */
  readonly from = restPose();
  faceDown = true;
  /** Impacts this step (m/s), for sounds: a body hitting the ground. */
  thud = 0;
  private yaw = 0;
  /** The pose the active ragdoll holds at the start (the pose it went down in). */
  private brace = restPose();
  private wasDown = new Set<number>();

  /** Starts the fall from `pose` (the body's pose this frame) at the mover's place; on Rapier bodies and joints when `physics` is given. */
  start(m: Mover, pose: Pose, scale = 1, physics?: TumblePhysics) {
    const k = m.knock ?? { vx: 0, vy: 0, vz: 0, cause: 'hit' as const };
    const mo = m.motion;
    this.yaw = m.yaw;
    const fx = Math.sin(m.yaw), fz = Math.cos(m.yaw);
    // which way the upper body tips: forward over the legs after a landing, back off a wall or a hit
    const tip = k.cause === 'landing' ? 1.8 + Math.hypot(k.vx, k.vz) * 0.25 : -2.6;
    const spin: [number, number, number] = [fx * tip, 0, fz * tip];
    this.rd?.free?.();
    if (physics) {
      const rr = new RapierRagdoll(physics.pw, pose, mo.x, mo.y, mo.z, m.yaw, scale, [k.vx, k.vy, k.vz], spin, { ownsStep: !physics.external, floor: physics.floor });
      copyPose(this.brace, pose);
      rr.setActive(this.brace, BRACE.stiffness);
      this.rd = rr;
    } else this.rd = new Ragdoll(pose, mo.x, mo.y, mo.z, m.yaw, scale, [k.vx, k.vy, k.vz], spin);
    this.wasDown.clear();
    copyPose(this.pose, pose);
  }

  /** One frame while down. Returns false when there is nothing to do (not down). */
  step(m: Mover, dt: number, ground: GroundFn, blocked?: BlockedFn): boolean {
    this.thud = 0;
    if (m.state !== 'tumble' || !this.rd) {
      this.rd?.free?.();
      this.rd = null;
      return false;
    }
    const rd = this.rd;
    const before = ['hips', 'chest', 'head'].map((j) => rd.at(j as 'hips')[1]);
    rd.step(dt, ground, blocked);
    // active → full: the brace fades out
    if (rd instanceof RapierRagdoll && rd.mode === 'active') {
      const left = 1 - rd.t / BRACE.time;
      rd.setActive(left > 0 ? this.brace : null, BRACE.stiffness * Math.max(0, left));
    }
    // a thud the first time the hips, chest or head meet the ground
    ['hips', 'chest', 'head'].forEach((j, i) => {
      const p = rd.at(j as 'hips');
      const g = ground(p[0], p[2], p[1] + 0.3);
      if (p[1] - g < 0.14 && !this.wasDown.has(i)) {
        this.wasDown.add(i);
        this.thud = Math.max(this.thud, Math.abs(before[i]! - p[1]) / Math.max(dt, 1e-3));
      }
    });
    const [hx, hy, hz] = rd.at('hips');
    const gy = ground(hx, hz, hy + 0.3);
    const mo = m.motion;
    mo.x = hx;
    mo.z = hz;
    mo.y = gy;
    ragdollPose(rd, hx, gy, hz, this.yaw, this.pose);
    if (rd.settled()) {
      const l = rd.lying();
      this.faceDown = l.faceDown;
      // stand up facing where the head lay (face down) or where the feet lay (on the back)
      const yaw = l.faceDown ? Math.atan2(l.head[0], l.head[1]) : Math.atan2(-l.head[0], -l.head[1]);
      // get up clear of whatever the body came to rest against (a trunk, a post)
      const free = blocked ? freeSpot(blocked, hx, hz, gy) : null;
      const [ux, uz] = free ?? [hx, hz];
      const uy = free ? ground(ux, uz, gy + 0.6) : gy;
      ragdollPose(rd, ux, uy, uz, yaw, this.from);
      endTumble(m, ux, uy, uz, yaw);
      rd.free?.();
      this.rd = null;
    }
    return true;
  }
}
