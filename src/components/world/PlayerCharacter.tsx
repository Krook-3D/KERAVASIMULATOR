import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { playFootstep } from '../../audio/footsteps';
import * as THREE from 'three';
import type { WorldXZ } from '../../game/world/projection';
import { ARRIVE_EPSILON, JUMP, ROLL, rollSpin, stepJump, WALK_SPEED } from '../../game/world/movement';
import { sfx } from '../../audio';

import { Humanoid, type HumanBones, type Outfit } from './humanoid/Humanoid';
import { poseFlail, poseJump, poseLocomotion, poseRoll, resetPose } from './humanoid/animate';
import { defaultAppearance, type Appearance } from '../../game/player/appearance';
import { ITEMS } from '../../data/items';
import { buildItemModel, disposeItemModel } from './items/itemModels';
import { moveDir, type ControlState } from './controls';

/** Longest single move between collision checks, in metres (thinnest wall + padding is 0.84 m). */
const MAX_SUBSTEP = 0.2;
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
  /** Extra no-go areas on top of building walls (e.g. the track bed). */
  extraBlocked?: (p: WorldXZ, from: WorldXZ) => boolean;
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
export function PlayerCharacter({ color, appearance, shape, positionRef, target, collider, onArrive, groundHeight, extraBlocked, visible, scriptRef, held, controlRef, canSteer, onSteerStart, onSteerEnd, activity }: PlayerCharacterProps) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const bones = useRef<HumanBones | null>(null);
  const run = useRef(0);
  const walkPhase = useRef(0);
  const lastStep = useRef(0);
  const arrivedFor = useRef<WorldXZ | null>(null);
  const steering = useRef(false);
  /** Jump height above the ground and vertical speed. */
  const air = useRef({ y: 0, vy: 0, on: false });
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
        if (air.current.on || r.t >= 0) return;
        air.current = { y: 0.001, vy: JUMP.speed, on: true };
        sfx('jump');
      } else if (e.key === 'Shift') {
        if (air.current.on || r.t >= 0 || r.cool > 0) return;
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

    const blocked = (x: number, z: number) => !!collider?.isBlocked([x, z]) || !!extraBlocked?.([x, z], [pos.x, pos.z]);
    const rl = roll.current;
    if (rl.cool > 0) rl.cool -= dt;
    const rolling = rl.t >= 0;
    const [kx, kz] = canSteer && controlRef && !rolling ? moveDir(controlRef.current) : [0, 0];
    if (rolling) {
      // the roll carries you forward whatever the keys say
      rl.t += dt;
      const step = ROLL.speed * Math.min(dt, Math.max(0, ROLL.time - (rl.t - dt)));
      const subs = Math.max(1, Math.ceil(step / MAX_SUBSTEP));
      const sx = (rl.dx * step) / subs, sz = (rl.dz * step) / subs;
      for (let i = 0; i < subs; i++) {
        if (blocked(pos.x + sx, pos.z + sz)) break;
        pos.x += sx;
        pos.z += sz;
      }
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
      const step = WALK_SPEED * dt;
      const subs = Math.max(1, Math.ceil(step / MAX_SUBSTEP));
      const sx = (kx * step) / subs, sz = (kz * step) / subs;
      for (let i = 0; i < subs; i++) {
        if (!blocked(pos.x + sx, pos.z + sz)) {
          pos.x += sx;
          pos.z += sz;
        } else if (!blocked(pos.x + sx, pos.z)) pos.x += sx;
        else if (!blocked(pos.x, pos.z + sz)) pos.z += sz;
        else break;
      }
      const wantYaw = Math.atan2(kx, kz);
      let diff = wantYaw - g.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      g.rotation.y += diff * Math.min(1, dt * 14);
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
        const step = Math.min(dist, WALK_SPEED * dt);
        // Move in short sub-steps so a slow frame (long dt) can't carry the
        // player through a thin wall, such as the holding cell dividers.
        const subs = Math.max(1, Math.ceil(step / MAX_SUBSTEP));
        const sx = ((dx / dist) * step) / subs;
        const sz = ((dz / dist) * step) / subs;
        for (let i = 0; i < subs; i++) {
          if (!blocked(pos.x + sx, pos.z + sz)) {
            pos.x += sx;
            pos.z += sz;
          } else if (Math.abs(sx) > 1e-4 && !blocked(pos.x + sx, pos.z)) {
            pos.x += sx; // slide along a wall
          } else if (Math.abs(sz) > 1e-4 && !blocked(pos.x, pos.z + sz)) {
            pos.z += sz;
          } else {
            // Fully blocked: stop where we are.
            arrivedFor.current = target;
            onArrive([pos.x, pos.z]);
            return;
          }
        }
        // Face the walking direction, turning smoothly.
        const want = Math.atan2(dx, dz);
        let diff = want - g.rotation.y;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        g.rotation.y += diff * Math.min(1, dt * 12);
        moving = true;
      }
    }

    const a = air.current;
    if (a.on) {
      const j = stepJump(a.y, a.vy, Math.min(dt, 0.05));
      a.y = j.y;
      a.vy = j.vy;
      if (j.landed) {
        a.on = false;
        if (visible) sfx('land');
      }
    }
    if (activity && !moving) {
      const want = Math.atan2(activity.face[0] - pos.x, activity.face[1] - pos.z);
      let diff = want - g.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      g.rotation.y += diff * Math.min(1, dt * 6);
    }
    const ground = groundHeight([pos.x, pos.z]);
    pos.y = THREE.MathUtils.lerp(pos.y, ground, Math.min(1, dt * 14));
    const lift = a.on ? a.y : 0;
    g.position.set(pos.x, pos.y + lift, pos.z);
    run.current = THREE.MathUtils.lerp(run.current, moving ? 1 : 0, Math.min(1, dt * (moving ? 10 : 7)));
    walkPhase.current += dt * 11 * run.current;
    // a footstep every half stride (the legs swing on sin(phase))
    const step = Math.floor(walkPhase.current / Math.PI);
    if (step !== lastStep.current) {
      lastStep.current = step;
      if (moving && visible && !a.on && !rolling) playFootstep();
    }
    const bn = bones.current;
    const k = rolling ? Math.min(rl.t, ROLL.time) / ROLL.time : 0;
    if (body.current) {
      body.current.rotation.x = rolling ? rollSpin(k) : 0;
      body.current.position.y = ROLL_PIVOT;
    }
    if (bn) {
      poseLocomotion(bn, walkPhase.current, a.on || rolling ? 0 : run.current, performance.now() / 1000);
      if (rolling) poseRoll(bn, Math.min(1, Math.sin(Math.PI * k) * 2.2));
      else if (a.on) poseJump(bn, Math.min(1, a.y / 0.35));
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
