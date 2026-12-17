import { BONE_NAMES, type BoneName } from './rig';

/** Bones that rotate in a pose (the root is placed by the movement). */
export type Joint = Exclude<BoneName, 'root'>;
export const JOINTS = BONE_NAMES.filter((n): n is Joint => n !== 'root');

/** Hip height of the rest pose (m above the feet's root). */
export const HIPS_Y = 0.95;

/**
 * A full body pose: Euler rotations (x, y, z, radians, three.js order) per
 * joint plus the hip height. Conventions as in the mesh: facing +z, negative
 * x on a limb swings it forward, positive x on a shin bends the knee,
 * negative x on a forearm bends the elbow, positive x on the spine leans forward.
 */
export interface Pose {
  rot: Record<Joint, [number, number, number]>;
  hipsY: number;
  /** Hips shifted forward (+z) / sideways (+x) in body space (m). */
  hipsZ: number;
  hipsX: number;
}

export function restPose(): Pose {
  const rot = {} as Pose['rot'];
  for (const j of JOINTS) rot[j] = [0, 0, 0];
  return { rot, hipsY: HIPS_Y, hipsZ: 0, hipsX: 0 };
}

export function copyPose(to: Pose, from: Pose) {
  for (const j of JOINTS) {
    const a = to.rot[j], b = from.rot[j];
    a[0] = b[0];
    a[1] = b[1];
    a[2] = b[2];
  }
  to.hipsY = from.hipsY;
  to.hipsZ = from.hipsZ;
  to.hipsX = from.hipsX;
}

/** out = out + (target − out) · w for every value (w 0–1). */
export function blendToward(out: Pose, target: Pose, w: number) {
  if (w >= 1) return copyPose(out, target);
  for (const j of JOINTS) {
    const a = out.rot[j], b = target.rot[j];
    a[0] += (b[0] - a[0]) * w;
    a[1] += (b[1] - a[1]) * w;
    a[2] += (b[2] - a[2]) * w;
  }
  out.hipsY += (target.hipsY - out.hipsY) * w;
  out.hipsZ += (target.hipsZ - out.hipsZ) * w;
  out.hipsX += (target.hipsX - out.hipsX) * w;
}

/** a ← lerp(a, b, w): blends one pose into another in place. */
export const mixInto = blendToward;

export const clamp01 = (k: number) => (k < 0 ? 0 : k > 1 ? 1 : k);
export const smooth = (k: number) => {
  const c = clamp01(k);
  return c * c * (3 - 2 * c);
};
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Anything with a rotation and a position, like a THREE.Bone. */
interface BoneLike {
  rotation: { set(x: number, y: number, z: number): unknown };
  position: { set(x: number, y: number, z: number): unknown };
}

/** Puts a pose on a skeleton's bones (the root is left to the caller). */
export function applyPose(bones: Record<Joint, BoneLike>, p: Pose) {
  for (const j of JOINTS) {
    const r = p.rot[j];
    bones[j].rotation.set(r[0], r[1], r[2]);
  }
  bones.hips.position.set(p.hipsX, p.hipsY, p.hipsZ);
}
