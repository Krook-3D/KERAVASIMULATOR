import { useEffect, type MutableRefObject } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import type { WorldXZ } from '../../../game/world/projection';
import type { Appearance } from '../../../game/player/appearance';
import type { SolidSource } from '../../../game/parkour/solids';
import { PlayerCharacter, type ScriptedPose } from '../PlayerCharacter';
import { KarmaAura } from '../KarmaAura';
import { ClickMarker } from '../ClickMarker';
import { CameraRig } from '../CameraRig';
import type { ControlState } from '../controls';
import type { MoveEvents, Mover } from '../../../game/movement/movementController';
import type { PlayerPhysics } from '../../../game/physics/rapier/playerPhysics';
import type { PropCollider } from '../../../game/world/propCollider';

/** Places the camera once the station is known: a view from the platform towards the train. */
export function PlaceCamera({ offset, follow }: { offset: THREE.Vector3; follow: MutableRefObject<THREE.Vector3> }) {
  const { camera } = useThree();
  useEffect(() => {
    camera.position.copy(follow.current).add(offset);
    camera.lookAt(follow.current);
  }, [camera, offset, follow]);
  return null;
}

/** The player's character with what they hold, their karma aura, the click marker and the follow camera. */
export function Player(props: {
  color: string;
  appearance: Appearance | undefined;
  shape: { fat: number; muscle: number };
  positionRef: MutableRefObject<THREE.Vector3>;
  scriptRef: MutableRefObject<ScriptedPose>;
  route: WorldXZ[];
  collider: { isBlocked(p: WorldXZ, radius?: number): boolean } | null;
  groundHeight: (p: WorldXZ) => number;
  groundBelow?: (x: number, z: number, y: number) => number;
  extraBlocked: (p: WorldXZ, from?: WorldXZ, layered?: boolean) => boolean;
  /** Solids with heights (outdoors): ground to stand on and walls to run into. */
  solids?: readonly SolidSource[];
  visible: boolean;
  auraVisible: boolean;
  karma: number;
  markerY: number;
  held: { handL?: string; handR?: string };
  onArrive: (p: WorldXZ) => void;
  controlRef: MutableRefObject<ControlState>;
  canSteer: boolean;
  onSteerStart: () => void;
  onSteerEnd: (p: WorldXZ) => void;
  onLockChange: (locked: boolean) => void;
  activity?: { face: WorldXZ; pose: 'fish' | 'chop' | 'mine'; period?: number } | null;
  onMoveEvents?: (ev: MoveEvents, m: Mover, dt: number) => void;
  resetPoint?: () => { x: number; y: number; z: number; yaw: number } | null;
  /** Rapier outdoors (null indoors and while the engine loads). */
  physics?: PlayerPhysics | null;
  houses?: () => PropCollider | null;
}) {
  const { route, positionRef } = props;
  const target = route[0] ?? null;
  return (
    <>
      <PlayerCharacter
        color={props.color}
        appearance={props.appearance}
        shape={props.shape}
        positionRef={positionRef}
        target={target}
        collider={props.collider}
        groundHeight={props.groundHeight}
        groundBelow={props.groundBelow}
        extraBlocked={props.extraBlocked}
        solids={props.solids}
        visible={props.visible}
        scriptRef={props.scriptRef}
        onArrive={props.onArrive}
        held={{ handL: props.held.handL, handR: props.held.handR }}
        controlRef={props.controlRef}
        canSteer={props.canSteer}
        onSteerStart={props.onSteerStart}
        onSteerEnd={props.onSteerEnd}
        activity={props.activity}
        onMoveEvents={props.onMoveEvents}
        resetPoint={props.resetPoint}
        physics={props.physics}
        houses={props.houses}
      />
      <KarmaAura karma={props.karma} followRef={positionRef} visible={props.auraVisible} />
      {target && <ClickMarker point={route[route.length - 1] ?? target} y={props.markerY} />}
      <CameraRig followRef={positionRef} controlRef={props.controlRef} onLockChange={props.onLockChange} />
    </>
  );
}
