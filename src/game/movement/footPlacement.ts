/**
 * Foot placement on uneven ground for the procedural humanoid: two-bone leg
 * IK in the leg's swing plane, plus how far to lower the pelvis so the
 * downhill foot still reaches the ground. Pure math on joint angles; the
 * component reads the pose it animated, asks this for corrected angles, and
 * writes them back.
 *
 * Angle conventions match components/world/humanoid/animate.ts: a thigh
 * swings forward with negative rotation.x, a knee bends with positive
 * rotation.x on the shin, and the foot pitches toes-up with negative x.
 */

/** Thigh and shin length of the humanoid rig at height 1 (hip joint 0.915 m, knee 0.5 m, ankle 0.085 m). */
export const LEG = { thigh: 0.415, shin: 0.415 };

/** Ankle position below and in front of the hip joint for a thigh swing and knee bend (radians). */
export function ankleFrom(thighX: number, shinX: number, l1 = LEG.thigh, l2 = LEG.shin): { fwd: number; down: number } {
  const a = -thighX; // forward swing
  const b = a - shinX; // shin direction (knee bends it back)
  return { fwd: l1 * Math.sin(a) + l2 * Math.sin(b), down: l1 * Math.cos(a) + l2 * Math.cos(b) };
}

/**
 * Thigh and shin angles that put the ankle at (fwd, down) from the hip joint,
 * knee bending forward like a person's. Out-of-reach targets are clamped to
 * a nearly straight leg along the same line.
 */
export function legIK(fwd: number, down: number, l1 = LEG.thigh, l2 = LEG.shin): { thighX: number; shinX: number; reach: number } {
  const want = Math.hypot(fwd, down);
  const d = Math.min(l1 + l2 - 1e-4, Math.max(Math.abs(l1 - l2) + 0.05, want));
  const knee = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2))));
  const phi = Math.atan2(fwd, down); // target line, forward of straight down
  const alpha = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
  return { thighX: -(phi + alpha), shinX: Math.PI - knee, reach: d / Math.max(1e-6, want) };
}

export interface FootPlan {
  /** How far to lower the hips (m, ≥ 0). */
  pelvisDrop: number;
  /** Corrected angles per leg. */
  legs: { thighX: number; shinX: number; footX: number }[];
}

/**
 * Plants both feet on the ground. `legs` are the animated angles, `offsets`
 * the ground height under each foot minus the ground under the body (m, +
 * higher), `slope` the ground's pitch along the facing direction (rise per
 * metre, + uphill). Scale is the character's height multiplier.
 *
 * The pelvis drops by the deepest offset so the lower foot can reach, and
 * each knee bends to lift the higher foot by the rest. Feet pitch with the
 * ground. On flat ground (offsets 0, slope 0, no crouch) the animated pose
 * comes back unchanged.
 */
export function footPlacement(legs: { thighX: number; shinX: number; footX: number }[], offsets: number[], slope: number, scale = 1, maxDrop = 0.3, crouch = 0): FootPlan {
  const l1 = LEG.thigh * scale, l2 = LEG.shin * scale;
  const lowest = Math.min(0, ...offsets);
  // `crouch` lowers the hips on top of that with the feet staying put (knees bend): crouching, a landing's give
  const pelvisDrop = (lowest < 0 ? Math.min(maxDrop, -lowest) : 0) + Math.max(0, crouch);
  const pitch = Math.atan(slope);
  const out = legs.map((leg, i) => {
    const off = offsets[i] ?? 0;
    if (Math.abs(off) < 1e-4 && pelvisDrop < 1e-4 && Math.abs(slope) < 1e-4) return { ...leg };
    const a = ankleFrom(leg.thighX, leg.shinX, l1, l2);
    const ik = legIK(a.fwd, a.down - pelvisDrop - off, l1, l2);
    // keep the foot's own animated angle relative to the shin, then tilt it with the ground
    return { thighX: ik.thighX, shinX: ik.shinX, footX: leg.footX + (leg.thighX + leg.shinX) - (ik.thighX + ik.shinX) - pitch };
  });
  return { pelvisDrop, legs: out };
}
