import { useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { carGeometry, carMaterials, paintMaterial, type CarBody } from './carBodies';

/** What the wheels and suspension follow: forward speed (m/s, negative in reverse) and steering −1…1. */
export interface CarMotion {
  speed: number;
  steer: number;
  /** Sideways slide (rad), from the driving physics: the body leans harder into a drift. */
  slip?: number;
}

/**
 * One car: glossy paint with sky reflections, glass, chrome rims, trim and
 * lights. With `motionRef` the wheels roll with the speed, the front ones turn
 * with the steering, and the body leans a little in corners and under braking.
 */
export function CarMesh({ color, body = 'sedan', lightsRef, motionRef }: {
  color: string;
  body?: CarBody;
  lightsRef?: MutableRefObject<THREE.MeshStandardMaterial | null>;
  motionRef?: MutableRefObject<CarMotion>;
}) {
  const g = carGeometry(body);
  const m = carMaterials();
  const paint = useMemo(() => paintMaterial(color), [color]);
  const shell = useRef<THREE.Group>(null);
  const spin = useRef<(THREE.Group | null)[]>([]);
  const steerG = useRef<(THREE.Group | null)[]>([]);
  const roll = useRef(0), pitch = useRef(0), lastSpeed = useRef(0), angle = useRef(0), bob = useRef(0);

  useFrame((_, dtRaw) => {
    const mo = motionRef?.current;
    if (!mo) return;
    const dt = Math.min(0.1, dtRaw);
    angle.current += (mo.speed * dt) / g.wheelR;
    for (const w of spin.current) if (w) w.rotation.x = angle.current;
    for (const s of steerG.current) if (s) s.rotation.y = -mo.steer * 0.5;
    // lean out of corners, nose dips when braking and lifts when accelerating
    const acc = dt > 0 ? (mo.speed - lastSpeed.current) / dt : 0;
    lastSpeed.current = mo.speed;
    const wantRoll = THREE.MathUtils.clamp(-mo.steer * Math.abs(mo.speed) * 0.006 + (mo.slip ?? 0) * Math.min(1, Math.abs(mo.speed) / 10) * 0.07, -0.075, 0.075);
    const wantPitch = THREE.MathUtils.clamp(-acc * 0.006, -0.035, 0.035);
    roll.current += (wantRoll - roll.current) * Math.min(1, dt * 5);
    pitch.current += (wantPitch - pitch.current) * Math.min(1, dt * 5);
    bob.current += dt * (4 + Math.abs(mo.speed) * 0.9);
    if (shell.current) {
      shell.current.rotation.set(pitch.current, 0, roll.current);
      shell.current.position.y = 0.02 + Math.sin(bob.current) * Math.min(0.012, Math.abs(mo.speed) * 0.0012);
    }
  });

  return (
    <group>
      <group ref={shell} position-y={0.02}>
        <mesh geometry={g.paint} material={paint} castShadow receiveShadow />
        <mesh geometry={g.glass} material={m.glass} />
        <mesh geometry={g.trim} material={m.trim} castShadow />
        <mesh geometry={g.chrome} material={m.chrome} />
        <mesh geometry={g.headlights}>
          <meshStandardMaterial ref={lightsRef} color="#fffbe8" emissive="#fff2c0" emissiveIntensity={0.4} />
        </mesh>
        <mesh geometry={g.taillights} material={m.tail} />
      </group>
      {g.wheelAt.map(([x, y, z], i) => (
        <group key={i} position={[x, y, z]} ref={(el) => void (i < 2 && (steerG.current[i] = el))}>
          <group ref={(el) => void (spin.current[i] = el)}>
            <mesh geometry={g.tyre} material={m.tyre} castShadow />
            <mesh geometry={g.rim} material={m.chrome} position-x={x > 0 ? 0.005 : -0.005} />
          </group>
        </group>
      ))}
    </group>
  );
}
