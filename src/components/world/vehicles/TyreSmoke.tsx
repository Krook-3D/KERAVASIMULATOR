import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export interface SmokeRef {
  /** Start one puff at this world point, from wheel `wheel` (each wheel puffs at most every 40 ms). */
  puff(x: number, y: number, z: number, wheel?: number): void;
}

const N = 64;
const LIFE = 1.1;

/** Pale tyre smoke: a small pool of soft puffs that grow, rise and fade. */
export const TyreSmoke = forwardRef<SmokeRef>(function TyreSmoke(_, ref) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const parts = useMemo(() => Array.from({ length: N }, () => ({ x: 0, y: -1e4, z: 0, age: LIFE, vx: 0, vz: 0 })), []);
  const next = useRef(0);
  const last = useRef<number[]>([]);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const v = useMemo(() => new THREE.Vector3(), []);
  const sc = useMemo(() => new THREE.Vector3(), []);
  const col = useMemo(() => new THREE.Color(), []);

  useImperativeHandle(ref, () => ({
    puff(x, y, z, wheel = 0) {
      const now = performance.now();
      // a few puffs a second per wheel, so the pool never runs dry
      if (now - (last.current[wheel] ?? 0) < 40) return;
      last.current[wheel] = now;
      const p = parts[next.current]!;
      next.current = (next.current + 1) % N;
      Object.assign(p, { x, y, z, age: 0, vx: (Math.random() - 0.5) * 0.8, vz: (Math.random() - 0.5) * 0.8 });
    },
  }), [parts]);

  useFrame((_, dtRaw) => {
    const dt = Math.min(0.1, dtRaw);
    const im = mesh.current;
    if (!im) return;
    parts.forEach((p, i) => {
      p.age += dt;
      const k = Math.min(1, p.age / LIFE);
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.y += dt * 0.5;
      const s = k >= 1 ? 0 : 0.35 + k * 1.4;
      m.compose(v.set(p.x, p.y, p.z), q, sc.setScalar(s));
      im.setMatrixAt(i, m);
      // fade by darkening towards the background tone the material blends with
      im.setColorAt(i, col.setScalar(0.92 - k * 0.25));
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, N]} frustumCulled={false}>
      <icosahedronGeometry args={[0.5, 1]} />
      <meshStandardMaterial color="#ffffff" transparent opacity={0.38} roughness={1} depthWrite={false} />
    </instancedMesh>
  );
});
