import { useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clearDistance, stepTraffic, type Lane, type TrafficCar } from '../../game/vehicle/traffic';
import { CAR_MODELS, stepCar, type CarState } from '../../game/vehicle/cars';
import { CarMesh, type CarMotion } from './vehicles/CarMesh';

export interface PoliceMode {
  /** Car ids of patrols coming after you (pull-over or chase), and their driving state. */
  pursuers: Map<number, CarState>;
  /** 'stop' drives up calmly behind you, 'chase' goes flat out. */
  mode: 'stop' | 'chase' | null;
}

/** Patrol cars: a bit quicker than the farmari, slower than the tuunattu, and they corner worse than you. */
const POLICE_MODEL = { ...CAR_MODELS.farmari, top: 24, accel: 5.4, grip: 0.15 };

/** Police livery: blue side stripe, roof light bar that flashes while they are after you. */
function PoliceExtras({ barRef }: { barRef: (m: THREE.MeshStandardMaterial | null, side: number) => void }) {
  return (
    <group>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.885, 0.66, 0]}>
          <boxGeometry args={[0.02, 0.16, 3.8]} />
          <meshStandardMaterial color="#1f4fd1" />
        </mesh>
      ))}
      <mesh position={[0, 1.52, -0.25]}>
        <boxGeometry args={[1.1, 0.12, 0.3]} />
        <meshStandardMaterial color="#2b2f36" />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={`l${s}`} position={[s * 0.3, 1.62, -0.25]}>
          <boxGeometry args={[0.46, 0.12, 0.24]} />
          <meshStandardMaterial ref={(m) => barRef(m, s)} color={s < 0 ? '#3b6cff' : '#ff3b3b'} emissive={s < 0 ? '#2f5bff' : '#ff2020'} emissiveIntensity={0.2} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Moves and draws the street traffic. Ordinary cars follow their lanes;
 * patrols that are after you leave the lane and drive at you with the same
 * physics as your car. `playerRef` is you (on foot or in a car), so cars stop
 * for you as they would for anyone in the road.
 */
export function TrafficLayer({ lanes, carsRef, police, playerRef, groundHeight, blocked }: {
  lanes: Lane[];
  carsRef: MutableRefObject<TrafficCar[]>;
  police: MutableRefObject<PoliceMode>;
  playerRef: MutableRefObject<THREE.Vector3>;
  groundHeight: (x: number, z: number) => number;
  blocked: (x: number, z: number) => boolean;
}) {
  const groups = useRef<(THREE.Group | null)[]>([]);
  const bars = useRef<Map<number, THREE.MeshStandardMaterial[]>>(new Map());
  const stuck = useRef<Map<number, number>>(new Map());
  /** Per car: speed and steering for the wheels and body lean. */
  const motions = useRef<Map<number, { current: CarMotion }>>(new Map());
  const motionOf = (id: number) => {
    let m = motions.current.get(id);
    if (!m) motions.current.set(id, (m = { current: { speed: 0, steer: 0 } }));
    return m;
  };
  const rng = Math.random;

  useFrame((_, dtRaw) => {
    const dt = Math.min(0.1, dtRaw);
    const cars = carsRef.current;
    const p = playerRef.current;
    const pol = police.current;
    const t = performance.now() / 1000;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i]!;
      const chase = pol.pursuers.get(c.id);
      if (chase) {
        // drive at the player: steer towards them, brake when close in a pull-over
        const dx = p.x - chase.x, dz = p.z - chase.z;
        const dist = Math.hypot(dx, dz);
        const want = Math.atan2(dx, dz);
        let diff = want - chase.yaw;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        const k = stuck.current.get(c.id) ?? 0;
        const reversing = k > 1.2 && k < 2.4;
        const stopGap = pol.mode === 'stop' ? 9 : 2.5;
        const hold = pol.mode === null; // an arrest is under way: stay put
        const throttle = hold ? 0 : reversing ? -1 : dist < stopGap ? -0.6 : dist < 20 && pol.mode === 'stop' ? 0.35 : 1;
        const steer = reversing ? Math.sign(diff) : -Math.max(-1, Math.min(1, diff * 2));
        const r = stepCar(chase, { throttle, steer, brake: hold || (dist < stopGap && Math.abs(chase.speed) < 1) }, POLICE_MODEL, dt, blocked);
        pol.pursuers.set(c.id, r.state);
        // stuck against something: back off for a moment, then try again
        const slow = Math.abs(r.state.speed) < 0.8 && dist > stopGap + 2;
        stuck.current.set(c.id, slow ? (k > 2.4 ? 0 : k + dt) : reversing ? k + dt : 0);
        c.x = r.state.x;
        c.z = r.state.z;
        c.yaw = r.state.yaw;
        c.speed = Math.abs(r.state.speed);
      } else {
        const others: { x: number; z: number }[] = [p];
        for (let j = 0; j < cars.length; j++) if (j !== i) others.push(cars[j]!);
        const clear = clearDistance(c.x, c.z, c.yaw, others);
        cars[i] = stepTraffic(c, lanes, dt, clear, rng);
      }
      const g = groups.current[i];
      const cc = cars[i]!;
      // wheels: speed, and steering from how fast the heading turns
      const mo = motionOf(cc.id).current;
      let dyaw = cc.yaw - c.yaw;
      dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      mo.speed = chase ? (pol.pursuers.get(c.id)?.speed ?? cc.speed) : cc.speed;
      mo.steer = chase ? (pol.pursuers.get(c.id)?.steer ?? 0) : THREE.MathUtils.clamp((-dyaw / Math.max(1e-3, dt)) / Math.max(1, cc.speed) * 3, -1, 1);
      if (g) {
        const fx = Math.sin(cc.yaw), fz = Math.cos(cc.yaw);
        const yf = groundHeight(cc.x + fx * 1.6, cc.z + fz * 1.6), yb = groundHeight(cc.x - fx * 1.6, cc.z - fz * 1.6);
        g.position.set(cc.x, (yf + yb) / 2, cc.z);
        g.rotation.set(0, cc.yaw, 0);
        g.rotateX(-Math.atan2(yf - yb, 3.2));
      }
      const b = bars.current.get(c.id);
      if (b) {
        const on = !!chase;
        const ph = Math.floor(t * 6) % 2;
        b[0] && (b[0].emissiveIntensity = on ? (ph ? 6 : 0.3) : 0.2);
        b[1] && (b[1].emissiveIntensity = on ? (ph ? 0.3 : 6) : 0.2);
      }
    }
  });

  return (
    <group>
      {carsRef.current.map((c, i) => (
        <group key={c.id} ref={(el) => void (groups.current[i] = el)}>
          <CarMesh color={c.color} body={c.body} motionRef={motionOf(c.id)} />
          {c.police && (
            <PoliceExtras
              barRef={(m, side) => {
                if (!m) return;
                const arr = bars.current.get(c.id) ?? [];
                arr[side < 0 ? 0 : 1] = m;
                bars.current.set(c.id, arr);
              }}
            />
          )}
        </group>
      ))}
    </group>
  );
}
