import * as THREE from 'three';
import { legIK } from '../movement/footPlacement';
import { BONE_NAMES, BONE_PARENT, REST_JOINTS, type BoneName } from './rig';
import { JOINTS, type Pose } from './pose';

/**
 * Forward kinematics of the rig: where each joint ends up for a pose, with
 * the root at the origin facing +z. Used to aim hands and feet at points and
 * by the tests to check contacts.
 */
export class RigFK {
  readonly bones = {} as Record<BoneName, THREE.Bone>;
  private v = new THREE.Vector3();

  constructor(scale = 1) {
    for (const n of BONE_NAMES) this.bones[n] = new THREE.Bone();
    for (const n of BONE_NAMES) {
      const p = new THREE.Vector3(...REST_JOINTS[n]);
      const parent = BONE_PARENT[n];
      if (parent) {
        p.sub(new THREE.Vector3(...REST_JOINTS[parent]));
        this.bones[parent].add(this.bones[n]);
      }
      this.bones[n].position.copy(p);
    }
    this.bones.root.scale.setScalar(scale);
  }

  apply(p: Pose) {
    for (const j of JOINTS) this.bones[j].rotation.set(p.rot[j][0], p.rot[j][1], p.rot[j][2]);
    this.bones.hips.position.set(p.hipsX, p.hipsY, p.hipsZ);
    this.bones.root.updateMatrixWorld(true);
    return this;
  }

  /** World position of a joint (call apply first). */
  at(n: BoneName): [number, number, number] {
    this.bones[n].getWorldPosition(this.v);
    return [this.v.x, this.v.y, this.v.z];
  }

  /** Sum of x rotations from the hips up to (not including) a bone: how far that chain pitches forward. */
  static pitchTo(p: Pose, chain: ('hips' | 'spine' | 'chest')[]) {
    return chain.reduce((s, j) => s + p.rot[j][0], 0);
  }
}

type Vec = readonly [number, number, number];
/** Length of a bone in the body's side view (y–z plane), where the knees and elbows bend. */
const sideLen = (a: Vec, b: Vec) => Math.hypot(a[1] - b[1], a[2] - b[2]);
/** How far a rest bone points forward (+z) of straight down (rad). */
const restAngle = (a: Vec, b: Vec) => Math.atan2(b[2] - a[2], a[1] - b[1]);

/** Two-bone limb lengths of the rest rig in the side view (m). */
export const LIMB = {
  thigh: sideLen(REST_JOINTS.thighL, REST_JOINTS.shinL),
  shin: sideLen(REST_JOINTS.shinL, REST_JOINTS.footL),
  upperArm: sideLen(REST_JOINTS.upperArmL, REST_JOINTS.forearmL),
  forearm: sideLen(REST_JOINTS.forearmL, REST_JOINTS.handL),
};
const THIGH_REST = restAngle(REST_JOINTS.thighL, REST_JOINTS.shinL);
const SHIN_REST = restAngle(REST_JOINTS.shinL, REST_JOINTS.footL);
const UPPER_REST = restAngle(REST_JOINTS.upperArmL, REST_JOINTS.forearmL);
const FORE_REST = restAngle(REST_JOINTS.forearmL, REST_JOINTS.handL);

/**
 * Arm angles that put the wrist at (fwd, down) from the shoulder in the
 * body's side view, with the elbow bending forward like a person's.
 * `pitch` is how far the chest is pitched forward (the x rotations from the
 * hips up summed), so the angles come out relative to the chest. Out of
 * reach: a straight arm pointing at the target.
 */
export function armIK(fwd: number, down: number, pitch = 0, l1 = LIMB.upperArm, l2 = LIMB.forearm): { upperX: number; foreX: number } {
  const want = Math.hypot(fwd, down);
  const d = Math.min(l1 + l2 - 1e-4, Math.max(Math.abs(l1 - l2) + 0.05, want));
  const elbow = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2))));
  const phi = Math.atan2(fwd, down); // forward of straight down
  const alpha = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
  // the upper arm sits behind the line to the wrist, the forearm bends forward from it
  const upperWorld = phi - alpha;
  const bend = Math.PI - elbow;
  // a bone's forward angle is its rest angle minus the x rotations above it
  return { upperX: UPPER_REST - upperWorld - pitch, foreX: FORE_REST - UPPER_REST - bend };
}

/**
 * Leg angles that put the ankle at (fwd, down) from the hip joint, from the
 * shared two-bone leg IK corrected for the rig's slightly bent rest leg, so
 * the ankle lands exactly there.
 */
export function legAngles(fwd: number, down: number): { thighX: number; shinX: number } {
  const ik = legIK(fwd, down, LIMB.thigh, LIMB.shin);
  return { thighX: ik.thighX + THIGH_REST, shinX: ik.shinX + SHIN_REST - THIGH_REST };
}
