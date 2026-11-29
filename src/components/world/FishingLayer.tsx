import { useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { FishingSession } from './GameWorld/systems/useFishing';
import type { FishingSpot } from '../../game/fishing/fish';
import type { WorldXZ } from '../../game/world/projection';

/** Where the water surface is above the river bed at a point (the river ribbon sits a little below the banks). */
const FLOAT_LIFT = 0.12;

/**
 * Fishing in 3D: the rod in your hands, the line and the red-white float that
 * bobs on the water and dips when something bites. A green haze marks the
 * old factory pipe.
 */
export function FishingLayer({ session, spots, playerRef, waterY }: {
  session: FishingSession | null;
  spots: FishingSpot[];
  playerRef: MutableRefObject<THREE.Vector3>;
  waterY: (p: WorldXZ) => number;
}) {
  const rod = useRef<THREE.Mesh>(null);
  const float = useRef<THREE.Group>(null);
  const line = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    return new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#e8eef2', transparent: true, opacity: 0.8 }));
  }, []);
  const tip = useMemo(() => new THREE.Vector3(), []);
  const grip = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const toxic = spots.find((s) => s.toxic);

  useFrame(() => {
    const s = session;
    const on = !!s;
    if (rod.current) rod.current.visible = on;
    if (float.current) float.current.visible = on;
    line.visible = on;
    if (!s) return;
    const p = playerRef.current;
    const dx = s.spot.water[0] - p.x, dz = s.spot.water[1] - p.z;
    const len = Math.hypot(dx, dz) || 1;
    const fx = dx / len, fz = dz / len;
    grip.set(p.x + fx * 0.45, p.y + 1.15, p.z + fz * 0.45);
    tip.set(p.x + fx * 2.3, p.y + 2.5, p.z + fz * 2.3);
    if (rod.current) {
      rod.current.position.copy(grip).add(tip).multiplyScalar(0.5);
      rod.current.quaternion.setFromUnitVectors(up, tip.clone().sub(grip).normalize());
    }
    const t = performance.now() / 1000;
    const wy = waterY(s.spot.water) + FLOAT_LIFT;
    const dip = s.phase === 'bite' ? -0.14 + Math.sin(t * 30) * 0.04 : Math.sin(t * 2.2) * 0.025;
    if (float.current) float.current.position.set(s.spot.water[0], wy + dip, s.spot.water[1]);
    const pos = line.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(0, tip.x, tip.y, tip.z);
    pos.setXYZ(1, s.spot.water[0], wy + dip + 0.08, s.spot.water[1]);
    pos.needsUpdate = true;
    line.geometry.computeBoundingSphere();
  });

  return (
    <group>
      <mesh ref={rod} visible={false} castShadow>
        <cylinderGeometry args={[0.012, 0.022, 2.45, 6]} />
        <meshStandardMaterial color="#3a2a1c" roughness={0.5} />
      </mesh>
      <primitive object={line} />
      <group ref={float} visible={false}>
        <mesh position={[0, 0.05, 0]}>
          <sphereGeometry args={[0.07, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial color="#e8312b" emissive="#5a0a08" />
        </mesh>
        <mesh position={[0, 0.05, 0]} rotation={[Math.PI, 0, 0]}>
          <sphereGeometry args={[0.07, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial color="#f4f4f4" />
        </mesh>
        <mesh position={[0, 0.16, 0]}>
          <cylinderGeometry args={[0.008, 0.008, 0.14, 5]} />
          <meshStandardMaterial color="#e8312b" />
        </mesh>
      </group>
      {toxic && <ToxicPipe spot={toxic} waterY={waterY} />}
    </group>
  );
}

/** A rusty pipe sticking out of the bank, dribbling glowing green into the river. */
function ToxicPipe({ spot, waterY }: { spot: FishingSpot; waterY: (p: WorldXZ) => number }) {
  const goo = useRef<THREE.MeshStandardMaterial>(null);
  const dx = spot.water[0] - spot.at[0], dz = spot.water[1] - spot.at[1];
  const len = Math.hypot(dx, dz) || 1;
  const fx = dx / len, fz = dz / len;
  // a little to the side of the spot, on the bank edge
  const px = spot.at[0] + fx * 2.2 - fz * 4, pz = spot.at[1] + fz * 2.2 + fx * 4;
  const wy = waterY([px + fx * 2, pz + fz * 2]);
  const yaw = Math.atan2(fx, fz);
  useFrame(() => {
    if (goo.current) goo.current.emissiveIntensity = 1.6 + Math.sin(performance.now() / 300) * 0.5;
  });
  return (
    <group position={[px, wy, pz]} rotation={[0, yaw, 0]}>
      <mesh position={[0, 0.9, 0]} rotation={[Math.PI / 2 - 0.25, 0, 0]} castShadow>
        <cylinderGeometry args={[0.32, 0.32, 2.4, 12, 1, true]} />
        <meshStandardMaterial color="#6a4a32" roughness={0.9} metalness={0.3} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.06, 2.3]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[2.6, 20]} />
        <meshStandardMaterial ref={goo} color="#7dff4a" emissive="#4cff20" emissiveIntensity={1.6} transparent opacity={0.55} toneMapped={false} depthWrite={false} />
      </mesh>
      <mesh position={[0, 0.5, 1.35]}>
        <cylinderGeometry args={[0.1, 0.18, 0.9, 8]} />
        <meshStandardMaterial color="#7dff4a" emissive="#4cff20" emissiveIntensity={1.2} transparent opacity={0.7} toneMapped={false} />
      </mesh>
      <pointLight position={[0, 1, 2]} color="#6aff3a" intensity={4} distance={14} />
    </group>
  );
}
