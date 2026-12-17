import { stepRate } from '../movement/gait';
import { LIMB, legAngles } from './fk';
import { clamp01, HIPS_Y, lerp, smooth, type Pose } from './pose';
import { REST_JOINTS } from './rig';

/**
 * Walking and running legs that don't slide: each foot is planted for the
 * stance part of its cycle and moves backwards under the hips at exactly the
 * body's speed, then swings forward through the air to the next footfall.
 * The legs are solved with IK to those foot positions, so stride length,
 * cadence and speed always agree.
 */
export interface GaitShape {
  /** Steps per second. */
  rate: number;
  /** Fraction of a cycle each foot is on the ground (walk > 0.5, run < 0.5). */
  duty: number;
  /** How far the foot travels on the ground under the hips (m). */
  stance: number;
  /** How high the swinging foot lifts (m) and how much it tucks up behind (m). */
  lift: number;
  tuck: number;
  /** 0 walking … 1 sprinting. */
  run: number;
  /** How far the hips sit below standing (m). */
  sink: number;
}

/** Ankle height above the sole (m). */
const ANKLE = REST_JOINTS.footL[1];
const HIP_JOINT = REST_JOINTS.thighL[1];

/** Longest the leg reaches from hip joint to ankle without locking the knee (m). */
const REACH = 0.995 * (LIMB.thigh + LIMB.shin);
/** Up-down hip bob: walkers rise over the stance leg (+), runners sink into it (−). */
const bobAmp = (run: number, speed: number) => lerp(0.018, -0.025, run) * clamp01(speed / 1.5);

export function gaitShape(speed: number): GaitShape {
  const v = Math.max(0, speed);
  const run = clamp01((v - 2.6) / 5);
  // walkers take quicker, shorter steps rather than longer than a leg allows
  const rate = Math.max(stepRate(v), Math.min(v / 0.85, 2.9));
  const cycle = 2 / rate;
  const sink = lerp(0.025, 0.11, run) * clamp01(v / 1.5);
  // how far the planted foot can travel: a walker rolls over a long stance
  // (the hips dip at its ends), a runner's foot stays where the bent leg reaches
  const endBob = bobAmp(run, v) * Math.cos(2 * Math.PI * 0.2);
  const endDown = HIP_JOINT - sink - endBob - ANKLE;
  const runStance = 2 * Math.sqrt(Math.max(0, REACH * REACH - endDown * endDown));
  const maxStance = lerp(0.82, runStance, smooth(run * 2));
  const duty0 = lerp(0.62, 0.34, smooth((v - 2) / 4));
  const stance = Math.min(v * duty0 * cycle, maxStance);
  // the foot is down exactly as long as the body takes to pass over it
  const duty = v > 0.05 ? Math.max(0.12, stance / (v * cycle)) : duty0;
  return {
    rate, duty, run, sink,
    stance: v > 0.05 ? v * duty * cycle : 0,
    lift: lerp(0.06, 0.2, run) * clamp01(v / 1.2),
    tuck: lerp(0.0, 0.32, run),
  };
}

/**
 * Foot position relative to the hip joint at cycle phase p (0–1, 0 = heel
 * strike) for one leg: forward (m), down (m) and the sole's pitch in the
 * world (+ toes down).
 */
export function footAt(g: GaitShape, p: number, hipDown: number): { fwd: number; down: number; pitch: number } {
  const ph = ((p % 1) + 1) % 1;
  if (ph < g.duty) {
    const u = ph / g.duty;
    // planted: rolls from heel to toe as it goes back under the body
    const pitch = u < 0.15 ? -0.25 * (1 - u / 0.15) : u > 0.7 ? 0.65 * ((u - 0.7) / 0.3) : 0;
    return { fwd: g.stance * (0.5 - u), down: hipDown, pitch };
  }
  const w = (ph - g.duty) / (1 - g.duty);
  // swinging: up and through, the heel kicked up behind at speed, toes up before the strike
  const fwd = g.stance * (-0.5 + smooth(w)) - g.tuck * Math.sin(Math.PI * Math.min(1, w * 1.6)) * (1 - w);
  const down = hipDown - g.lift * Math.sin(Math.PI * w) - g.tuck * 0.9 * Math.sin(Math.PI * Math.min(1, w * 1.4)) * (1 - w * 0.6);
  const pitch = w < 0.3 ? 0.65 * (1 - w / 0.3) : -0.25 * smooth((w - 0.5) / 0.5);
  return { fwd, down, pitch };
}

/**
 * Hip-joint height above the feet's root at cycle phase p: the wanted height
 * (walkers rise over the stance leg, runners sink into it), but never higher
 * than a planted foot lets the leg reach.
 */
export function hipHeight(g: GaitShape, p: number, speed: number) {
  const bob = Math.cos(4 * Math.PI * (p - g.duty / 2));
  let hip = HIP_JOINT - g.sink + bobAmp(g.run, speed) * bob;
  for (const ph of [p, p + 0.5]) {
    const q = ((ph % 1) + 1) % 1;
    if (q >= g.duty) continue;
    const fwd = g.stance * (0.5 - q / g.duty);
    hip = Math.min(hip, ANKLE + Math.sqrt(Math.max(0, REACH * REACH - fwd * fwd)));
  }
  return hip;
}

/**
 * Writes the locomotion pose for cycle phase `p` (the left leg's; the right
 * is half a cycle behind) at a speed into `out`. `t` drives breathing.
 */
export function locomotionPose(out: Pose, p: number, speed: number, t: number, lean = 0) {
  const g = gaitShape(speed);
  const moving = clamp01(speed / 0.6);
  const hip = hipHeight(g, p, speed);
  const hipDown = hip - ANKLE;
  const legs = [['L', p], ['R', p + 0.5]] as const;
  const fwds: number[] = [];
  for (const [side, ph] of legs) {
    const f = footAt(g, ph, hipDown);
    const scaleIn = moving;
    const ik = legAngles(f.fwd * scaleIn, f.down);
    const th = out.rot[`thigh${side}`], sh = out.rot[`shin${side}`], ft = out.rot[`foot${side}`];
    th[0] = ik.thighX;
    th[1] = 0;
    th[2] = (side === 'L' ? 0.035 : -0.035) * (1 - g.run * 0.5);
    sh[0] = ik.shinX;
    sh[1] = sh[2] = 0;
    // the sole's world pitch minus what the leg already turns it by
    ft[0] = f.pitch * moving - (ik.thighX + ik.shinX);
    ft[1] = ft[2] = 0;
    fwds.push(f.fwd / Math.max(0.2, g.stance * 0.5 + g.tuck * 0.3));
  }
  out.hipsY = hip + (HIPS_Y - HIP_JOINT);
  out.hipsZ = 0;
  out.hipsX = 0;

  // arms swing against the legs: left arm with the right leg
  const armAmp = lerp(0.3, 0.95, g.run) * moving;
  const elbow = lerp(0.25, 1.5, g.run * moving) + 0.15 * (1 - moving);
  const breathe = Math.sin(t * 1.7) * (1 - moving);
  for (const [side, i] of [['L', 1], ['R', 0]] as const) {
    const out1 = side === 'L' ? 1 : -1;
    const swing = Math.max(-1.2, Math.min(1.2, fwds[i]!));
    const ua = out.rot[`upperArm${side}`], fa = out.rot[`forearm${side}`], hd = out.rot[`hand${side}`];
    ua[0] = -swing * armAmp + 0.04 * (1 - moving) + breathe * 0.015 * out1;
    ua[1] = 0;
    ua[2] = out1 * (0.08 + 0.06 * g.run);
    // the elbow closes as the arm comes forward
    fa[0] = -(elbow + Math.max(0, swing) * 0.35 * g.run);
    fa[1] = fa[2] = 0;
    hd[0] = hd[1] = hd[2] = 0;
  }

  // torso: lean, a twist against the legs, the head steady
  const twist = (fwds[0]! - fwds[1]!) * 0.5;
  out.rot.hips[0] = 0;
  out.rot.hips[1] = twist * lerp(0.08, 0.16, g.run) * moving;
  out.rot.hips[2] = Math.sin(t * 0.6) * 0.015 * (1 - moving);
  out.rot.spine[0] = lerp(0.03, 0.12, g.run) * moving + lean + breathe * 0.01;
  out.rot.spine[1] = -twist * 0.08 * moving;
  out.rot.spine[2] = 0;
  out.rot.chest[0] = 0.03 * g.run + breathe * 0.012;
  out.rot.chest[1] = -twist * 0.1 * moving;
  out.rot.chest[2] = 0;
  // keep the eyes level: the neck and head take back most of the lean
  const pitch = out.rot.spine[0] + out.rot.chest[0];
  out.rot.neck[0] = -pitch * 0.45;
  out.rot.neck[1] = out.rot.neck[2] = 0;
  out.rot.head[0] = -pitch * 0.35;
  out.rot.head[1] = Math.sin(t * 0.35) * 0.22 * (1 - moving);
  out.rot.head[2] = 0;
}
