import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { partBatches, type ObjMaterial, type WorldPart } from '../../game/parkour/objects';
import { hash2 } from '../../game/world/random';
import { parkourMaterial } from './parkourMaterials';

/** Looks per material: base colour, a few tints chosen per piece, roughness, metalness. */
const LOOK: Record<ObjMaterial, { tints: string[]; rough: number; metal: number }> = {
  concrete: { tints: ['#a9aaa5', '#9d9f9a', '#b3b2ab'], rough: 0.93, metal: 0 },
  brick: { tints: ['#9b5a45', '#8f4f3d', '#a66450'], rough: 0.88, metal: 0 },
  granite: { tints: ['#8d8c88', '#7f7e7b', '#97938c'], rough: 0.7, metal: 0 },
  steel: { tints: ['#9aa2a8', '#8b939a'], rough: 0.35, metal: 0.85 },
  paint: { tints: ['#2f4a3a', '#3a3f45', '#2d3b52'], rough: 0.55, metal: 0.4 },
  wood: { tints: ['#a77b4f', '#94693f', '#b88b5d'], rough: 0.82, metal: 0 },
  container: { tints: ['#9c3b2c', '#2b5c8a', '#3d6b3f', '#b07a2c', '#6d6f72'], rough: 0.6, metal: 0.45 },
};

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);

function Batch({ parts, shape, mat }: { parts: WorldPart[]; shape: 'box' | 'cyl'; mat: ObjMaterial }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const look = LOOK[mat];
  const material = useMemo(() => parkourMaterial(mat, shape, look), [mat, shape, look]);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    parts.forEach((part, i) => {
      const h = part.top - part.bottom;
      p.set(part.x, part.bottom + h / 2, part.z);
      q.setFromAxisAngle(up, part.yaw);
      s.set(part.w, h, part.d);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      // one tint per object (a container is one colour all over), a little shade per piece
      const k = hash2(part.object * 1.37, 0.5);
      c.set(look.tints[Math.floor(k * look.tints.length)]!).multiplyScalar(0.92 + hash2(part.x, part.z) * 0.12);
      mesh.setColorAt(i, c);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [parts, look]);
  return <instancedMesh ref={ref} args={[shape === 'box' ? BOX : CYL, material, parts.length]} castShadow receiveShadow frustumCulled={false} />;
}

/** Every parkour object in town, one instanced mesh per shape and material. */
export function ParkourObjects({ parts }: { parts: WorldPart[] }) {
  const batches = useMemo(() => [...partBatches(parts).entries()], [parts]);
  return (
    <group>
      {batches.map(([key, list]) => {
        const [shape, mat] = key.split(':') as ['box' | 'cyl', ObjMaterial];
        return <Batch key={`${key}:${list.length}`} parts={list} shape={shape} mat={mat} />;
      })}
    </group>
  );
}
