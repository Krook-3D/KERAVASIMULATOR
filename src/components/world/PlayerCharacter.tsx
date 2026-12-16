import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { playFootstep } from '../../audio/footsteps';
import * as THREE from 'three';
import type { WorldXZ } from '../../game/world/projection';
import { ARRIVE_EPSILON, JUMP, ROLL, rollSpin, WALK_SPEED } from '../../game/world/movement';
import { createMotion, sampleGround, stepMotion, type MotionState } from '../../game/movement/groundMotion';
import { ankleFrom, footPlacement, LEG } from '../../game/movement/footPlacement';
import { sfx } from '../../audio';

import { Humanoid, type HumanBones, type Outfit } from './humanoid/Humanoid';
import { poseFlail, poseJump, poseLocomotion, poseRoll, resetPose } from './humanoid/animate';
import { defaultAppearance, type Appearance } from '../../game/player/appearance';
import { ITEMS } from '../../data/items';
import { buildItemModel, disposeItemModel } from './items/itemModels';
import { moveDir, type ControlState } from './controls';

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
}


/** The player: skinned humanoid with click-to-move, wall sliding and procedural run/idle animation. */
export function PlayerCharacter({ color, appearance, shape, positionRef, target, collider, onArrive, groundHeight, groundBelow, extraBlocked, visible, scriptRef, held, controlRef, canSteer, onSteerStart, onSteerEnd, activity }: PlayerCharacterProps) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const bones = useRef<HumanBones | null>(null);
  const run = useRef(0);
  const walkPhase = useRef(0);
  const lastStep = useRef(0);
  const arrivedFor = useRef<WorldXZ | null>(null);
  const steering = useRef(false);
  /** Jump requested by Space, consumed by the next motion step. */
  const wantJump = useRef(false);
  /** Feet position, vertical speed and grounded state (game/movement/groundMotion). */
  const motion = useRef<MotionState | null>(null);
  /** Smoothed pelvis drop from foot placement (m). */
  const footDrop = useRef(0);
  /** Roll in progress: seconds into it (−cooldown left when ≥ ROLL.time), direction. */
  const roll = useRef({ t: -1, dx: 0, dz: 0, cool: 0 });
  const canSteerRef = useRef(!!canSteer);
  canSteerRef.current = !!canSteer;

  // Space jumps, Shift rolls (only while you could walk with the keys)
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat || !canSteerRef.current || scriptRef.current.active) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const r = roll.current;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!motion.current?.grounded || r.t >= 0) return;
        wantJump.current = true;
        sfx('jump');
      } else if (e.key === 'Shift') {
        if (!motion.current?.grounded || r.t >= 0 || r.cool > 0) return;
        const g = root.current;
        const [kx, kz] = controlRef ? moveDir(controlRef.current) : [0, 0];
        const yaw = kx || kz ? Math.atan2(kx, kz) : g?.rotation.y ?? 0;
        roll.current = { t: 0, dx: Math.sin(yaw), dz: Math.cos(yaw), cool: 0 };
        if (g) g.rotation.y = yaw;
        sfx('roll');
      }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [controlRef, scriptRef]);

  useFrame((_, dtRaw) => {
    // ?debug=1 can slow the player down to look at an animation (window.__keravaSlow = 0.1)
    const dt = dtRaw * ((window as unknown as { __keravaSlow?: number }).__keravaSlow ?? 1);
    const g = root.current;
    if (!g) return;
    const pos = positionRef.current;
    let moving = false;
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
      return;
    }
    if (body.current) body.current.rotation.x = 0;

    const ground = (x: number, z: number, y: number) => (groundBelow ? groundBelow(x, z, y) : groundHeight([x, z]));
    // something else moved the player (teleport, door, cutscene): start the motion there, on the ground
    let m = motion.current;
    if (!m || Math.hypot(m.x - pos.x, m.z - pos.z) > 0.5 || Math.abs(m.y - pos.y) > 3) {
      m = motion.current = createMotion(pos.x, ground(pos.x, pos.z, pos.y + 0.5), pos.z);
    }
    const blocked = (x: number, z: number, fx: number, fz: number) => !!collider?.isBlocked([x, z]) || !!extraBlocked?.([x, z], [fx, fz], true);
    const rl = roll.current;
    if (rl.cool > 0) rl.cool -= dt;
    const rolling = rl.t >= 0;
    const [kx, kz] = canSteer && controlRef && !rolling ? moveDir(controlRef.current) : [0, 0];
    // what the player wants this frame: a direction, a speed, and how far at most
    let dirX = 0, dirZ = 0, speed = 0, maxDist: number | undefined;
    let turnTo: number | null = null, turnRate = 14;
    let toTarget = false;
    if (rolling) {
      // the roll carries you forward whatever the keys say
      rl.t += dt;
      dirX = rl.dx;
      dirZ = rl.dz;
      speed = ROLL.speed;
      maxDist = ROLL.speed * Math.min(dt, Math.max(0, ROLL.time - (rl.t - dt)));
      if (rl.t >= ROLL.time) {
        rl.t = -1;
        rl.cool = ROLL.cooldown;
        if (visible) sfx('land', { gain: 0.6 });
      }
      if (target) arrivedFor.current = target;
      moving = true;
    } else if (kx || kz) {
      if (!steering.current) {
        steering.current = true;
        onSteerStart?.();
      }
      dirX = kx;
      dirZ = kz;
      speed = WALK_SPEED;
      turnTo = Math.atan2(kx, kz);
      moving = true;
    } else if (steering.current) {
      steering.current = false;
      onSteerEnd?.([pos.x, pos.z]);
    } else if (target && arrivedFor.current !== target) {
      const dx = target[0] - pos.x;
      const dz = target[1] - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= ARRIVE_EPSILON) {
        arrivedFor.current = target;
        onArrive(target);
      } else {
        dirX = dx / dist;
        dirZ = dz / dist;
        speed = WALK_SPEED;
        maxDist = dist;
        turnTo = Math.atan2(dx, dz);
        turnRate = 12;
        toTarget = true;
        moving = true;
      }
    }
    const jump = wantJump.current && m.grounded ? JUMP.speed : 0;
    wantJump.current = false;
    // in the air the body keeps the take-off velocity (a little steering only: air control comes with the parkour controller)
    // long frames are split so the motion is the same at any frame rate (and a slow frame can't skip a ledge)
    const res = { moved: 0, blocked: false, landed: null as number | null };
    const chunks = Math.min(8, Math.max(1, Math.ceil(dt / (1 / 30))));
    for (let c = 0; c < chunks; c++) {
      const r = stepMotion(m, { dirX, dirZ, speed, jump: c === 0 ? jump : 0, maxDist: maxDist === undefined ? undefined : Math.max(0, maxDist - res.moved) }, dt / chunks, ground, blocked);
      res.moved += r.moved;
      res.blocked ||= r.blocked;
      if (r.landed !== null) res.landed = r.landed;
    }
    if (toTarget && res.blocked && res.moved < 1e-3) {
      // fully blocked on the way to a target: stop where we are
      arrivedFor.current = target;
      onArrive([m.x, m.z]);
    }
    if (res.landed !== null && visible) sfx('land', { gain: Math.min(1, 0.4 + res.landed / 10) });
    if (turnTo !== null) {
      let diff = turnTo - g.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      g.rotation.y += diff * Math.min(1, dt * turnRate);
    }
    if (activity && !moving) {
      const want = Math.atan2(activity.face[0] - pos.x, activity.face[1] - pos.z);
      let diff = want - g.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      g.rotation.y += diff * Math.min(1, dt * 6);
    }
    pos.set(m.x, m.y, m.z);
    g.position.copy(pos);
    const airborne = !m.grounded;
    const airY = airborne ? Math.max(0, m.y - ground(m.x, m.z, m.y)) : 0;
    run.current = THREE.MathUtils.lerp(run.current, moving ? 1 : 0, Math.min(1, dt * (moving ? 10 : 7)));
    walkPhase.current += dt * 11 * run.current;
    // a footstep every half stride (the legs swing on sin(phase))
    const step = Math.floor(walkPhase.current / Math.PI);
    if (step !== lastStep.current) {
      lastStep.current = step;
      if (moving && visible && !airborne && !rolling) playFootstep();
    }
    const bn = bones.current;
    const k = rolling ? Math.min(rl.t, ROLL.time) / ROLL.time : 0;
    if (body.current) {
      body.current.rotation.x = rolling ? rollSpin(k) : 0;
      body.current.position.y = ROLL_PIVOT;
    }
    if (bn) {
      poseLocomotion(bn, walkPhase.current, airborne || rolling ? 0 : run.current, performance.now() / 1000);
      if (rolling) poseRoll(bn, Math.min(1, Math.sin(Math.PI * k) * 2.2));
      else if (airborne) poseJump(bn, Math.min(1, Math.max(airY, m.vy > 0 ? 0.35 : airY) / 0.35));
      else if (activity?.pose === 'fish') {
        // both hands on the rod, out in front
        bn.upperArmR.rotation.set(-0.75, 0.25, -0.05);
        bn.forearmR.rotation.x = -0.7;
        bn.upperArmL.rotation.set(-0.6, -0.35, 0.05);
        bn.forearmL.rotation.x = -0.9;
      } else if (activity?.pose === 'chop' || activity?.pose === 'mine') {
        // both hands on the handle: wind up over the shoulder, then a fast strike down
        const period = activity.period ?? 2;
        const ph = (performance.now() / 1000 / period) % 1;
        const k = ph < 0.7 ? ph / 0.7 : 1 - (ph - 0.7) / 0.3; // slow lift, quick hit
        const up = activity.pose === 'mine' ? -2.6 : -2.2;
        const lift = -0.5 + (up + 0.5) * k * k;
        bn.upperArmR.rotation.set(lift, 0.3, -0.1);
        bn.forearmR.rotation.x = -0.5 - 0.4 * k;
        bn.upperArmL.rotation.set(lift + 0.15, -0.3, 0.1);
        bn.forearmL.rotation.x = -0.6 - 0.4 * k;
      }
    }
    // feet on uneven ground: plant each foot on the ground under it, lower the hips for the downhill one
    if (bn) {
      const plant = !airborne && !rolling ? 1 : 0;
      const yaw = g.rotation.y;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const sx = Math.cos(yaw), sz = -Math.sin(yaw);
      const scale = outfit.height ?? 1;
      const here = sampleGround(ground, m.x, m.z, m.y);
      const slope = here.grade * (here.uphill[0] * fx + here.uphill[1] * fz) * plant;
      const legs = (['L', 'R'] as const).map((side) => ({ thighX: bn[`thigh${side}`].rotation.x, shinX: bn[`shin${side}`].rotation.x, footX: bn[`foot${side}`].rotation.x }));
      const offsets = legs.map((l, i) => {
        if (!plant) return 0;
        const f = ankleFrom(l.thighX, l.shinX, LEG.thigh * scale, LEG.shin * scale).fwd;
        const side = (i === 0 ? 0.1 : -0.1) * scale;
        const px = m.x + fx * f + sx * side, pz = m.z + fz * f + sz * side;
        // a foot over a drop or a wall stays with the body: only small differences are the ground's shape
        const off = ground(px, pz, m.y + 0.3) - m.y;
        return Math.abs(off) < 0.35 ? off : 0;
      });
      const plan = footPlacement(legs, offsets, slope, scale);
      footDrop.current = THREE.MathUtils.lerp(footDrop.current, plan.pelvisDrop, Math.min(1, dt * 12));
      bn.hips.position.y -= footDrop.current / scale;
      (['L', 'R'] as const).forEach((side, i) => {
        const l = plan.legs[i]!;
        bn[`thigh${side}`].rotation.x = l.thighX;
        bn[`shin${side}`].rotation.x = l.shinX;
        bn[`foot${side}`].rotation.x = l.footX;
      });
      // lean into a climb, sit back a little going down
      bn.spine.rotation.x += THREE.MathUtils.clamp(slope, -0.5, 0.5) * 0.35 * run.current;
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
  }, [heldL, heldR, outfit]);

  return (
    <group ref={root} visible={visible}>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.03, 0]}>
        <circleGeometry args={[0.6, 20]} />
        <meshBasicMaterial color="#000" transparent opacity={0.28} depthWrite={false} />
      </mesh>
      <group ref={body} position-y={ROLL_PIVOT}>
        <group position-y={-ROLL_PIVOT}>
          <Humanoid outfit={outfit} bonesRef={bones} />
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
