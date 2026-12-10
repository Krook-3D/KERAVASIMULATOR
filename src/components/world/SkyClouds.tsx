import { useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NIGHT } from './nightState';

const COUNT = 18;
const RING = 900;
const WIND: [number, number] = [2.2, 0.9];

/** A fluffy low-poly cumulus: a few squashed blobs, flat-bottomed, shaded darker underneath. */
function cloudGeometry(seed: number): THREE.BufferGeometry {
  const r = (k: number) => {
    const x = Math.sin(seed * 91.7 + k * 17.3) * 43758.5453;
    return x - Math.floor(x);
  };
  const parts: THREE.BufferGeometry[] = [];
  const n = 5 + Math.floor(r(0) * 4);
  for (let i = 0; i < n; i++) {
    const rad = 18 + r(i + 1) * 22;
    const g = new THREE.IcosahedronGeometry(rad, 1);
    g.scale(1.3, 0.55 + r(i + 7) * 0.2, 1);
    g.translate((i - n / 2) * 26 + (r(i + 3) - 0.5) * 20, r(i + 5) * 10, (r(i + 9) - 0.5) * 40);
    parts.push(g.index ? g.toNonIndexed() : g);
  }
  const m = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  // flatten the bottom and bake a soft top-light into vertex colours
  const pos = m.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = Math.max(-6, pos.getY(i));
    pos.setY(i, y);
    const k = 0.72 + Math.min(1, (y + 6) / 30) * 0.28;
    col.set([k, k, k * 1.02], i * 3);
  }
  m.setAttribute('color', new THREE.BufferAttribute(col, 3));
  m.computeVertexNormals();
  return m;
}

/**
 * Drifting clouds high over town. They wrap around the player so the sky never
 * empties, turn grey-blue at night and fade out with the stars.
 */
export function SkyClouds({ followRef }: { followRef: MutableRefObject<THREE.Vector3> }) {
  const geos = useMemo(() => Array.from({ length: 4 }, (_, i) => cloudGeometry(i + 1)), []);
  const clouds = useMemo(
    () => Array.from({ length: COUNT }, (_, i) => ({ geo: i % 4, x: (Math.sin(i * 12.9) * 0.5) * RING * 2, z: (Math.cos(i * 7.7) * 0.5) * RING * 2, y: 210 + (i % 5) * 22, s: 0.8 + ((i * 37) % 10) / 14, rot: i * 1.3 })),
    [],
  );
  const group = useRef<THREE.Group>(null);
  const mat = useMemo(() => new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.92, fog: false, depthWrite: false }), []);
  useFrame((_, dtRaw) => {
    const g = group.current;
    if (!g) return;
    const dt = Math.min(0.1, dtRaw);
    const p = followRef.current;
    g.children.forEach((child, i) => {
      const c = clouds[i]!;
      c.x += WIND[0] * dt;
      c.z += WIND[1] * dt;
      // keep each cloud within the ring around the player
      const wrap = (v: number, centre: number) => centre + ((((v - centre + RING) % (RING * 2)) + RING * 2) % (RING * 2)) - RING;
      c.x = wrap(c.x, p.x);
      c.z = wrap(c.z, p.z);
      child.position.set(c.x, c.y, c.z);
    });
    const night = NIGHT.value;
    mat.color.setRGB(1 - night * 0.62, 1 - night * 0.58, 1 - night * 0.45);
    mat.opacity = 0.92 - night * 0.55;
  });
  return (
    <group ref={group}>
      {clouds.map((c, i) => (
        <mesh key={i} geometry={geos[c.geo]} material={mat} scale={c.s} rotation-y={c.rot} />
      ))}
    </group>
  );
}
