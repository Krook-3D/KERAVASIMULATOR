import * as THREE from 'three';
import { locomotionPose } from './locomotion';
import { handsOn, legTo, setArm, setLeg, torso } from './movePoses';
import { blendToward, copyPose, JOINTS, restPose, smooth, type Pose } from './pose';
import { REST_JOINTS } from './rig';

/**
 * Getting up off the ground after a fall, from however the ragdoll left the
 * body: first settling into lying flat (face down or up), then onto hands
 * and knees (or sitting up), a crouch with the feet under the hips, and
 * standing. The root is where the hips lay, facing the way the body will
 * stand up (head forward when face down, feet forward when face up).
 */

const HIP_JOINT = REST_JOINTS.thighL[1] - REST_JOINTS.hips[1];
const ANKLE = REST_JOINTS.footL[1];

/** Lying flat: face down with the hands under the shoulders, or on the back. */
export function lyingPose(out: Pose, faceDown: boolean) {
  for (const k of Object.keys(out.rot) as (keyof Pose['rot'])[]) out.rot[k] = [0, 0, 0];
  out.hipsX = 0;
  out.hipsZ = 0;
  out.hipsY = 0.13;
  if (faceDown) {
    out.rot.hips[0] = Math.PI / 2;
    setLeg(out, 'L', 0.05, 0.1, 0.9, 0.06);
    setLeg(out, 'R', 0.05, 0.1, 0.9, -0.06);
    // hands flat beside the chest, ready to push
    setArm(out, 'L', -1.35, -1.7, 0.55);
    setArm(out, 'R', -1.35, -1.7, -0.55);
    torso(out, 0, 0, -0.35, -0.25);
  } else {
    out.rot.hips[0] = -Math.PI / 2;
    setLeg(out, 'L', 0.0, 0.15, -0.6, 0.08);
    setLeg(out, 'R', 0.0, 0.15, -0.6, -0.08);
    setArm(out, 'L', 0.1, -0.2, 0.35);
    setArm(out, 'R', 0.1, -0.2, -0.35);
    torso(out, 0, 0, 0.25, 0.2);
  }
}

/** On hands and knees (from face down) or sitting up with the hands behind (from the back). */
export function midPose(out: Pose, faceDown: boolean) {
  lyingPose(out, faceDown);
  if (faceDown) {
    // knees under the hips, shins along the ground, the back level and the arms straight down
    out.hipsY = 0.5;
    out.hipsZ = 0;
    out.rot.hips[0] = 1.25;
    setLeg(out, 'L', -1.25 + 0.0, 1.5, 0.55, 0.05);
    setLeg(out, 'R', -1.25 + 0.0, 1.5, 0.55, -0.05);
    torso(out, 0.05, 0, -0.6, -0.4);
    handsOn(out, 0.62, 0.02, ['L', 'R'], 0.42);
  } else {
    // sitting on the ground, knees up, leaning back on the hands
    out.hipsY = 0.13;
    out.rot.hips[0] = -0.35;
    setLeg(out, 'L', -1.1, 1.3, 0.2, 0.08);
    setLeg(out, 'R', -1.1, 1.3, 0.2, -0.08);
    torso(out, 0.1, 0.05, 0.1, 0.0);
    handsOn(out, -0.28, 0.02, ['L', 'R'], 0.5);
  }
}

/** Deep crouch with the feet flat under the hips, hands near the knees. */
export function crouchPose(out: Pose) {
  lyingPose(out, true);
  out.rot.hips[0] = 0;
  out.hipsY = 0.48;
  out.hipsZ = -0.05;
  const down = out.hipsY + HIP_JOINT - ANKLE;
  legTo(out, 'L', 0.12, down, 0, 0.12);
  legTo(out, 'R', 0.08, down, 0, -0.12);
  torso(out, 0.75, 0.15, -0.45, -0.3);
  setArm(out, 'L', -0.85, -0.7, 0.25);
  setArm(out, 'R', -0.85, -0.7, -0.25);
}

const A = restPose(), B = restPose();
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), ea = new THREE.Euler();

/**
 * The getting-up pose at progress k (0–1) from `from` (the ragdoll's last
 * shape seen from the getting-up root) into standing still.
 */
export function getupPose(out: Pose, k: number, faceDown: boolean, from: Pose, t: number) {
  const steps: [number, (p: Pose) => void][] = [
    [0, (p) => copyPose(p, from)],
    [0.36, (p) => lyingPose(p, faceDown)],
    [0.58, (p) => midPose(p, faceDown)],
    [0.78, (p) => crouchPose(p)],
    [1, (p) => locomotionPose(p, 0, 0, t)],
  ];
  let i = 0;
  while (i < steps.length - 2 && k > steps[i + 1]![0]) i++;
  const [k0, f0] = steps[i]!, [k1, f1] = steps[i + 1]!;
  f0(A);
  f1(B);
  const u = smooth((k - k0) / (k1 - k0));
  copyPose(out, A);
  blendToward(out, B, u);
  if (i === 0) {
    // out of the ragdoll's shape the joints take the shortest turn (its angles can be far apart as Euler angles)
    for (const j of JOINTS) {
      qa.setFromEuler(ea.set(A.rot[j][0], A.rot[j][1], A.rot[j][2], 'XYZ'));
      qb.setFromEuler(ea.set(B.rot[j][0], B.rot[j][1], B.rot[j][2], 'XYZ'));
      ea.setFromQuaternion(qa.slerp(qb, u), 'XYZ');
      out.rot[j][0] = ea.x;
      out.rot[j][1] = ea.y;
      out.rot[j][2] = ea.z;
    }
  }
}
