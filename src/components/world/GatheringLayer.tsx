import { useMemo } from 'react';
import * as THREE from 'three';
import { fallenTrees, ROCKS, type Quarry } from '../../game/gathering/gathering';
import type { Tree } from '../../game/world/vegetation';

/** Faceted rock shape (baked normals, see the flatShading note in Trees.tsx). */
function rockGeometry(seed: number) {
  const g = new THREE.DodecahedronGeometry(1, 1);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 0.82 + 0.3 * Math.abs(Math.sin(x * 4.1 + seed * 1.7) * Math.cos(z * 3.3 + y * 2.1 + seed));
    p.setXYZ(i, x * n * 1.15, Math.max(-0.25, y) * n * 0.75, z * n);
  }
  const f = g.toNonIndexed();
  f.computeVertexNormals();
  return f;
}

/**
 * The rock fields (Louhinta) and the stumps of felled trees (Puunhakkuu).
 * A mined-out rock shows as low rubble until it is back.
 */
export function GatheringLayer({ quarries, minedIds, trees, groundAt }: { quarries: Quarry[]; minedIds: string[]; trees: Tree[]; groundAt: (x: number, z: number) => number }) {
  const geos = useMemo(() => [0, 1, 2, 3].map(rockGeometry), []);
  const mined = new Set(minedIds);
  const stumps = fallenTrees.ids().map((id) => trees[Number(id.slice(1))]).filter((t): t is Tree => !!t);
  return (
    <group>
      {quarries.map((q) => (
        <group key={q.id}>
          {/* gravel patch under the field */}
          <mesh rotation-x={-Math.PI / 2} position={[q.at[0], groundAt(q.at[0], q.at[1]) + 0.04, q.at[1]]} receiveShadow>
            <circleGeometry args={[6.5, 24]} />
            <meshStandardMaterial color="#8d8576" roughness={1} />
          </mesh>
          {q.rocks.map((r, i) => {
            const def = ROCKS[r.type];
            const down = mined.has(r.id);
            const y = groundAt(r.at[0], r.at[1]);
            const s = r.size * (down ? 0.45 : 1);
            return (
              <group key={r.id} position={[r.at[0], y, r.at[1]]} rotation-y={r.rot}>
                <mesh geometry={geos[i % geos.length]} scale={[s * 0.95, s * (down ? 0.5 : 0.95), s * 0.85]} position-y={s * 0.35} castShadow receiveShadow>
                  <meshStandardMaterial color={down ? '#77736d' : def.color} roughness={0.95} />
                </mesh>
                {!down &&
                  // ore veins: small bright chips on the surface
                  [0, 1, 2, 3, 4].map((k) => {
                    const a = k * 1.3 + r.rot;
                    return (
                      <mesh key={k} position={[Math.cos(a) * s * 0.78, s * (0.35 + 0.25 * Math.sin(k * 2.1)), Math.sin(a) * s * 0.7]} rotation={[k, a, 0]}>
                        <octahedronGeometry args={[0.11 * s, 0]} />
                        <meshStandardMaterial color={def.fleck} roughness={0.35} metalness={r.type === 'kivi' || r.type === 'graniitti' ? 0 : 0.7} emissive={r.type === 'kulta' ? '#5a3c00' : '#000'} />
                      </mesh>
                    );
                  })}
              </group>
            );
          })}
        </group>
      ))}
      {stumps.map((t) => (
        <group key={`${t.x},${t.z}`} position={[t.x, t.y ?? groundAt(t.x, t.z), t.z]}>
          <mesh position-y={0.2 * t.scale} castShadow>
            <cylinderGeometry args={[0.24 * t.scale, 0.3 * t.scale, 0.4 * t.scale, 8]} />
            <meshStandardMaterial color={t.kind === 'birch' ? '#e8e3d8' : '#6b4a32'} roughness={0.9} />
          </mesh>
          <mesh position-y={0.405 * t.scale} rotation-x={-Math.PI / 2}>
            <circleGeometry args={[0.23 * t.scale, 8]} />
            <meshStandardMaterial color="#d9b98a" roughness={0.9} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
