import type { HumanBones } from './buildHumanoid';

/**
 * Procedural poses for the skinned humanoid. Conventions (character faces +z):
 * - negative rotation.x on a limb swings it forward (legs, arms),
 * - positive rotation.x on a shin bends the knee, negative on a forearm bends the elbow,
 * - positive rotation.x on spine/chest/head leans forward / looks down,
 * - positive rotation.z on the left (+x) arm lifts it outward, negative on the right arm.
 */

const HIPS_Y = 0.95;

export function resetPose(b: HumanBones) {
  for (const bone of Object.values(b)) bone.rotation.set(0, 0, 0);
  b.hips.position.y = HIPS_Y;
}

/** Idle breathing + running, blended by `run` (0 = standing, 1 = full run). */
export function poseLocomotion(b: HumanBones, phase: number, run: number, t: number) {
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const idle = 1 - run;
  const breathe = Math.sin(t * 1.7);
  const sway = Math.sin(t * 0.6);

  // legs: thigh swing, knee bend highest while the leg swings through
  const legs = (side: 'L' | 'R', ph: number) => {
    const ls = Math.sin(ph);
    const lc = Math.cos(ph);
    const thigh = -ls * 0.78;
    const knee = 0.15 + 1.15 * Math.max(0, -lc) + 0.25 * Math.max(0, ls);
    b[`thigh${side}`].rotation.x = thigh * run + idle * (side === 'L' ? 0.02 * sway : -0.02 * sway);
    b[`thigh${side}`].rotation.z = (side === 'L' ? 0.03 : -0.03) * idle;
    b[`shin${side}`].rotation.x = knee * run + idle * 0.04;
    b[`foot${side}`].rotation.x = (-0.25 * Math.max(0, -lc) + 0.35 * Math.max(0, ls) - 0.1) * run;
  };
  legs('L', phase);
  legs('R', phase + Math.PI);

  // arms: counter-swing with bent elbows when running, relaxed when idle
  b.upperArmL.rotation.x = s * 0.7 * run + idle * (0.04 + breathe * 0.015);
  b.upperArmR.rotation.x = -s * 0.7 * run + idle * (0.04 - breathe * 0.015);
  b.upperArmL.rotation.z = 0.12 * run + 0.07 * idle;
  b.upperArmR.rotation.z = -0.12 * run - 0.07 * idle;
  b.forearmL.rotation.x = -(1.25 + Math.max(0, -s) * 0.35) * run - 0.18 * idle;
  b.forearmR.rotation.x = -(1.25 + Math.max(0, s) * 0.35) * run - 0.18 * idle;
  b.handL.rotation.x = 0;
  b.handR.rotation.x = 0;

  // torso: lean into the run, twist against the legs, bob twice per cycle
  b.hips.position.y = HIPS_Y + run * (Math.abs(c) * 0.05 - 0.035) + idle * breathe * 0.003;
  b.hips.rotation.y = s * 0.14 * run;
  b.hips.rotation.z = idle * sway * 0.02;
  b.spine.rotation.x = 0.16 * run + idle * breathe * 0.012;
  b.spine.rotation.y = -s * 0.1 * run;
  b.chest.rotation.y = -s * 0.12 * run;
  b.chest.rotation.x = 0.04 * run + idle * breathe * 0.015;
  b.chest.rotation.z = -idle * sway * 0.015;
  b.neck.rotation.x = -0.1 * run;
  b.head.rotation.x = -0.06 * run;
  b.head.rotation.y = idle * Math.sin(t * 0.35) * 0.25;
  b.head.rotation.z = c * 0.03 * run;
}

/** Looking at a phone held in the right hand. */
export function posePhone(b: HumanBones, t: number) {
  b.upperArmR.rotation.set(-0.3, 0.15, -0.05);
  b.forearmR.rotation.set(-1.55, 0, 0);
  b.handR.rotation.set(-0.35, 0, 0.2);
  b.upperArmL.rotation.set(-0.25, -0.3, 0.1);
  b.forearmL.rotation.set(-1.4, 0, 0);
  b.handL.rotation.set(0, 0, -0.4);
  b.neck.rotation.x = 0.25;
  b.head.rotation.set(0.35 + Math.sin(t * 0.5) * 0.04, 0, 0);
}

/** Thrown out of the train: arms windmilling, legs kicking. `f` 0–1. */
export function poseFlail(b: HumanBones, f: number, t: number) {
  const w = t * 11;
  b.upperArmL.rotation.set(-2.5 * f + Math.sin(w) * 0.5 * f, 0, 0.5 * f);
  b.upperArmR.rotation.set(-2.5 * f + Math.cos(w) * 0.5 * f, 0, -0.5 * f);
  b.forearmL.rotation.x = -0.6 * f;
  b.forearmR.rotation.x = -0.6 * f;
  b.thighL.rotation.x = (-0.4 + Math.sin(w) * 0.6) * f;
  b.thighR.rotation.x = (-0.4 - Math.sin(w) * 0.6) * f;
  b.shinL.rotation.x = (0.5 + Math.max(0, Math.cos(w)) * 0.6) * f;
  b.shinR.rotation.x = (0.5 + Math.max(0, -Math.cos(w)) * 0.6) * f;
  b.spine.rotation.x = -0.15 * f;
  b.head.rotation.x = -0.2 * f;
}

/** Right arm pointing straight out (0–1), elbow nearly straight. */
export function posePoint(b: HumanBones, k: number) {
  b.upperArmR.rotation.set(-1.45 * k, 0, -0.1 * k);
  b.forearmR.rotation.x = -0.12 * k;
  b.handR.rotation.x = 0.1 * k;
  b.chest.rotation.y = -0.15 * k;
}

/** Holding the card reader out in front. */
export function poseHoldOut(b: HumanBones, k: number) {
  b.upperArmR.rotation.set(-0.55 * k, 0.15 * k, -0.05 * k);
  b.forearmR.rotation.x = -1.0 * k;
}

/** Legs folding into a squat with flat feet: thigh forward `a`, knee 2a, foot −a (thigh and shin are equally long). Returns how far the hips drop. */
function foldLegs(b: HumanBones, a: number, spread = 0.12) {
  for (const s of ['L', 'R'] as const) {
    b[`thigh${s}`].rotation.x = -a;
    b[`thigh${s}`].rotation.z = s === 'L' ? spread : -spread;
    b[`shin${s}`].rotation.x = 2 * a;
    b[`foot${s}`].rotation.x = -a;
  }
  return 0.83 * (1 - Math.cos(a));
}

/**
 * Bench press, lying on the back (the caller rotates the body to lie down).
 * `k` 0 = bar on the chest, 1 = arms locked out.
 */
export function poseBench(b: HumanBones, k: number) {
  for (const s of ['L', 'R'] as const) {
    const out = s === 'L' ? 1 : -1;
    b[`thigh${s}`].rotation.set(0.25, 0, out * 0.28);
    b[`shin${s}`].rotation.x = 1.45;
    b[`foot${s}`].rotation.x = -0.3;
    b[`upperArm${s}`].rotation.set(-0.55 - 1.0 * k, 0, out * (1.05 - 0.75 * k));
    b[`forearm${s}`].rotation.set(-1.55 * (1 - k) - 0.05, 0, 0);
  }
  b.head.rotation.x = -0.1;
}

/** Back squat, bar on the shoulders. `d` 0 = standing, 1 = deep squat. */
export function poseSquat(b: HumanBones, d: number) {
  const a = 1.2 * d;
  b.hips.position.y -= foldLegs(b, a, 0.16);
  b.spine.rotation.x = 0.5 * d;
  b.chest.rotation.x = 0.1 * d;
  b.neck.rotation.x = -0.3 * d;
  b.head.rotation.x = -0.25 * d;
  for (const s of ['L', 'R'] as const) {
    const out = s === 'L' ? 1 : -1;
    b[`upperArm${s}`].rotation.set(0.35, 0, out * 1.25);
    b[`forearm${s}`].rotation.set(-2.1, out * 0.3, 0);
  }
}

/** Deadlift. `d` 0 = standing tall with the bar, 1 = bar on the floor. */
export function poseDeadlift(b: HumanBones, d: number) {
  const a = 0.75 * d;
  b.hips.position.y -= foldLegs(b, a, 0.08);
  const lean = 0.95 * d;
  b.spine.rotation.x = lean * 0.6;
  b.chest.rotation.x = lean * 0.4;
  b.neck.rotation.x = -0.45 * d;
  b.head.rotation.x = -0.2 * d;
  for (const s of ['L', 'R'] as const) {
    const out = s === 'L' ? 1 : -1;
    b[`upperArm${s}`].rotation.set(-lean + 0.05, 0, out * 0.08);
    b[`forearm${s}`].rotation.set(-0.05, 0, 0);
  }
}

/** Front crawl (the caller turns the body face down). */
export function poseSwim(b: HumanBones, t: number) {
  const w = t * 3.2;
  b.upperArmL.rotation.set(-w % (Math.PI * 2), 0, 0.15);
  b.upperArmR.rotation.set(-(w + Math.PI) % (Math.PI * 2), 0, -0.15);
  b.forearmL.rotation.x = -0.25;
  b.forearmR.rotation.x = -0.25;
  b.thighL.rotation.x = Math.sin(t * 9) * 0.25;
  b.thighR.rotation.x = -Math.sin(t * 9) * 0.25;
  b.shinL.rotation.x = 0.2 + Math.max(0, Math.sin(t * 9)) * 0.3;
  b.shinR.rotation.x = 0.2 + Math.max(0, -Math.sin(t * 9)) * 0.3;
  b.footL.rotation.x = 0.6;
  b.footR.rotation.x = 0.6;
  b.head.rotation.y = Math.sin(w) * 0.5;
  b.chest.rotation.y = Math.sin(w) * 0.25;
}

/** Fighting stance: hands up, knees soft. `punch` 0–1 throws the right (1) or left (-1) hand. */
export function poseGuard(b: HumanBones, t: number, punch: number) {
  const bob = Math.sin(t * 6) * 0.03;
  b.hips.position.y = 0.92 + bob;
  for (const s of ['L', 'R'] as const) {
    const out = s === 'L' ? 1 : -1;
    const k = s === 'R' ? Math.max(0, punch) : Math.max(0, -punch);
    b[`thigh${s}`].rotation.set(-0.18, 0, out * 0.12);
    b[`shin${s}`].rotation.x = 0.3;
    b[`foot${s}`].rotation.x = -0.12;
    b[`upperArm${s}`].rotation.set(-0.9 - 0.65 * k, 0, out * (0.35 - 0.25 * k));
    b[`forearm${s}`].rotation.x = -1.9 * (1 - k) - 0.05;
  }
  b.chest.rotation.y = -punch * 0.35;
  b.spine.rotation.x = 0.12;
  b.head.rotation.x = 0.08;
}

/** Clinch / grappling: bent forward, arms wrapped around the partner. `sway` −1…1. */
export function poseGrapple(b: HumanBones, sway: number) {
  b.hips.position.y = 0.84;
  for (const s of ['L', 'R'] as const) {
    const out = s === 'L' ? 1 : -1;
    b[`thigh${s}`].rotation.set(-0.45 + out * sway * 0.15, 0, out * 0.22);
    b[`shin${s}`].rotation.x = 0.7;
    b[`foot${s}`].rotation.x = -0.25;
    b[`upperArm${s}`].rotation.set(-1.25, 0, out * 0.25);
    b[`forearm${s}`].rotation.x = -0.9;
  }
  b.spine.rotation.set(0.45, 0, sway * 0.12);
  b.chest.rotation.x = 0.2;
  b.head.rotation.x = -0.2;
}

/** In the air: knees drawn up, arms out for balance. `k` 0–1 how tucked. */
export function poseJump(b: HumanBones, k: number) {
  for (const s of ['L', 'R'] as const) {
    const out = s === 'L' ? 1 : -1;
    b[`thigh${s}`].rotation.x = -0.75 * k;
    b[`shin${s}`].rotation.x = 1.1 * k;
    b[`foot${s}`].rotation.x = 0.2 * k;
    b[`upperArm${s}`].rotation.x = -0.5 * k;
    b[`upperArm${s}`].rotation.z = out * 0.55 * k;
    b[`forearm${s}`].rotation.x = -0.6 * k;
  }
  b.spine.rotation.x = 0.1 * k;
}

/** Rolled up in a ball for a dodge roll. `k` 0–1 how tucked. */
export function poseRoll(b: HumanBones, k: number) {
  for (const s of ['L', 'R'] as const) {
    const out = s === 'L' ? 1 : -1;
    b[`thigh${s}`].rotation.set(-1.7 * k, 0, out * 0.1 * k);
    b[`shin${s}`].rotation.x = 2.2 * k;
    b[`foot${s}`].rotation.x = 0.3 * k;
    b[`upperArm${s}`].rotation.set(-1.1 * k, 0, out * 0.2 * k);
    b[`forearm${s}`].rotation.x = -1.4 * k;
  }
  b.hips.position.y = HIPS_Y - 0.25 * k;
  b.spine.rotation.x = 0.55 * k;
  b.chest.rotation.x = 0.35 * k;
  b.neck.rotation.x = 0.4 * k;
}

/** Hanging from a ledge by the hands: arms overhead, legs hanging, looking up. */
export function poseHang(b: HumanBones, t: number) {
  const sway = Math.sin(t * 1.6) * 0.04;
  for (const s of ['L', 'R'] as const) {
    const out = s === 'L' ? 1 : -1;
    b[`upperArm${s}`].rotation.set(-2.85, 0, out * 0.22);
    b[`forearm${s}`].rotation.x = -0.18;
    b[`hand${s}`].rotation.x = -0.3;
    b[`thigh${s}`].rotation.x = -0.12 + (s === 'L' ? sway : -sway);
    b[`shin${s}`].rotation.x = 0.35;
    b[`foot${s}`].rotation.x = 0.35;
  }
  b.spine.rotation.x = 0.05;
  b.chest.rotation.x = -0.05;
  b.neck.rotation.x = -0.2;
  b.head.rotation.x = -0.25;
}

/**
 * Climbing onto a top at progress k (0–1): hands on the edge, pulling then
 * pressing the body up, a knee onto the top, then standing up. `from` is how
 * high the hands start (1 = overhead, from a hang; 0.5 = chest high, a mantle).
 */
export function poseClimb(b: HumanBones, k: number, from = 1) {
  const press = Math.min(1, k / 0.6); // 0 hands high → 1 arms straight down pushing
  const stand = Math.max(0, (k - 0.6) / 0.4);
  const arm = -2.85 * from * (1 - press) + -0.35 * press;
  for (const s of ['L', 'R'] as const) {
    const out = s === 'L' ? 1 : -1;
    b[`upperArm${s}`].rotation.set(arm * (1 - stand), 0, out * (0.25 - 0.1 * press));
    b[`forearm${s}`].rotation.x = -(0.3 + Math.sin(press * Math.PI) * 1.2) * (1 - stand);
  }
  // one knee up onto the top, the other leg follows
  const knee = Math.sin(Math.min(1, k / 0.75) * Math.PI);
  b.thighL.rotation.x = -1.6 * knee;
  b.shinL.rotation.x = 1.9 * knee;
  b.thighR.rotation.x = -0.4 * knee * (1 - stand);
  b.shinR.rotation.x = 0.6 * knee;
  b.spine.rotation.x = 0.45 * (1 - stand) * press + 0.1;
  b.chest.rotation.x = 0.15 * (1 - stand);
  b.head.rotation.x = -0.15 * (1 - press);
}

/**
 * Over a low obstacle at progress k: a speed vault (one hand on the top, legs
 * swung through to the side) or a kong vault (both hands, legs tucked through).
 */
export function poseVault(b: HumanBones, k: number, kong: boolean) {
  const w = Math.sin(Math.min(1, k) * Math.PI);
  if (kong) {
    for (const s of ['L', 'R'] as const) {
      const out = s === 'L' ? 1 : -1;
      b[`upperArm${s}`].rotation.set(-1.5 * w + (k > 0.55 ? 0.6 * w : 0), 0, out * 0.25 * w);
      b[`forearm${s}`].rotation.x = -0.2 * w;
      b[`thigh${s}`].rotation.x = -1.5 * w;
      b[`shin${s}`].rotation.x = 2.0 * w;
    }
    b.spine.rotation.x = 0.55 * w;
    b.chest.rotation.x = 0.25 * w;
    b.head.rotation.x = -0.35 * w;
    return;
  }
  // left hand down on the top, legs together swinging out to the right
  b.upperArmL.rotation.set(-0.5 * w, 0, 0.45 * w);
  b.forearmL.rotation.x = -0.1 * w;
  b.upperArmR.rotation.set(-0.9 * w, 0, -0.9 * w);
  b.forearmR.rotation.x = -0.6 * w;
  for (const s of ['L', 'R'] as const) {
    b[`thigh${s}`].rotation.set(-1.25 * w, 0, -0.45 * w);
    b[`shin${s}`].rotation.x = 0.9 * w;
    b[`foot${s}`].rotation.x = 0.3 * w;
  }
  b.hips.rotation.z = 0.35 * w;
  b.spine.rotation.set(0.2 * w, 0, -0.3 * w);
  b.head.rotation.z = 0.2 * w;
}

/** Sliding feet first: front leg out, back leg folded under, leaning back on one hand. */
export function poseSlide(b: HumanBones, k: number) {
  b.thighL.rotation.set(-1.45 * k, 0, 0.05 * k);
  b.shinL.rotation.x = 0.12 * k;
  b.footL.rotation.x = -0.2 * k;
  b.thighR.rotation.set(-0.35 * k, 0, -0.15 * k);
  b.shinR.rotation.x = 2.0 * k;
  b.footR.rotation.x = 0.4 * k;
  b.upperArmR.rotation.set(0.7 * k, 0, -0.45 * k);
  b.forearmR.rotation.x = -0.1 * k;
  b.upperArmL.rotation.set(-0.9 * k, 0, 0.35 * k);
  b.forearmL.rotation.x = -0.7 * k;
  b.hips.position.y = HIPS_Y - 0.55 * k;
  b.spine.rotation.x = -0.5 * k;
  b.chest.rotation.x = 0.1 * k;
  b.head.rotation.x = 0.35 * k;
}
