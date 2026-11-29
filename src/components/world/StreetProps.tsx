import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Cloud, PlacedProp } from '../../game/world/streetProps';
import { NIGHT } from './nightState';
import { carGeometry, carMaterials, paintMaterial, type CarBody } from './vehicles/carBodies';
import { bodyRoll } from '../../game/vehicle/traffic';

const CAR_COLORS = ['#c9ccd1', '#2c2f36', '#f2f2ef', '#8b1e22', '#1f4e8c', '#5f6b72', '#355e3b', '#d6b04a'];

function faceted(g: THREE.BufferGeometry) {
  const n = g.index ? g.toNonIndexed() : g;
  n.deleteAttribute('uv');
  n.computeVertexNormals();
  return n;
}

function useInstances(ref: React.RefObject<THREE.InstancedMesh | null>, items: PlacedProp[], color?: (p: PlacedProp) => string) {
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const c = new THREE.Color();
    items.forEach((p, i) => {
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.rotation);
      m.compose(new THREE.Vector3(p.x, p.y ?? 0, p.z), q, one);
      mesh.setMatrixAt(i, m);
      if (color) mesh.setColorAt(i, c.set(color(p)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [ref, items, color]);
}

/** Parked cars of one body style, instanced: one draw per material. */
function ParkedOfBody({ body, cars }: { body: CarBody; cars: PlacedProp[] }) {
  const g = carGeometry(body);
  const m = carMaterials();
  const paint = useMemo(() => paintMaterial(), []);
  const refs = { paint: useRef<THREE.InstancedMesh>(null), glass: useRef<THREE.InstancedMesh>(null), trim: useRef<THREE.InstancedMesh>(null), chrome: useRef<THREE.InstancedMesh>(null), tyres: useRef<THREE.InstancedMesh>(null), rims: useRef<THREE.InstancedMesh>(null), head: useRef<THREE.InstancedMesh>(null), tail: useRef<THREE.InstancedMesh>(null) };
  const colorOf = useMemo(() => (p: PlacedProp) => CAR_COLORS[Math.floor(p.variant * CAR_COLORS.length)]!, []);
  useInstances(refs.paint, cars, colorOf);
  for (const k of ['glass', 'trim', 'chrome', 'tyres', 'rims', 'head', 'tail'] as const) useInstances(refs[k], cars);
  const n = cars.length;
  return (
    <group>
      <instancedMesh ref={refs.paint} args={[g.paint, paint, n]} castShadow receiveShadow />
      <instancedMesh ref={refs.glass} args={[g.glass, m.glass, n]} />
      <instancedMesh ref={refs.trim} args={[g.trim, m.trim, n]} />
      <instancedMesh ref={refs.chrome} args={[g.chrome, m.chrome, n]} />
      <instancedMesh ref={refs.tyres} args={[g.wheels.tyres, m.tyre, n]} castShadow />
      <instancedMesh ref={refs.rims} args={[g.wheels.rims, m.chrome, n]} />
      <instancedMesh ref={refs.head} args={[g.headlights, undefined, n]}>
        <meshStandardMaterial color="#f5f0dc" roughness={0.3} />
      </instancedMesh>
      <instancedMesh ref={refs.tail} args={[g.taillights, m.tail, n]} />
    </group>
  );
}

/** Parked cars along the streets: a mix of sedans, small cars, wagons, vans and pick-ups. */
function Cars({ cars }: { cars: PlacedProp[] }) {
  const byBody = useMemo(() => {
    const out = new Map<CarBody, PlacedProp[]>();
    for (const c of cars) {
      // a second roll from the same variant, so the colour and the body don't line up
      const body = bodyRoll((c.variant * 7.31) % 1);
      if (!out.has(body)) out.set(body, []);
      out.get(body)!.push(c);
    }
    return [...out.entries()];
  }, [cars]);
  return (
    <group>
      {byBody.map(([body, list]) => (
        <ParkedOfBody key={body} body={body} cars={list} />
      ))}
    </group>
  );
}

function Lamps({ lamps }: { lamps: PlacedProp[] }) {
  const geos = useMemo(
    () => ({
      pole: faceted(
        mergeGeometries([
          new THREE.CylinderGeometry(0.07, 0.1, 6.5, 6).translate(0, 3.25, 0),
          new THREE.BoxGeometry(0.08, 0.08, 1.4).translate(0, 6.4, -0.65),
        ]),
      ),
      head: faceted(new THREE.BoxGeometry(0.32, 0.12, 0.6).translate(0, 6.3, -1.3)),
      // a soft pool of light on the ground under the head, seen at night
      pool: new THREE.CircleGeometry(3.4, 20).rotateX(-Math.PI / 2).translate(0, 0.12, -1.3),
    }),
    [],
  );
  const pole = useRef<THREE.InstancedMesh>(null);
  const head = useRef<THREE.InstancedMesh>(null);
  const pool = useRef<THREE.InstancedMesh>(null);
  const headMat = useRef<THREE.MeshStandardMaterial>(null);
  const poolMat = useRef<THREE.MeshBasicMaterial>(null);
  useInstances(pole, lamps);
  useInstances(head, lamps);
  useInstances(pool, lamps);
  const glowTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }, []);
  useFrame(() => {
    const n = NIGHT.value;
    if (headMat.current) headMat.current.emissiveIntensity = 0.25 + n * 5;
    if (poolMat.current) poolMat.current.opacity = n * 0.55;
    if (pool.current) pool.current.visible = n > 0.05;
  });
  if (lamps.length === 0) return null;
  return (
    <group>
      <instancedMesh ref={pole} args={[geos.pole, undefined, lamps.length]} castShadow>
        <meshStandardMaterial color="#5d646b" roughness={0.5} metalness={0.6} />
      </instancedMesh>
      <instancedMesh ref={head} args={[geos.head, undefined, lamps.length]}>
        <meshStandardMaterial ref={headMat} color="#e9e5d6" emissive="#fff2c4" emissiveIntensity={0.25} />
      </instancedMesh>
      <instancedMesh ref={pool} args={[geos.pool, undefined, lamps.length]} raycast={() => null} visible={false}>
        <meshBasicMaterial ref={poolMat} map={glowTex} color="#ffd9a0" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

export function StreetProps({ lamps, cars }: { lamps: PlacedProp[]; cars: PlacedProp[] }) {
  return (
    <>
      <Lamps lamps={lamps} />
      <Cars cars={cars} />
    </>
  );
}

/** Slowly drifting low-poly cumulus clouds. */
export function Clouds({ clouds }: { clouds: Cloud[] }) {
  const group = useRef<THREE.Group>(null);
  const geo = useMemo(() => faceted(new THREE.IcosahedronGeometry(1, 1)), []);
  // one shared material: white by day, dim blue-grey at night
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, emissive: '#ffffff', emissiveIntensity: 0.35, fog: false }), []);
  const day = useMemo(() => new THREE.Color('#ffffff'), []);
  const night = useMemo(() => new THREE.Color('#39425e'), []);
  useFrame((_, dt) => {
    if (group.current) group.current.position.x += dt * 1.5;
    const n = NIGHT.value;
    mat.color.copy(day).lerp(night, n);
    mat.emissive.copy(day).lerp(night, n);
    mat.emissiveIntensity = 0.35 - n * 0.2;
  });
  return (
    <group ref={group}>
      {clouds.map((c, i) => (
        <group key={i} position={[c.x, c.y, c.z]} scale={c.scale}>
          {c.puffs.map(([x, y, z, r], j) => (
            <mesh key={j} geometry={geo} material={mat} position={[x, y, z]} scale={[r, r * 0.6, r]} />
          ))}
        </group>
      ))}
    </group>
  );
}
