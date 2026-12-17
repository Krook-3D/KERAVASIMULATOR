import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { RigFK } from '../../animation/fk';
import { JOINTS, type Joint, type Pose } from '../../animation/pose';
import { BONE_PARENT, REST_JOINTS } from '../../animation/rig';
import type { PhysicsWorld } from './physicsWorld';
import { GROUPS } from './groups';

/**
 * A skeletal ragdoll of Rapier rigid bodies and joints, built on the
 * character's own rig: one body per bone (pelvis, lower torso, chest, head,
 * upper arms, forearms, hands, thighs, shins, feet: 16 bodies), each with
 * its pivot at the bone's joint, so reading the bodies back gives the
 * skeleton's joint positions directly. Elbows and knees are hinges, the
 * rest ball joints, all with angular limits from the rig's conventions.
 *
 * Modes:
 * - 'active': joint motors pull every joint towards a target pose (the
 *   animation's), so the body tries to keep its posture while gravity and
 *   impacts act on it.
 * - 'full': motors off, the body goes wherever the forces take it.
 * (Animated mode is no ragdoll at all: the bodies only exist while down.)
 */
export type RagdollMode = 'active' | 'full';

/** Rapier's joint axes (RawJointAxis): the three angular ones. */
const ANG_X = 3, ANG_Y = 4, ANG_Z = 5;

type Shape =
  | { kind: 'capsule'; to: Joint | [number, number, number]; r: number }
  | { kind: 'box'; half: [number, number, number]; at: [number, number, number] }
  | { kind: 'ball'; r: number; at: [number, number, number] };

interface SegmentDef {
  shape: Shape;
  /** Mass (kg at scale 1). */
  mass: number;
  /** Ball joint limits per axis (rad, the pose's Euler convention), or a hinge about x. */
  joint?: { kind: 'ball'; x: [number, number]; y: [number, number]; z: [number, number] } | { kind: 'hinge'; x: [number, number] };
}

/**
 * The segments. Conventions are the pose's (rig.ts / pose.ts): facing +z,
 * negative x swings a limb forward, positive x bends a knee, negative x an
 * elbow, positive x on the spine leans forward; +z on a left limb moves it
 * out to the left (+x), on a right limb in.
 */
const SEGMENTS: Partial<Record<Joint, SegmentDef>> = {
  hips: { shape: { kind: 'box', half: [0.14, 0.08, 0.1], at: [0, 0.03, 0] }, mass: 11 },
  spine: { shape: { kind: 'capsule', to: 'chest', r: 0.11 }, mass: 9, joint: { kind: 'ball', x: [-0.45, 0.9], y: [-0.6, 0.6], z: [-0.4, 0.4] } },
  chest: { shape: { kind: 'box', half: [0.16, 0.12, 0.1], at: [0, 0.11, -0.005] }, mass: 15, joint: { kind: 'ball', x: [-0.35, 0.6], y: [-0.5, 0.5], z: [-0.3, 0.3] } },
  neck: { shape: { kind: 'ball', r: 0.105, at: [0, 0.2, 0.02] }, mass: 5.5, joint: { kind: 'ball', x: [-0.7, 0.8], y: [-1.1, 1.1], z: [-0.6, 0.6] } },
  upperArmL: { shape: { kind: 'capsule', to: 'forearmL', r: 0.05 }, mass: 2.2, joint: { kind: 'ball', x: [-2.2, 0.8], y: [-1.0, 1.0], z: [-0.2, 1.7] } },
  upperArmR: { shape: { kind: 'capsule', to: 'forearmR', r: 0.05 }, mass: 2.2, joint: { kind: 'ball', x: [-2.2, 0.8], y: [-1.0, 1.0], z: [-1.7, 0.2] } },
  forearmL: { shape: { kind: 'capsule', to: 'handL', r: 0.043 }, mass: 1.4, joint: { kind: 'hinge', x: [-2.5, 0] } },
  forearmR: { shape: { kind: 'capsule', to: 'handR', r: 0.043 }, mass: 1.4, joint: { kind: 'hinge', x: [-2.5, 0] } },
  handL: { shape: { kind: 'box', half: [0.025, 0.075, 0.045], at: [0, -0.07, 0] }, mass: 0.5, joint: { kind: 'ball', x: [-1.0, 1.0], y: [-0.4, 0.4], z: [-0.5, 0.5] } },
  handR: { shape: { kind: 'box', half: [0.025, 0.075, 0.045], at: [0, -0.07, 0] }, mass: 0.5, joint: { kind: 'ball', x: [-1.0, 1.0], y: [-0.4, 0.4], z: [-0.5, 0.5] } },
  thighL: { shape: { kind: 'capsule', to: 'shinL', r: 0.075 }, mass: 8, joint: { kind: 'ball', x: [-2.1, 0.6], y: [-0.6, 0.6], z: [-0.3, 1.0] } },
  thighR: { shape: { kind: 'capsule', to: 'shinR', r: 0.075 }, mass: 8, joint: { kind: 'ball', x: [-2.1, 0.6], y: [-0.6, 0.6], z: [-1.0, 0.3] } },
  shinL: { shape: { kind: 'capsule', to: 'footL', r: 0.055 }, mass: 3.5, joint: { kind: 'hinge', x: [0, 2.5] } },
  shinR: { shape: { kind: 'capsule', to: 'footR', r: 0.055 }, mass: 3.5, joint: { kind: 'hinge', x: [0, 2.5] } },
  footL: { shape: { kind: 'box', half: [0.05, 0.04, 0.12], at: [0, -0.035, 0.07] }, mass: 1.1, joint: { kind: 'ball', x: [-0.7, 0.9], y: [-0.3, 0.3], z: [-0.3, 0.3] } },
  footR: { shape: { kind: 'box', half: [0.05, 0.04, 0.12], at: [0, -0.035, 0.07] }, mass: 1.1, joint: { kind: 'ball', x: [-0.7, 0.9], y: [-0.3, 0.3], z: [-0.3, 0.3] } },
};

/** Points on a segment's surface, in its body space, that the floor check samples (capsule and ball bottoms are added by radius). */
function surfacePoints(j: Joint, s: Shape, sc: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  if (s.kind === 'box') {
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) out.push(new THREE.Vector3((s.at[0] + x * s.half[0]) * sc, (s.at[1] + y * s.half[1]) * sc, (s.at[2] + z * s.half[2]) * sc));
  } else if (s.kind === 'ball') {
    // six points of the sphere: its bottom whichever way it turns
    for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) out.push(new THREE.Vector3((s.at[0] + x * s.r) * sc, (s.at[1] + y * s.r) * sc, (s.at[2] + z * s.r) * sc));
  } else {
    const to = typeof s.to === 'string' ? REST_JOINTS[s.to] : s.to;
    const d = [to[0] - REST_JOINTS[j][0], to[1] - REST_JOINTS[j][1], to[2] - REST_JOINTS[j][2]];
    // the two cap centres, pushed out by the radius in the six axis directions
    for (const k of [0, 1])
      for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const)
        out.push(new THREE.Vector3((d[0]! * k + x * s.r) * sc, (d[1]! * k + y * s.r) * sc, (d[2]! * k + z * s.r) * sc));
  }
  return out;
}

/** Bones with a body ('head' rides on the neck body). */
export const RAGDOLL_BONES = Object.keys(SEGMENTS) as Joint[];

/** Safety limits: faster than this a body is clamped (m/s, rad/s); further than this from the pelvis it has come apart (m). */
const MAX_LIN = 30;
const MAX_ANG = 25;
const MAX_SPREAD = 2.2;
/** Joint friction (1/s, a velocity motor towards 0) that every joint has, active or not. */
const JOINT_FRICTION = 4;

const up = new THREE.Vector3(0, 1, 0);
const tv = new THREE.Vector3();
const tq = new THREE.Quaternion();
const tq2 = new THREE.Quaternion();
const te = new THREE.Euler();

export interface RagdollOpts {
  /** Step the world in `step` (tests and scenes without a game loop); the game steps it once per frame itself. */
  ownsStep?: boolean;
  /** Lowest floor under (x, z): a body found below it is lifted back (never through the ground). */
  floor?: (x: number, z: number) => number;
}

export class RapierRagdoll {
  readonly bodies = new Map<Joint, RAPIER.RigidBody>();
  /** Points on each segment's surface (body space) that must stay above the floor: the safety net checks these. */
  private feet = new Map<Joint, THREE.Vector3[]>();
  private joints = new Map<Joint, RAPIER.ImpulseJoint>();
  private colliders: RAPIER.Collider[] = [];
  mode: RagdollMode = 'full';
  /** Motor stiffness (1/s²) and damping (1/s) in active mode. */
  private stiff = 0;
  private damp = 0;
  private target: Pose | null = null;
  /** Seconds simulated, and seconds everything has been nearly still. */
  t = 0;
  still = 0;
  /** Times a safety limit had to step in (clamped speed, pulled-apart body, below the floor). */
  corrections = 0;
  /** The body came apart (a joint pulled out): treated as settled, so the controller takes over at once. */
  broken = false;
  private freed = false;

  /**
   * Builds the body in `pose` with its root at (x, y, z) facing `yaw`,
   * every segment moving with `vel`, the upper body with `spin` more (to tip it).
   */
  constructor(private pw: PhysicsWorld, pose: Pose, x: number, y: number, z: number, yaw: number, readonly scale: number, vel: [number, number, number], spin: [number, number, number] = [0, 0, 0], private opts: RagdollOpts = {}) {
    const R = pw.R;
    const fk = new RigFK().apply(pose);
    const rootQ = new THREE.Quaternion().setFromAxisAngle(up, yaw);
    const origin = new THREE.Vector3(x, y, z);
    for (const j of RAGDOLL_BONES) {
      const def = SEGMENTS[j]!;
      const bone = fk.bones[j];
      const p = bone.getWorldPosition(new THREE.Vector3()).multiplyScalar(scale).applyQuaternion(rootQ).add(origin);
      const q = bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootQ);
      const lift = Math.max(0, Math.min(1, (p.y - y) / (1.1 * scale) - 0.4));
      const body = pw.world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(p.x, p.y, p.z)
          .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
          .setLinvel(vel[0] + spin[0] * lift, vel[1] + spin[1] * lift, vel[2] + spin[2] * lift)
          .setLinearDamping(0.15)
          .setAngularDamping(1.2)
          .setCcdEnabled(true)
          .setCanSleep(false),
      );
      this.bodies.set(j, body);
      this.colliders.push(pw.add(this.shapeDesc(j, def.shape).setMass(def.mass * scale ** 3), { kind: 'ragdoll', material: 'body', tag: j }, GROUPS.ragdoll, body));
      this.feet.set(j, surfacePoints(j, def.shape, scale));
    }
    // joints: the child's pivot is its own origin; on the parent it is where the child bone starts (the rest offset)
    for (const j of RAGDOLL_BONES) {
      const def = SEGMENTS[j]!;
      const parent = BONE_PARENT[j];
      if (!def.joint || !parent || parent === 'root') continue;
      const pb = this.bodies.get(parent as Joint)!, cb = this.bodies.get(j)!;
      const off = REST_JOINTS[j].map((v, k) => (v - REST_JOINTS[parent][k]!) * scale);
      const a1 = { x: off[0]!, y: off[1]!, z: off[2]! }, a2 = { x: 0, y: 0, z: 0 };
      // the joint frame on the parent: the child's current rotation relative to it is the pose's local rotation
      const data = def.joint.kind === 'hinge' ? R.JointData.revolute(a1, a2, { x: 1, y: 0, z: 0 }) : R.JointData.spherical(a1, a2);
      const jt = pw.world.createImpulseJoint(data, pb, cb, true);
      jt.setContactsEnabled(false);
      if (def.joint.kind === 'hinge') (jt as RAPIER.RevoluteImpulseJoint).setLimits(def.joint.x[0], def.joint.x[1]);
      else {
        const raw = this.rawJoints();
        raw.jointSetLimits(jt.handle, ANG_X, def.joint.x[0], def.joint.x[1]);
        raw.jointSetLimits(jt.handle, ANG_Y, def.joint.y[0], def.joint.y[1]);
        raw.jointSetLimits(jt.handle, ANG_Z, def.joint.z[0], def.joint.z[1]);
      }
      this.joints.set(j, jt);
    }
    this.setActive(null, 0);
    pw.flush();
  }

  private rawJoints() {
    return (this.pw.world.impulseJoints as unknown as { raw: { jointSetLimits(h: number, a: number, mn: number, mx: number): void; jointConfigureMotorPosition(h: number, a: number, target: number, k: number, d: number): void } }).raw;
  }

  private shapeDesc(j: Joint, s: Shape): RAPIER.ColliderDesc {
    const R = this.pw.R, sc = this.scale;
    if (s.kind === 'box') return R.ColliderDesc.cuboid(s.half[0] * sc, s.half[1] * sc, s.half[2] * sc).setTranslation(s.at[0] * sc, s.at[1] * sc, s.at[2] * sc);
    if (s.kind === 'ball') return R.ColliderDesc.ball(s.r * sc).setTranslation(s.at[0] * sc, s.at[1] * sc, s.at[2] * sc);
    // a capsule from the joint to the next one, in the bone's frame (rest frames are the identity)
    const to = typeof s.to === 'string' ? REST_JOINTS[s.to] : s.to;
    const d = new THREE.Vector3(to[0] - REST_JOINTS[j][0], to[1] - REST_JOINTS[j][1], to[2] - REST_JOINTS[j][2]).multiplyScalar(sc);
    const len = d.length();
    // the segment runs joint to joint, so a joint is always inside the body (a radius from its surface)
    const half = Math.max(0.01, len / 2);
    const q = new THREE.Quaternion().setFromUnitVectors(up, d.clone().normalize());
    return R.ColliderDesc.capsule(half, s.r * sc).setTranslation(d.x / 2, d.y / 2, d.z / 2).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
  }

  /**
   * Active ragdoll: joint motors pull towards `pose` with `stiffness`
   * (0 turns them off = full ragdoll). Call again whenever the target changes.
   */
  setActive(pose: Pose | null, stiffness: number, damping = Math.sqrt(Math.max(0, stiffness)) * 1.2) {
    this.target = pose;
    this.stiff = pose ? stiffness : 0;
    // a full ragdoll keeps a little joint friction: limbs settle instead of buzzing against their limits
    this.damp = pose ? Math.max(JOINT_FRICTION, damping) : JOINT_FRICTION;
    this.mode = this.stiff > 0 ? 'active' : 'full';
    this.applyMotors();
  }

  private applyMotors() {
    const raw = this.rawJoints();
    for (const [j, jt] of this.joints) {
      const def = SEGMENTS[j]!;
      // acceleration-based motors (Rapier's default): the same stiffness moves a hand and a thigh alike
      const k = this.stiff, d = this.damp;
      const r = this.target?.rot[j] ?? [0, 0, 0];
      if (def.joint!.kind === 'hinge') {
        const lim = def.joint!.x;
        (jt as RAPIER.RevoluteImpulseJoint).configureMotorPosition(Math.max(lim[0], Math.min(lim[1], r[0])), k, d);
      } else {
        raw.jointConfigureMotorPosition(jt.handle, ANG_X, r[0], k, d);
        raw.jointConfigureMotorPosition(jt.handle, ANG_Y, r[1], k, d);
        raw.jointConfigureMotorPosition(jt.handle, ANG_Z, r[2], k, d);
      }
    }
  }

  /** World position of a joint: a body's pivot, or for the head a point on the neck body. */
  at(j: Joint): [number, number, number] {
    const b = this.bodies.get(j);
    if (b) {
      const p = b.translation();
      return [p.x, p.y, p.z];
    }
    // the head joint rides on the neck body
    const nb = this.bodies.get('neck')!;
    const off = REST_JOINTS.head.map((v, k) => (v - REST_JOINTS.neck[k]!) * this.scale);
    const r = nb.rotation(), p = nb.translation();
    tv.set(off[0]!, off[1]!, off[2]!).applyQuaternion(tq.set(r.x, r.y, r.z, r.w));
    return [p.x + tv.x, p.y + tv.y, p.z + tv.z];
  }

  /** Fastest segment speed (m/s). */
  maxSpeed() {
    let m = 0;
    for (const b of this.bodies.values()) {
      const v = b.linvel();
      m = Math.max(m, Math.hypot(v.x, v.y, v.z));
    }
    return m;
  }

  /**
   * After the physics step: keeps the body sane (no runaway speeds, no
   * coming apart, nothing under the floor) and tracks how long it has been
   * still. Steps the world first when it owns the step.
   */
  step(dt: number) {
    if (this.freed || dt <= 0) return;
    if (this.opts.ownsStep) this.pw.step(dt);
    this.t += dt;
    const hips = this.bodies.get('hips')!.translation();
    let corrected = false;
    for (const [j, b] of this.bodies) {
      const v = b.linvel(), w = b.angvel();
      const sv = Math.hypot(v.x, v.y, v.z), sw = Math.hypot(w.x, w.y, w.z);
      if (!Number.isFinite(sv) || !Number.isFinite(sw)) {
        b.setLinvel({ x: 0, y: 0, z: 0 }, true);
        b.setAngvel({ x: 0, y: 0, z: 0 }, true);
        corrected = true;
        continue;
      }
      if (sv > MAX_LIN) {
        const k = MAX_LIN / sv;
        b.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true);
        corrected = true;
      }
      if (sw > MAX_ANG) {
        const k = MAX_ANG / sw;
        b.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true);
        corrected = true;
      }
      const p = b.translation();
      if (j !== 'hips' && Math.hypot(p.x - hips.x, p.y - hips.y, p.z - hips.z) > MAX_SPREAD * this.scale) {
        this.broken = true;
        corrected = true;
      }
      // never through the ground: the segment's lowest surface point stays on the floor
      const f = this.opts.floor?.(p.x, p.z);
      if (f !== undefined && Number.isFinite(f) && p.y < f + 0.6 * this.scale) {
        const r = b.rotation();
        tq.set(r.x, r.y, r.z, r.w);
        let low = Infinity;
        for (const q of this.feet.get(j)!) low = Math.min(low, tv.copy(q).applyQuaternion(tq).y);
        const under = f - (p.y + low);
        if (under > 0.01) {
          b.setTranslation({ x: p.x, y: p.y + under, z: p.z }, true);
          const v2 = b.linvel();
          b.setLinvel({ x: v2.x * 0.6, y: Math.max(0, v2.y), z: v2.z * 0.6 }, true);
          corrected = true;
        }
      }
    }
    if (corrected) this.corrections++;
    if (this.maxSpeed() < 0.35) this.still += dt;
    else this.still = 0;
  }

  /** At rest on the ground (or simulated long enough that it should be). */
  settled() {
    return this.broken || (this.t > 0.7 && this.still > 0.3) || this.t > 3.5;
  }

  /** How the body lies: face down or up, the head's direction on the ground (unit x, z), and the hips. */
  lying(): { faceDown: boolean; head: [number, number]; hips: [number, number, number] } {
    const hips = this.at('hips'), neck = this.at('neck'), tl = this.at('thighL'), tr = this.at('thighR');
    const u = new THREE.Vector3(neck[0] - hips[0], neck[1] - hips[1], neck[2] - hips[2]);
    const l = new THREE.Vector3(tl[0] - tr[0], tl[1] - tr[1], tl[2] - tr[2]);
    const f = new THREE.Vector3().crossVectors(l, u);
    const hl = Math.hypot(u.x, u.z) || 1;
    return { faceDown: f.y < 0, head: [u.x / hl, u.z / hl], hips };
  }

  /** Lowest point of any segment's pivot over the floor (m), for checks. */
  lowest(floor: (x: number, z: number) => number) {
    let m = Infinity;
    for (const j of JOINTS) {
      const [x, y, z] = this.at(j);
      m = Math.min(m, y - floor(x, z));
    }
    return m;
  }

  /** The bone's world rotation (for tests and debugging). */
  rotationOf(j: Joint): THREE.Quaternion {
    const r = this.bodies.get(j)?.rotation();
    return r ? new THREE.Quaternion(r.x, r.y, r.z, r.w) : new THREE.Quaternion();
  }

  /** Local rotation of a joint (parent⁻¹ · child) as the pose's Euler angles. */
  localEuler(j: Joint): [number, number, number] {
    const parent = BONE_PARENT[j];
    const c = this.rotationOf(j);
    if (parent && parent !== 'root') tq2.copy(this.rotationOf(parent as Joint)).invert().multiply(c);
    else tq2.copy(c);
    te.setFromQuaternion(tq2, 'XYZ');
    return [te.x, te.y, te.z];
  }

  free() {
    if (this.freed) return;
    this.freed = true;
    for (const c of this.colliders) this.pw.infoOf(c) && this.pw.remove(c);
    for (const b of this.bodies.values()) this.pw.world.removeRigidBody(b);
    this.bodies.clear();
    this.joints.clear();
  }
}
