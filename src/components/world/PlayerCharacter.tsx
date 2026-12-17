import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { playFootstep } from '../../audio/footsteps';
import * as THREE from 'three';
import type { WorldXZ } from '../../game/world/projection';
import { ARRIVE_EPSILON } from '../../game/world/movement';
import { sampleGround, stepMotion, type BlockedFn } from '../../game/movement/groundMotion';
import type { PlayerPhysics } from '../../game/physics/rapier/playerPhysics';
import type { PropCollider } from '../../game/world/propCollider';
import { solidBlocked, solidGround, type SolidSource } from '../../game/parkour/solids';
import { createMover, placeMover, speedOf, stepMover, type MoveEvents, type MoveInput, type Mover } from '../../game/movement/movementController';
import { gaitFor, landingDip } from '../../game/movement/gait';
import { ankleFrom, footPlacement, LEG } from '../../game/movement/footPlacement';
import { sfx } from '../../audio';

import { Humanoid, type HumanBones, type Outfit } from './humanoid/Humanoid';
import { RealisticHumanoid, useRunnerModel } from './humanoid/RealisticHumanoid';
import { poseFlail, poseLocomotion, resetPose } from './humanoid/animate';
import { Animator } from '../../game/animation/animator';
import { SecondaryMotion } from '../../game/animation/secondaryMotion';
import { applyPose } from '../../game/animation/pose';
import { Tumble } from '../../game/physics/tumble';
import { defaultAppearance, type Appearance } from '../../game/player/appearance';
import { ITEMS } from '../../data/items';
import { buildItemModel, disposeItemModel } from './items/itemModels';
import { heldMods, moveDir, type ControlState } from './controls';

/** Height of the point the body turns around in a roll (about the belly when tucked). */
const ROLL_PIVOT = 0.5;

/** Scripted control used by cutscenes: when active, normal movement is paused. */
export interface ScriptedPose {
  active: boolean;
  /** Body tilt around local x (radians), e.g. tumbling when thrown. */
  tilt: number;
  yaw: number;
  /** Arms raised 0–1 (flailing). */
  flail: number;
}

interface PlayerCharacterProps {
  color: string;
  appearance?: Appearance;
  /** Body fat / muscle 0–1. */
  shape?: { fat: number; muscle: number };
  /** Shared live position; the camera rig reads it every frame. */
  positionRef: MutableRefObject<THREE.Vector3>;
  target: WorldXZ | null;
  collider: { isBlocked(p: WorldXZ, radius?: number): boolean } | null;
  onArrive: (point: WorldXZ) => void;
  groundHeight: (p: WorldXZ) => number;
  /** Ground under (x, z) for feet at height y (layered under bridges); falls back to groundHeight. */
  groundBelow?: (x: number, z: number, y: number) => number;
  /** Extra no-go areas on top of building walls (e.g. the track bed). `layered`: the caller checks steps itself. */
  extraBlocked?: (p: WorldXZ, from: WorldXZ, layered?: boolean) => boolean;
  visible: boolean;
  scriptRef: MutableRefObject<ScriptedPose>;
  /** Item ids held in the left / right hand (a 2-handed item sits in both). */
  held?: { handL?: string; handR?: string };
  /** Arrow keys / WASD steer the player relative to the camera. */
  controlRef?: MutableRefObject<ControlState>;
  /** Keyboard steering is allowed (no dialogue, cutscene, training…). */
  canSteer?: boolean;
  /** Keyboard steering started: drop any click-to-walk route. */
  onSteerStart?: () => void;
  /** Keyboard steering ended at this point. */
  onSteerEnd?: (point: WorldXZ) => void;
  /** Standing still doing something (fishing): face this point and hold the pose. */
  activity?: { face: WorldXZ; pose: 'fish' | 'chop' | 'mine'; period?: number } | null;
  /** Solids with heights (outdoors): stood on and run into instead of the flat collider. */
  solids?: readonly SolidSource[];
  /** Every frame after the controller step: what happened (for courses and style points). */
  onMoveEvents?: (ev: MoveEvents, m: Mover, dt: number) => void;
  /** R goes here instead of the last steady spot when it returns a point (a course's last gate). */
  resetPoint?: () => { x: number; y: number; z: number; yaw: number } | null;
  /**
   * Rapier outdoors (game/physics/rapier): when set together with `solids`,
   * the body is a capsule moved by the character controller and the parkour
   * queries read the colliders; `solids` is then only the fallback.
   */
  physics?: PlayerPhysics | null;
  /** Player-built houses, added to the physics world when they change. */
  houses?: () => PropCollider | null;
}


/** How often a grounded, steady spot is remembered for R (reset), seconds. */
const SAFE_EVERY = 0.5;

/** The player: skinned humanoid driven by the movement controller, with procedural run/idle animation. */
export function PlayerCharacter({ color, appearance, shape, positionRef, target, collider, onArrive, groundHeight, groundBelow, extraBlocked, visible, scriptRef, held, controlRef, canSteer, onSteerStart, onSteerEnd, activity, solids, onMoveEvents, resetPoint, physics, houses }: PlayerCharacterProps) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const bones = useRef<HumanBones | null>(null);
  /** The realistic body once it has loaded (the procedural one until then, or with ?procedural=1). */
  const runner = useRunnerModel();
  const run = useRef(0);
  /** Body pose from the movement state (game/animation). */
  const animator = useRef(new Animator());
  /** Springy physical responses on top of the animation (game/animation/secondaryMotion). */
  const secondary = useRef(new SecondaryMotion());
  /** The ragdoll while knocked down (game/physics). */
  const tumble = useRef(new Tumble());
  /** Debug autopilot: last frame's jump, so a held auto jump presses once. */
  const autoJumpWas = useRef(false);
  const lastStep = useRef(0);
  const wallStep = useRef(0);
  const arrivedFor = useRef<WorldXZ | null>(null);
  const steering = useRef(false);
  /** Keys pressed since the last frame (consumed by the next controller step). */
  const pressed = useRef({ jump: false, roll: false, reset: false });
  /** Position, momentum and movement state (game/movement/movementController). */
  const mover = useRef<Mover | null>(null);
  /** Last steady spot on the ground, for R. */
  const safe = useRef<{ x: number; y: number; z: number; at: number } | null>(null);
  /** Smoothed pelvis drop from foot placement (m), crouch depth (m), lean (rad), last speed (m/s), acceleration (m/s²). */
  const footDrop = useRef(0);
  const crouch = useRef(0);
  const lean = useRef(0);
  const lastSpeed = useRef(0);
  const accel = useRef(0);
  /** Time since the last landing (s) and how hard it was, for the legs giving. */
  const dip = useRef({ t: -1, impact: 0, hold: 0 });
  const onMoveRef = useRef(onMoveEvents);
  onMoveRef.current = onMoveEvents;
  const resetPointRef = useRef(resetPoint);
  resetPointRef.current = resetPoint;
  const canSteerRef = useRef(!!canSteer);
  canSteerRef.current = !!canSteer;

  // Space jumps, Q rolls, R resets to the last steady spot (only while you could move with the keys)
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat || !canSteerRef.current || scriptRef.current.active) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        pressed.current.jump = true;
      } else if (e.code === 'KeyQ' && !e.ctrlKey && !e.metaKey) {
        pressed.current.roll = true;
      } else if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey) {
        pressed.current.reset = true;
      }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [scriptRef]);

  // ?debug=1: window.__keravaMove() reads the controller (state, speed, position)
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('debug')) return;
    const win = window as unknown as Record<string, unknown>;
    win.__keravaMove = () => {
      const m = mover.current;
      if (!m) return null;
      const { x, y, z, vy, grounded } = m.motion;
      const trav = m.trav ? { kind: m.trav.kind, k: m.trav.t / m.trav.dur } : null;
      return { state: m.state, speed: speedOf(m), x, y, z, vy, grounded, recover: m.recover, yaw: m.yaw, trav, stateTime: m.stateTime, narrow: m.narrow };
    };
    // lift the player up into the air (m) to try falls: window.__keravaLift(8)
    win.__keravaLift = (h: number) => {
      const m = mover.current;
      if (!m) return;
      m.motion.y += h;
      positionRef.current.y = m.motion.y;
      m.motion.grounded = false;
      m.motion.vy = 0;
      m.state = 'fall';
      m.stateTime = 0;
    };
    return () => {
      delete win.__keravaMove;
      delete win.__keravaLift;
    };
  }, []);

  useFrame((_, dtRaw) => {
    // ?debug=1 can slow the player down to look at an animation (window.__keravaSlow = 0.1)
    const dt = Math.min(0.2, dtRaw * ((window as unknown as { __keravaSlow?: number }).__keravaSlow ?? 1));
    const g = root.current;
    if (!g) return;
    const pos = positionRef.current;
    const script = scriptRef.current;

    if (script.active) {
      g.position.copy(pos);
      g.rotation.y = script.yaw;
      if (body.current) body.current.rotation.x = script.tilt;
      const bn = bones.current;
      if (bn) {
        resetPose(bn);
        poseLocomotion(bn, 0, 0, performance.now() / 1000);
        if (script.flail > 0.01) poseFlail(bn, script.flail, performance.now() / 1000);
      }
      pressed.current = { jump: false, roll: false, reset: false };
      return;
    }
    if (body.current) body.current.rotation.set(0, 0, 0);

    const base = (x: number, z: number, y: number) => (groundBelow ? groundBelow(x, z, y) : groundHeight([x, z]));
    // outdoors with Rapier: the colliders are the solids, the capsule is the body
    const phys = solids && !(window as unknown as { __keravaNoRapier?: boolean }).__keravaNoRapier ? physics ?? null : null;
    if (phys) phys.syncHouses(houses?.() ?? null);
    const solidList = phys ? phys.solids : solids;
    const ground = solidList ? solidGround(base, solidList) : base;
    // something else moved the player (teleport, door, cutscene): start the controller there, on the ground
    let m = mover.current;
    if (!m || Math.hypot(m.motion.x - pos.x, m.motion.z - pos.z) > 0.5 || Math.abs(m.motion.y - pos.y) > 3) {
      const y = ground(pos.x, pos.z, pos.y + 0.5);
      if (m) placeMover(m, pos.x, y, pos.z);
      else m = mover.current = createMover(pos.x, y, pos.z, g.rotation.y);
      safe.current = null;
    }
    const blocked: BlockedFn = solidList
      ? solidBlocked(solidList, (x, z, fx, fz) => !!extraBlocked?.([x, z], [fx, fz], true))
      : (x, z, fx, fz) => !!collider?.isBlocked([x, z]) || !!extraBlocked?.([x, z], [fx, fz], true);
    const keys = pressed.current;
    pressed.current = { jump: false, roll: false, reset: false };
    const steer = !!canSteer && !!controlRef;
    const t = performance.now() / 1000;

    // R: back to the last steady spot on the ground
    const cp = steer && keys.reset ? resetPointRef.current?.() ?? null : null;
    if (cp) {
      placeMover(m, cp.x, cp.y, cp.z);
      m.yaw = cp.yaw;
      g.rotation.y = cp.yaw;
      pos.set(cp.x, cp.y, cp.z);
      dip.current.t = -1;
    } else if (steer && keys.reset && safe.current) {
      const s = safe.current;
      placeMover(m, s.x, s.y, s.z);
      dip.current.t = -1;
    }

    // what the player wants this frame
    // ?debug=1 test autopilot: window.__keravaAuto = { dirX, dirZ, sprint } runs in a world direction
    const auto = (window as unknown as { __keravaAuto?: { dirX: number; dirZ: number; sprint?: boolean; crouch?: boolean; jump?: boolean } | null }).__keravaAuto;
    const autoJump = !!auto?.jump && !autoJumpWas.current;
    autoJumpWas.current = !!auto?.jump;
    const [kx, kz] = auto ? [auto.dirX, auto.dirZ] : steer ? moveDir(controlRef!.current) : [0, 0];
    const mods = auto
      ? { sprint: !!auto.sprint, crouch: !!auto.crouch, jump: !!auto.jump, freestyle: false }
      : steer ? heldMods(controlRef!.current) : { sprint: false, crouch: false, jump: false, freestyle: false };
    const input: MoveInput = {
      dirX: kx, dirZ: kz, sprint: mods.sprint, crouch: mods.crouch, jumpHeld: mods.jump,
      jumpPressed: (steer && keys.jump) || autoJump, rollPressed: steer && keys.roll, freestyle: mods.freestyle,
    };
    let toTarget = false;
    if (kx || kz) {
      if (!steering.current) {
        steering.current = true;
        onSteerStart?.();
      }
    } else if (steering.current) {
      steering.current = false;
      onSteerEnd?.([pos.x, pos.z]);
    } else if (target && arrivedFor.current !== target && m.state !== 'roll') {
      const dx = target[0] - pos.x;
      const dz = target[1] - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= ARRIVE_EPSILON) {
        arrivedFor.current = target;
        onArrive(target);
      } else {
        input.dirX = dx / dist;
        input.dirZ = dz / dist;
        input.arriveDist = dist;
        toTarget = true;
      }
    }
    if (activity && !(input.dirX || input.dirZ) && speedOf(m) < 0.3) {
      // doing something on the spot: turn to face it
      const want = Math.atan2(activity.face[0] - pos.x, activity.face[1] - pos.z);
      let diff = want - m.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      m.yaw += diff * Math.min(1, dt * 6);
    }

    const wasState = m.state;
    phys?.beginFrame(m.motion.x, m.motion.z);
    const ev = stepMover(m, input, dt, ground, blocked, phys ? phys.cp.stepper : stepMotion);
    // knocked down: the ragdoll takes the body from the pose it had, and moves the root until it gets up
    if (ev.action === 'knockdown') tumble.current.start(m, animator.current.pose, outfit.height ?? 1, phys ? { pw: phys.pw, floor: phys.floor, external: true } : undefined);
    tumble.current.step(m, dt, ground, blocked);
    phys?.endFrame(dt);
    onMoveRef.current?.(ev, m, dt);
    const mo = m.motion;
    if (toTarget && ev.blocked && ev.moved < 1e-3) {
      // fully blocked on the way to a target: stop where we are
      arrivedFor.current = target;
      onArrive([mo.x, mo.z]);
    }
    if (m.state === 'roll' && target) arrivedFor.current = target;
    if (visible) {
      const a = ev.action;
      if (a === 'vault' || a === 'kong' || a === 'mantle' || a === 'climb' || a === 'climbUp') sfx('vault');
      else if (a === 'grab') sfx('grab');
      else if (a === 'wallClimb' || a === 'wallrun') sfx('wallStep');
      else if (a === 'slide') sfx('slide');
      else if (a === 'knockdown') sfx('hurt');
      if (tumble.current.thud > 2) sfx('thud', { gain: Math.min(1, 0.35 + tumble.current.thud / 12) });
      if (ev.jumped) sfx(a === 'walljump' ? 'wallStep' : 'jump');
      if (ev.rolled) sfx('roll');
      if (ev.landed !== null && ev.landing !== 'roll') sfx('land', { gain: Math.min(1, 0.4 + ev.landed / 10) });
    }
    if (ev.landed !== null) dip.current = { t: 0, impact: ev.landing === 'roll' ? 0 : ev.landed, hold: ev.landing === 'veryHard' ? 0.45 : ev.landing === 'hard' ? 0.15 : 0 };
    else if (dip.current.t >= 0) dip.current.t += dt;

    // remember steady ground for R
    const steady = mo.grounded && (m.state === 'idle' || m.state === 'walk' || m.state === 'jog' || m.state === 'sprint' || m.state === 'crouch') && m.stateTime > 0.3;
    if (steady && (!safe.current || t - safe.current.at > SAFE_EVERY)) safe.current = { x: mo.x, y: mo.y, z: mo.z, at: t };

    // facing follows the controller, smoothed a little for the eye
    {
      let diff = m.yaw - g.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      g.rotation.y += diff * Math.min(1, dt * 20);
      // getting up the body is posed for the controller's facing exactly: no turning into it
      if ((m.state === 'getup' && wasState === 'tumble') || ev.action === 'knockdown') g.rotation.y = m.yaw;
    }
    pos.set(mo.x, mo.y, mo.z);
    g.position.copy(pos);

    // ---- animation ----
    const sp = speedOf(m);
    accel.current = THREE.MathUtils.lerp(accel.current, (sp - lastSpeed.current) / Math.max(1e-3, dt), Math.min(1, dt * 8));
    const bump = ev.blocked && lastSpeed.current > 3 ? lastSpeed.current - sp : 0;
    lastSpeed.current = sp;
    const rolling = m.state === 'roll';
    const tr = m.trav;
    const hanging = m.state === 'hang';
    const sliding = m.state === 'slide';
    const wallrun = m.state === 'wallrun';
    // on a wall, on a ledge or in a move the body is posed by the move, not by the air or the feet
    const posed = !!tr || hanging || sliding || wallrun || m.state === 'tumble' || m.state === 'getup';
    const airborne = !mo.grounded && !posed;
    const airY = airborne ? Math.max(0, mo.y - ground(mo.x, mo.z, mo.y)) : 0;
    const gait = gaitFor(m.state, sp);
    run.current = THREE.MathUtils.lerp(run.current, gait.stride, Math.min(1, dt * 10));
    // the body pose: gait cycle with planted feet, move poses with hands on the obstacles, blended (game/animation)
    const anim = animator.current;
    const pose = anim.update(m, dt, t, { airHeight: airY, scale: outfit.height ?? 1, tumble: tumble.current });
    if (anim.steps !== lastStep.current) {
      lastStep.current = anim.steps;
      if (visible) playFootstep();
    }
    if (wallrun && visible) {
      const ws = Math.floor(anim.phase * 2);
      if (ws !== wallStep.current) {
        wallStep.current = ws;
        sfx('wallStep', { gain: 0.6 });
      }
    }
    const bn = bones.current;
    if (body.current) {
      body.current.rotation.x = anim.turn.pitch;
      // running on a wall: feet on it, the body leaning out from it
      body.current.rotation.z = anim.turn.roll;
      body.current.position.y = ROLL_PIVOT;
    }
    if (bn) {
      applyPose(bn, pose);
      if (activity?.pose === 'fish') {
        // both hands on the rod, out in front
        bn.upperArmR.rotation.set(-0.75, 0.25, -0.05);
        bn.forearmR.rotation.x = -0.7;
        bn.upperArmL.rotation.set(-0.6, -0.35, 0.05);
        bn.forearmL.rotation.x = -0.9;
      } else if (activity?.pose === 'chop' || activity?.pose === 'mine') {
        // both hands on the handle: wind up over the shoulder, then a fast strike down
        const period = activity.period ?? 2;
        const ph = (t / period) % 1;
        const k = ph < 0.7 ? ph / 0.7 : 1 - (ph - 0.7) / 0.3; // slow lift, quick hit
        const up = activity.pose === 'mine' ? -2.6 : -2.2;
        const lift = -0.5 + (up + 0.5) * k * k;
        bn.upperArmR.rotation.set(lift, 0.3, -0.1);
        bn.forearmR.rotation.x = -0.5 - 0.4 * k;
        bn.upperArmL.rotation.set(lift + 0.15, -0.3, 0.1);
        bn.forearmL.rotation.x = -0.6 - 0.4 * k;
      }
    }
    // feet on uneven ground: plant each foot on the ground under it, lower the hips for the downhill one,
    // and bend the knees for a crouch or a landing
    if (bn) {
      const plant = !airborne && !rolling && !posed ? 1 : 0;
      const yaw = g.rotation.y;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const sx = Math.cos(yaw), sz = -Math.sin(yaw);
      const scale = outfit.height ?? 1;
      const here = sampleGround(ground, mo.x, mo.z, mo.y);
      const slope = here.grade * (here.uphill[0] * fx + here.uphill[1] * fz) * plant;
      const legs = (['L', 'R'] as const).map((side) => ({ thighX: bn[`thigh${side}`].rotation.x, shinX: bn[`shin${side}`].rotation.x, footX: bn[`foot${side}`].rotation.x }));
      const offsets = legs.map((l, i) => {
        if (!plant) return 0;
        const f = ankleFrom(l.thighX, l.shinX, LEG.thigh * scale, LEG.shin * scale).fwd;
        const side = (i === 0 ? 0.1 : -0.1) * scale;
        const px = mo.x + fx * f + sx * side, pz = mo.z + fz * f + sz * side;
        // a foot over a drop or a wall stays with the body: only small differences are the ground's shape
        const off = ground(px, pz, mo.y + 0.3) - mo.y;
        return Math.abs(off) < 0.35 ? off : 0;
      });
      crouch.current = THREE.MathUtils.lerp(crouch.current, plant ? gait.crouch : 0, Math.min(1, dt * 12));
      const give = plant ? landingDip(dip.current.t, dip.current.impact, dip.current.hold) : 0;
      const plan = footPlacement(legs, offsets, slope, scale, 0.3, (crouch.current + give) * scale);
      footDrop.current = THREE.MathUtils.lerp(footDrop.current, plan.pelvisDrop - (crouch.current + give) * scale, Math.min(1, dt * 12));
      bn.hips.position.y -= (footDrop.current + (crouch.current + give) * scale) / scale;
      (['L', 'R'] as const).forEach((side, i) => {
        const l = plan.legs[i]!;
        bn[`thigh${side}`].rotation.x = l.thighX;
        bn[`shin${side}`].rotation.x = l.shinX;
        bn[`foot${side}`].rotation.x = l.footX;
      });
      // lean into a climb, sit back a little going down; lean into a sprint and into speeding up, back when braking
      const want = (m.state === 'crouch' ? gait.lean : 0) + THREE.MathUtils.clamp(accel.current * 0.012, -0.15, 0.12) + give * 0.8;
      lean.current = THREE.MathUtils.lerp(lean.current, plant ? want : 0, Math.min(1, dt * 8));
      bn.spine.rotation.x += THREE.MathUtils.clamp(slope, -0.5, 0.5) * 0.35 * run.current + lean.current;
    }
    // the body's mass on top: leaning into turns, folding into landings, jolted by bumps, arms out on a narrow top
    if (bn) {
      const o = secondary.current.update(dt, {
        vx: m.vx, vz: m.vz, yaw: g.rotation.y, grounded: mo.grounded, landed: ev.landing === 'roll' ? 0 : ev.landed, bump, narrow: m.narrow, posed: posed || rolling || !!activity?.pose,
      });
      bn.spine.rotation.x += o.torsoPitch * 0.4;
      bn.chest.rotation.x += o.torsoPitch * 0.6;
      bn.chest.rotation.z -= o.torsoRoll;
      bn.head.rotation.x += o.headPitch;
      bn.head.rotation.z -= o.headRoll;
      bn.upperArmL.rotation.z += o.armOut;
      bn.upperArmR.rotation.z -= o.armOut;
      bn.forearmL.rotation.x -= o.elbow;
      bn.forearmR.rotation.x -= o.elbow;
    }
  });

  const outfit = useMemo(() => playerOutfit(color, appearance, shape), [color, appearance, shape?.fat, shape?.muscle]);
  const heldL = held?.handL, heldR = held?.handR;
  useEffect(() => {
    const bn = bones.current;
    if (!bn) return;
    const models: THREE.Group[] = [];
    const twoHanded = !!heldR && heldR === heldL && ITEMS[heldR]?.hands === 2;
    for (const [id, bone, side] of [[heldL, bn.handL, -1], [heldR, bn.handR, 1]] as const) {
      if (!id || (twoHanded && side === -1)) continue;
      const m = buildItemModel(id);
      // grip in the palm, tool pointing forward-down like it's being carried
      m.position.set(side * 0.004, -0.09, 0.02);
      m.rotation.set(twoHanded ? -0.5 : -0.25, 0, 0);
      bone.add(m);
      models.push(m);
    }
    return () => {
      for (const m of models) {
        m.removeFromParent();
        disposeItemModel(m);
      }
    };
  }, [heldL, heldR, outfit, runner]);

  return (
    <group ref={root} visible={visible}>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.03, 0]}>
        <circleGeometry args={[0.6, 20]} />
        <meshBasicMaterial color="#000" transparent opacity={0.28} depthWrite={false} />
      </mesh>
      <group ref={body} position-y={ROLL_PIVOT}>
        <group position-y={-ROLL_PIVOT}>
          {runner ? <RealisticHumanoid model={runner} bonesRef={bones} height={outfit.height ?? 1} /> : <Humanoid outfit={outfit} bonesRef={bones} />}
        </group>
      </group>
    </group>
  );
}

/** The player's look as a humanoid outfit. */
/** The player's model outfit; `shape` (fat / muscle 0–1) comes from bodyShape(). */
export function playerOutfit(color: string, a?: Appearance, shape?: { fat: number; muscle: number }): Outfit {
  const ap = a ?? defaultAppearance(color);
  return {
    top: ap.top,
    legs: ap.legs,
    shoes: ap.shoes,
    skin: ap.skin,
    hair: ap.hair,
    hairStyle: ap.hairStyle,
    facialHair: ap.facialHair,
    eyes: ap.eyes,
    glasses: ap.glasses,
    hat: ap.hat,
    hatColor: ap.hatColor,
    accent: ap.accent,
    backpack: ap.backpack,
    style: ap.topStyle,
    build: ap.build,
    height: ap.height,
    fat: shape?.fat,
    muscle: shape?.muscle,
  };
}
