import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Course, Run } from '../../game/parkour/challenges';
import { TextPanel } from './interiors/kit';

/**
 * Course markers in the world: a ring and a sign at each course's start
 * (while no run is on), and during a run the gates: the next one a tall
 * glowing column you can see from afar, the one after it faint, the finish
 * in gold.
 */
/** `next`: the run's next gate (passed in so the markers update as gates are passed). */
export function ChallengeMarkers({ courses, run, next, groundAt }: { courses: Course[]; run: Run | null; next: number; groundAt: (x: number, z: number) => number }) {
  if (run) return <RunGates run={run} next={next} />;
  return (
    <group>
      {courses.map((c) => (
        <StartRing key={c.id} c={c} y={groundAt(c.start.x, c.start.z)} />
      ))}
    </group>
  );
}

function StartRing({ c, y }: { c: Course; y: number }) {
  const ring = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (ring.current) ring.current.scale.setScalar(1 + Math.sin(clock.elapsedTime * 2.4) * 0.04);
  });
  const town = c.id === 'asemalle';
  return (
    <group position={[c.start.x, y, c.start.z]}>
      <mesh ref={ring} rotation-x={-Math.PI / 2} position={[0, 0.04, 0]}>
        <ringGeometry args={[1.7, 2.1, 48]} />
        <meshBasicMaterial color={town ? '#ffd23f' : '#3fd2ff'} transparent opacity={0.8} toneMapped={false} />
      </mesh>
      <group rotation-y={c.start.yaw + Math.PI}>
        <mesh position={[0, 1.1, 0]}>
          <cylinderGeometry args={[0.04, 0.04, 2.2, 8]} />
          <meshStandardMaterial color="#2b2f36" metalness={0.6} roughness={0.4} />
        </mesh>
        <TextPanel p={[0, 2.35, 0.05]} w={1.8} h={0.42} text={c.name.toUpperCase()} bg={town ? '#c9852a' : '#1f6f8f'} glow />
        <TextPanel p={[0, 1.95, 0.05]} w={1.8} h={0.3} text="E: aloita rata" bg="#1f2a33" font="700 30px Rubik, Arial, sans-serif" glow />
      </group>
    </group>
  );
}

function RunGates({ run, next: at }: { run: Run; next: number }) {
  const gates = run.course.gates;
  const beam = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const m = beam.current?.material as THREE.MeshBasicMaterial | undefined;
    if (m) m.opacity = 0.32 + Math.sin(clock.elapsedTime * 4) * 0.08;
  });
  return (
    <group>
      {gates.map((g, i) => {
        if (i < at || i > at + 1) return null;
        const next = i === at;
        const finish = i === gates.length - 1;
        const color = finish ? '#ffd23f' : next ? '#3fd2ff' : '#9fb3c8';
        return (
          <group key={i} position={[g.x, g.y, g.z]}>
            <mesh rotation-x={-Math.PI / 2} position={[0, 0.05, 0]}>
              <ringGeometry args={[g.r - 0.25, g.r, 40]} />
              <meshBasicMaterial color={color} transparent opacity={next ? 0.9 : 0.4} toneMapped={false} />
            </mesh>
            {next && (
              <mesh ref={beam} position={[0, 6, 0]}>
                <cylinderGeometry args={[g.r * 0.85, g.r * 0.85, 12, 24, 1, true]} />
                <meshBasicMaterial color={color} transparent opacity={0.35} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}
