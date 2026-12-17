import { useMemo } from 'react';
import * as THREE from 'three';
import type { PlacedBlock, YardKind } from '../../game/parkour/yard';
import { YARD_AT, YARD_HALF } from '../../game/parkour/yard';
import { TextPanel } from './interiors/kit';

const LOOK: Record<YardKind, { color: string; top: string; rough: number; metal: number }> = {
  concrete: { color: '#a7a9a6', top: '#c2c3bf', rough: 0.92, metal: 0 },
  brick: { color: '#9b5a45', top: '#b7b3aa', rough: 0.88, metal: 0 },
  wood: { color: '#a77b4f', top: '#c39a6c', rough: 0.8, metal: 0 },
  metal: { color: '#4e5862', top: '#6c7781', rough: 0.4, metal: 0.75 },
};

/** Faint brick courses and concrete pours, painted into the vertex colours of each block. */
function blockGeometry(b: PlacedBlock): THREE.BufferGeometry {
  const h = b.top - b.bottom;
  const geo = new THREE.BoxGeometry(b.w, h, b.d, Math.max(1, Math.round(b.w * 2)), Math.max(1, Math.round(h * 4)), Math.max(1, Math.round(b.d * 2)));
  const look = LOOK[b.kind];
  const base = new THREE.Color(look.color), cap = new THREE.Color(look.top);
  const pos = geo.attributes.position!;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) + h / 2;
    const x = pos.getX(i), z = pos.getZ(i);
    // a worn cap on top, darker near the ground, a little variation along the block
    const capK = y > h - 0.06 ? 1 : 0;
    const dirt = Math.max(0, 1 - y / 0.5) * 0.18;
    const vary = (Math.sin(x * 3.1 + z * 2.3 + b.cx) * 0.5 + 0.5) * 0.06;
    c.copy(base).lerp(cap, capK).multiplyScalar(1 - dirt - vary);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.translate(0, h / 2, 0);
  return geo;
}

function Block({ b }: { b: PlacedBlock }) {
  const geo = useMemo(() => blockGeometry(b), [b]);
  const look = LOOK[b.kind];
  return (
    <mesh geometry={geo} position={[b.cx, b.bottom, b.cz]} castShadow receiveShadow>
      <meshStandardMaterial vertexColors roughness={look.rough} metalness={look.metal} />
    </mesh>
  );
}

/** The parkour training yard (game/parkour/yard.ts) and its sign. */
export function ParkourYard({ blocks, groundAt }: { blocks: PlacedBlock[]; groundAt: (x: number, z: number) => number }) {
  const signAt: [number, number] = [YARD_AT[0] - YARD_HALF[0] + 1, YARD_AT[1] - YARD_HALF[1] + 1];
  const gy = groundAt(signAt[0], signAt[1]);
  const lines = blocks.filter((b) => b.use).map((b) => `· ${b.use}`).join('\n');
  return (
    <group>
      {blocks.map((b) => (
        <Block key={b.id} b={b} />
      ))}
      <group position={[signAt[0], gy, signAt[1]]} rotation-y={Math.PI * 0.75}>
        <mesh position={[0, 1.1, 0]} castShadow>
          <boxGeometry args={[0.08, 2.2, 0.08]} />
          <meshStandardMaterial color="#3a3f45" metalness={0.6} roughness={0.5} />
        </mesh>
        <TextPanel p={[0, 2.35, 0.06]} w={2.4} h={0.5} text="PARKOUR-PIHA" bg="#e2572b" />
        <TextPanel p={[0, 1.45, 0.06]} w={2.4} h={1.3} text={lines} bg="#1f2a33" font="600 22px Rubik, Arial, sans-serif" />
      </group>
    </group>
  );
}
