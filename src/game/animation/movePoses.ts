import { armIK, legAngles, RigFK } from './fk';
import { clamp01, HIPS_Y, lerp, smooth, type Pose } from './pose';

/**
 * Poses for everything that isn't walking or running: the air, landings,
 * skids, rolls, slides, hanging, climbing, vaults and wall moves. Each writes
 * a whole pose into `out` (start from locomotionPose or restPose). Where a
 * hand or foot must touch something (a top, a ledge, a wall) it is placed
 * with IK on the rig's own forward kinematics.
 */

type Side = 'L' | 'R';
const SIDES: Side[] = ['L', 'R'];
const outward = (s: Side) => (s === 'L' ? 1 : -1);

export function setLeg(out: Pose, s: Side, thighX: number, shinX: number, footX = 0, thighZ = 0) {
  out.rot[`thigh${s}`] = [thighX, 0, thighZ];
  out.rot[`shin${s}`] = [shinX, 0, 0];
  out.rot[`foot${s}`] = [footX, 0, 0];
}
export function setArm(out: Pose, s: Side, upperX: number, foreX: number, upperZ = outward(s) * 0.1, upperY = 0) {
  out.rot[`upperArm${s}`] = [upperX, upperY, upperZ];
  out.rot[`forearm${s}`] = [foreX, 0, 0];
  out.rot[`hand${s}`] = [0, 0, 0];
}
/** A leg reaching its ankle to (fwd, down) from the hip joint, sole at world pitch `pitch`. */
export function legTo(out: Pose, s: Side, fwd: number, down: number, pitch = 0, thighZ = 0) {
  const ik = legAngles(fwd, down);
  setLeg(out, s, ik.thighX, ik.shinX, pitch - (ik.thighX + ik.shinX), thighZ);
}
export function torso(out: Pose, spine: number, chest = 0, neck = 0, head = 0) {
  out.rot.spine[0] = spine;
  out.rot.chest[0] = chest;
  out.rot.neck[0] = neck;
  out.rot.head[0] = head;
}

const fk = new RigFK();

/**
 * Both hands (or one) on a point: `fwd` ahead of the root and `up` above it
 * (m, body space), spread `spread` m apart. Uses the pose's current torso.
 */
export function handsOn(out: Pose, fwd: number, up: number, sides: Side[] = SIDES, spread = 0.36, grip: 'press' | 'hook' = 'press') {
  fk.apply(out);
  const pitch = out.rot.hips[0] + out.rot.spine[0] + out.rot.chest[0];
  // pressing down on a top the wrist sits just above it; hooked over a ledge just below its edge
  const wrist = up + (grip === 'press' ? 0.03 : -0.04);
  for (const s of sides) {
    const [sx, sy, sz] = fk.at(`upperArm${s}`);
    const ik = armIK(fwd - sz, sy - wrist, pitch);
    // reach in towards the hand's spot from the shoulder's width
    const lateral = Math.atan2(outward(s) * spread * 0.5 - sx, Math.max(0.2, Math.hypot(fwd - sz, sy - wrist)));
    setArm(out, s, ik.upperX, ik.foreX, -lateral * 0.8 + outward(s) * 0.05);
    // fingers forward over the top: the hand turned to lie flat whatever the forearm's angle
    const foreWorld = -(pitch + ik.upperX + ik.foreX);
    out.rot[`hand${s}`][0] = Math.max(-1.6, Math.min(1.6, -(Math.PI / 2 - foreWorld) * (grip === 'press' ? 0.8 : 0.6)));
  }
}

/** In the air: tucked going up, legs reaching for the ground coming down, arms out for balance. */
export function airPose(out: Pose, vy: number, airTime: number, height: number, t: number, sprint: boolean) {
  const rise = clamp01(vy / 4);
  const fall = clamp01(-vy / 6);
  const tuck = rise * 0.8 + (1 - rise) * (1 - fall) * 0.6;
  // a running jump leaves one leg trailing, the other driven forward
  const split = sprint ? 0.5 * (1 - fall) : 0.15;
  setLeg(out, 'L', -0.9 * tuck - split, 1.2 * tuck + 0.2, 0.25 * tuck);
  setLeg(out, 'R', -0.35 * tuck + split * 0.8, 0.9 * tuck + split * 0.9, 0.3);
  // coming down, legs reach for the ground (more the closer it is)
  const reach = fall * clamp01(1 - height / 2);
  if (reach > 0) {
    for (const s of SIDES) {
      const th = out.rot[`thigh${s}`], sh = out.rot[`shin${s}`];
      th[0] = lerp(th[0], -0.25, reach);
      sh[0] = lerp(sh[0], 0.35, reach);
    }
  }
  const flail = clamp01((airTime - 0.7) / 0.5);
  for (const s of SIDES) {
    const w = Math.sin(t * 9 + (s === 'L' ? 0 : Math.PI)) * flail;
    setArm(out, s, -0.5 * tuck - 0.6 * fall - 1.6 * flail + w * 0.6, -0.6 + 0.3 * fall, outward(s) * (0.5 + 0.4 * fall + 0.3 * flail));
  }
  out.hipsY = HIPS_Y;
  out.hipsZ = out.hipsX = 0;
  out.rot.hips[1] = out.rot.hips[2] = 0;
  torso(out, 0.12 * tuck - 0.1 * fall, 0.05, -0.05, -0.1 * fall);
}

/** Braking hard: leaning back, the front foot planted ahead, the back knee bent. */
export function skidPose(out: Pose, k: number) {
  const w = smooth(k / 0.12);
  legTo(out, 'L', lerp(0, 0.45, w), lerp(0.83, 0.68, w), -0.2 * w);
  legTo(out, 'R', lerp(0, -0.2, w), lerp(0.83, 0.62, w), 0.2 * w);
  setArm(out, 'L', -0.6 * w, -1.0, 0.45 * w);
  setArm(out, 'R', 0.2 * w, -0.8, -0.55 * w);
  out.hipsY = HIPS_Y - 0.18 * w;
  out.hipsZ = -0.08 * w;
  torso(out, -0.35 * w, 0.0, 0.2 * w, 0.15 * w);
}

/** Rolled up in a ball. `k` 0–1 how tucked. */
export function rollPose(out: Pose, k: number) {
  for (const s of SIDES) {
    setLeg(out, s, -1.75 * k, 2.25 * k, 0.3 * k, outward(s) * 0.08 * k);
    setArm(out, s, -1.1 * k, -1.4 * k, outward(s) * 0.2 * k);
  }
  out.hipsY = HIPS_Y - 0.25 * k;
  out.hipsZ = 0;
  torso(out, 0.55 * k, 0.35 * k, 0.4 * k, 0.1 * k);
}

/** Sliding feet first: front leg out, back leg folded under, leaning back on one hand. */
export function slidePose(out: Pose, k: number, t: number) {
  const w = smooth(k);
  const shake = Math.sin(t * 40) * 0.01 * w;
  setLeg(out, 'L', -1.45 * w, 0.12 * w, -0.3 * w + shake, 0.05 * w);
  setLeg(out, 'R', -0.4 * w, 2.05 * w, 0.35 * w, -0.12 * w);
  setArm(out, 'R', 0.75 * w, -0.15 * w, -0.5 * w);
  setArm(out, 'L', -0.85 * w, -0.8 * w, 0.4 * w);
  out.hipsY = HIPS_Y - 0.58 * w;
  out.hipsZ = 0.05 * w;
  torso(out, -0.5 * w, 0.1 * w, 0.3 * w, 0.1 * w);
}

/** Hanging from a ledge `up` m above the feet, `fwd` m ahead: arms up to it, legs hanging, swinging a little. */
export function hangPose(out: Pose, fwd: number, up: number, t: number, shimmy = 0) {
  const sway = Math.sin(t * 1.6) * 0.05;
  const step = Math.sin(t * 7) * shimmy;
  setLeg(out, 'L', -0.1 + sway + step * 0.2, 0.35, 0.4, 0.05 + step * 0.15);
  setLeg(out, 'R', -0.18 - sway - step * 0.2, 0.45, 0.4, -0.05 + step * 0.15);
  out.hipsY = HIPS_Y;
  out.hipsZ = 0.02;
  out.hipsX = 0;
  torso(out, 0.1, -0.04, -0.25, -0.25);
  // the body hangs from the hands: shoulders just under and behind the edge, arms nearly straight
  fk.apply(out);
  const sh = fk.at('upperArmL');
  out.hipsZ += Math.max(-0.1, Math.min(0.3, fwd - 0.12 - sh[2]));
  out.hipsY += Math.max(-0.3, Math.min(0.3, up - 0.47 - sh[1]));
  handsOn(out, fwd, up, SIDES, 0.42 + step * 0.1, 'hook');
}

/**
 * Over a low obstacle at progress k with the top `topUp` above the root and
 * its near edge `edgeFwd` ahead: a speed vault (left hand on the top, legs
 * swung through to the right) or a kong (both hands, body dived forward,
 * legs tucked through between the arms).
 */
export function vaultPose(out: Pose, k: number, kong: boolean, edgeFwd: number, topUp: number, hold: [number, number]) {
  const [a, b] = hold;
  // 0 before the obstacle → 1 over it → 0 landing
  const over = k < a ? smooth(k / a) : k > b ? 1 - smooth((k - b) / (1 - b)) : 1;
  const hands = k > a * 0.7 && k < b + 0.05;
  if (kong) {
    for (const s of SIDES) setLeg(out, s, -1.55 * over, 2.1 * over, 0.4 * over, outward(s) * 0.12 * over);
    out.hipsY = lerp(HIPS_Y, Math.max(0.35, topUp + 0.55), over);
    out.hipsZ = -0.1 * over;
    torso(out, 0.95 * over, 0.25 * over, -0.6 * over, -0.3 * over);
    if (hands) handsOn(out, edgeFwd + 0.25, topUp, SIDES, 0.34);
    else for (const s of SIDES) setArm(out, s, -1.3 * over - 0.3, -0.4, outward(s) * 0.2);
  } else {
    // leaning onto the left hand on the top, legs together swung out to the right and through
    for (const s of SIDES) setLeg(out, s, -1.3 * over, 1.1 * over + 0.1, 0.25 * over, -0.85 * over);
    out.hipsY = lerp(HIPS_Y, Math.max(0.15, topUp + 0.3), over);
    out.hipsX = 0.1 * over;
    out.rot.hips[2] = -0.45 * over;
    torso(out, 0.7 * over, 0.2 * over, -0.45 * over, -0.25 * over);
    out.rot.spine[2] = -0.2 * over;
    if (hands) handsOn(out, edgeFwd + 0.2, topUp, ['L'], 0.3);
    else setArm(out, 'L', -0.7 * over - 0.2, -0.4, 0.3);
    setArm(out, 'R', -0.9 * over, -0.7 * over, -0.9 * over);
  }
}

/**
 * Climbing onto a top `topUp` above the root at progress k: hands on the edge
 * `edgeFwd` ahead, pulled up and pressed down to straight arms, a knee onto
 * the top, then standing up. `hang` 1 starts from hanging arms (climb up),
 * 0 from the ground (mantle / climb).
 */
export function climbPose(out: Pose, k: number, edgeFwd: number, topUp: number, kind: 'mantle' | 'climb' | 'climbUp') {
  const rise = kind === 'mantle' ? 0.5 : 0.6;
  const up = smooth(k / rise); // body coming up to the top
  const stand = smooth((k - rise) / (1 - rise));
  const knee = Math.sin(Math.PI * clamp01(k / (rise + 0.25)));
  // the root climbs to the top: the hips ride a little above, leaning in over the edge
  out.hipsY = HIPS_Y - 0.25 * knee * (1 - stand);
  out.hipsZ = 0.05 * (1 - stand);
  setLeg(out, 'L', -1.55 * knee, 1.95 * knee, 0.3 * knee);
  setLeg(out, 'R', lerp(-0.2, 0.15, up) * (1 - stand), 0.5 * knee + 0.15 * (1 - up), 0.2);
  torso(out, lerp(0.2, 0.6, Math.sin(Math.PI * up)) * (1 - stand), 0.15 * (1 - stand), -0.2 * (1 - up), -0.15 * (1 - up));
  if (stand < 0.6 && topUp > 0.2) handsOn(out, edgeFwd + 0.08, topUp, SIDES, 0.4);
  else for (const s of SIDES) setArm(out, s, -0.35 * (1 - stand), -0.5 * (1 - stand) - 0.15, outward(s) * 0.1);
}

/** Two quick steps up a wall `edgeFwd` ahead, reaching for its top `topUp` above the root. */
export function wallClimbPose(out: Pose, k: number, edgeFwd: number, topUp: number) {
  const step = k < 0.5 ? 0 : 1;
  const w = Math.sin(Math.PI * ((k * 2) % 1));
  // feet on the wall: high knee, the sole flat against it
  legTo(out, step ? 'R' : 'L', Math.max(0.1, edgeFwd - 0.08), 0.45, -1.2, 0);
  legTo(out, step ? 'L' : 'R', -0.15 - 0.15 * w, 0.75, 0.3);
  out.hipsY = HIPS_Y;
  out.hipsZ = 0;
  torso(out, 0.15, -0.05, -0.3, -0.25);
  const reach = smooth(k);
  for (const s of SIDES) setArm(out, s, lerp(-0.8, -2.9, reach) + (s === 'L' ? 0.2 : -0.2) * w, -0.25, outward(s) * 0.25);
  if (k > 0.85) handsOn(out, edgeFwd, topUp, SIDES, 0.42);
}

/** Running along a wall on the `side` (-1 left, 1 right): legs stepping on it, the inner arm out to it. */
export function wallRunLegs(out: Pose, side: -1 | 1, t: number) {
  // the feet land out towards the wall: the legs reach sideways under the tilted body
  for (const s of SIDES) {
    const th = out.rot[`thigh${s}`];
    th[2] += side * -0.2; // +z on a thigh swings it out to the left (+x): a wall on the right (-x) takes −
  }
  const inner: Side = side === 1 ? 'R' : 'L', outer: Side = side === 1 ? 'L' : 'R';
  setArm(out, inner, -0.4, -0.6, outward(inner) * 0.9);
  setArm(out, outer, -0.9 + Math.sin(t * 9) * 0.3, -1.3, outward(outer) * 0.35);
}
