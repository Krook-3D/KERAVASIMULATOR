import type { FurnitureSlot } from '../../../game/crafting/crafting';
import { HOME_ROOM, HOME_SLOTS, INTERIORS } from '../../../game/interiors/interiors';
import { houseColor } from '../../../game/world/plots';
import { Box, Cutaway, WallFromRect, useTileTexture } from './kit';

const WALL_H = 2.8;
type V3 = [number, number, number];

const WOOD = { kuusi: '#c9a46a', koivu: '#e2cfa4', manty: '#c98a4a', kelo: '#9c9a92' };

/** One piece of furniture, built from boxes, standing in its slot. */
function Piece({ id, slot }: { id: string; slot: FurnitureSlot }) {
  const r = HOME_SLOTS[slot].rect;
  const c: V3 = [(r.minX + r.maxX) / 2, 0, (r.minZ + r.maxZ) / 2];
  switch (id) {
    case 'jakkara':
      return (
        <group position={c}>
          <Box p={[0, 0.45, 0]} s={[0.45, 0.06, 0.45]} color={WOOD.kuusi} />
          {[[-0.17, -0.17], [0.17, -0.17], [0, 0.17]].map(([x, z]) => <Box key={`${x}${z}`} p={[x!, 0.21, z!]} s={[0.05, 0.42, 0.05]} color="#8a6a44" />)}
        </group>
      );
    case 'keinutuoli':
      return (
        <group position={c} rotation-y={-0.7}>
          <Box p={[0, 0.45, 0]} s={[0.6, 0.06, 0.55]} color={WOOD.koivu} />
          <Box p={[0, 0.95, -0.26]} s={[0.6, 0.9, 0.06]} color={WOOD.koivu} />
          {[-0.3, 0.3].map((x) => <Box key={x} p={[x, 0.18, 0]} s={[0.05, 0.08, 0.9]} color="#8a6a44" />)}
          {[-0.3, 0.3].map((x) => <Box key={`a${x}`} p={[x, 0.65, 0.02]} s={[0.05, 0.05, 0.5]} color="#8a6a44" />)}
          <Box p={[0, 0.5, 0.02]} s={[0.5, 0.05, 0.45]} color="#a8323a" rough={1} />
        </group>
      );
    case 'puupoyta':
    case 'koivupoyta': {
      const wood = id === 'koivupoyta' ? WOOD.koivu : WOOD.kuusi;
      return (
        <group position={c}>
          <Box p={[0, 0.76, 0]} s={[1.7, 0.07, 1.0]} color={wood} />
          {[[-0.75, -0.4], [0.75, -0.4], [-0.75, 0.4], [0.75, 0.4]].map(([x, z]) => <Box key={`${x}${z}`} p={[x!, 0.37, z!]} s={[0.07, 0.74, 0.07]} color={wood} />)}
          {id === 'koivupoyta' && <Box p={[0, 0.81, 0]} s={[0.9, 0.02, 0.35]} color="#f2efe6" rough={1} />}
          {id === 'koivupoyta' && <Box p={[0.1, 0.9, 0]} s={[0.12, 0.16, 0.12]} color="#5a8fd0" rough={0.2} />}
        </group>
      );
    }
    case 'puusanky':
    case 'mantysanky':
    case 'ikihonkasanky': {
      const wood = id === 'puusanky' ? WOOD.kuusi : id === 'mantysanky' ? WOOD.manty : WOOD.kelo;
      const sheet = id === 'ikihonkasanky' ? '#7a1f2a' : id === 'mantysanky' ? '#3a6aa8' : '#d8d4c8';
      const w = id === 'puusanky' ? 1.1 : 1.8;
      return (
        <group position={[r.minX + 0.2 + w / 2, 0, c[2]]}>
          <Box p={[0, 0.25, 0]} s={[w, 0.3, 2.6]} color={wood} />
          <Box p={[0, 0.48, 0.05]} s={[w - 0.1, 0.18, 2.4]} color="#f2efe6" rough={1} />
          <Box p={[0, 0.58, 0.35]} s={[w - 0.06, 0.06, 1.7]} color={sheet} rough={1} />
          <Box p={[0, 0.62, -0.9]} s={[w * 0.7, 0.12, 0.4]} color="#ffffff" rough={1} />
          <Box p={[0, 0.65, -1.3]} s={[w, id === 'ikihonkasanky' ? 1.5 : 0.9, 0.1]} color={wood} />
          {id === 'ikihonkasanky' && <Box p={[0, 1.42, -1.28]} s={[w * 0.6, 0.12, 0.06]} color="#ffc93c" metal={1} rough={0.25} />}
        </group>
      );
    }
    case 'kivitakka':
    case 'graniittitakka': {
      const stone = id === 'graniittitakka' ? '#9a6a5c' : '#8b8d8f';
      return (
        <group position={c}>
          <Box p={[0, 0.65, 0]} s={[1.6, 1.3, 0.75]} color={stone} rough={1} />
          <Box p={[0, 1.95, -0.1]} s={[0.8, 1.3, 0.5]} color={stone} rough={1} />
          <Box p={[0, 0.45, 0.32]} s={[0.8, 0.6, 0.15]} color="#1a1410" />
          <Box p={[0, 0.3, 0.3]} s={[0.5, 0.2, 0.12]} color="#ff8a2a" emissive="#ff6a10" cast={false} />
          <pointLight position={[0, 0.6, 0.9]} color="#ff9a40" intensity={6} distance={6} decay={2} />
        </group>
      );
    }
    case 'kirjahylly':
      return (
        <group position={c}>
          <Box p={[0, 1.0, 0]} s={[2.2, 2.0, 0.4]} color={WOOD.koivu} />
          {[0.45, 0.95, 1.45].map((y) =>
            [-0.8, -0.45, -0.1, 0.25, 0.6].map((x, i) => <Box key={`${x}${y}`} p={[x + (y % 0.5) * 0.2, y + 0.18, 0.12]} s={[0.25, 0.34 - (i % 2) * 0.06, 0.22]} color={['#a8323a', '#2e6aa8', '#3d7a3a', '#c89a2a', '#5a3a6a'][(i + Math.round(y * 2)) % 5]!} />),
          )}
        </group>
      );
    case 'kristallivitriini':
      return (
        <group position={c}>
          <Box p={[0, 1.0, 0]} s={[2.2, 2.0, 0.45]} color={WOOD.kelo} />
          <Box p={[0, 1.05, 0.2]} s={[1.9, 1.7, 0.04]} color="#d8ecf6" opacity={0.3} rough={0.05} cast={false} />
          <Box p={[0, 1.1, 0.02]} s={[0.25, 0.4, 0.25]} color="#7ae0ff" emissive="#2ab0ff" cast={false} />
          <pointLight position={[0, 1.2, 0.6]} color="#7ae0ff" intensity={3} distance={4} decay={2} />
        </group>
      );
    case 'kuparilamppu':
    case 'kristallikruunu': {
      const crystal = id === 'kristallikruunu';
      return (
        <group position={[0, WALL_H - 0.5, 0]}>
          <Box p={[0, 0.3, 0]} s={[0.03, 0.4, 0.03]} color="#2a2d33" cast={false} />
          <mesh position-y={0}>
            {crystal ? <octahedronGeometry args={[0.35, 0]} /> : <coneGeometry args={[0.3, 0.3, 12, 1, true]} />}
            <meshStandardMaterial color={crystal ? '#eef4ff' : '#c8743a'} metalness={crystal ? 0.2 : 0.8} roughness={crystal ? 0.05 : 0.3} emissive={crystal ? '#9ab8ff' : '#ffb060'} emissiveIntensity={0.6} side={2} />
          </mesh>
          <pointLight position-y={-0.2} color={crystal ? '#eef4ff' : '#ffcf90'} intensity={crystal ? 14 : 8} distance={10} decay={2} castShadow={false} />
        </group>
      );
    }
    case 'graniittikeittio':
      return (
        <group position={c}>
          <Box p={[0.1, 0.43, 0]} s={[0.6, 0.86, 4.0]} color={WOOD.manty} />
          <Box p={[0.08, 0.89, 0]} s={[0.68, 0.06, 4.05]} color="#9a6a5c" rough={0.25} />
          <Box p={[0.3, 1.9, 0]} s={[0.36, 0.7, 4.0]} color={WOOD.manty} />
          <Box p={[-0.05, 0.92, -0.9]} s={[0.4, 0.04, 0.5]} color="#c0c4ca" metal={0.9} rough={0.2} />
          {[-1.2, 0, 1.2].map((z) => <Box key={z} p={[-0.22, 0.6, z]} s={[0.02, 0.04, 0.3]} color="#c0c4ca" metal={0.9} />)}
        </group>
      );
  }
  return null;
}

/** Faint outline where an empty slot is, so you know where things go. */
function EmptySlot({ slot }: { slot: FurnitureSlot }) {
  const r = HOME_SLOTS[slot].rect;
  if (r.maxX - r.minX < 0.1) return null;
  return (
    <mesh rotation-x={-Math.PI / 2} position={[(r.minX + r.maxX) / 2, 0.012, (r.minZ + r.maxZ) / 2]}>
      <planeGeometry args={[r.maxX - r.minX, r.maxZ - r.minZ]} />
      <meshBasicMaterial color="#ffd23f" transparent opacity={0.16} depthWrite={false} />
    </mesh>
  );
}

/** Your home from inside: plank floor, painted walls, the workbench and whatever furniture you have made. */
export function HomeInterior({ furniture, color }: { furniture: Partial<Record<FurnitureSlot, string>>; color?: string }) {
  const floor = useTileTexture('#c9a46a', '#bd9860', 10, [1, 6], '#00000018');
  const def = INTERIORS.home;
  const paint = houseColor(color);
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={0.004} receiveShadow>
        <planeGeometry args={[HOME_ROOM.maxX - HOME_ROOM.minX, HOME_ROOM.maxZ - HOME_ROOM.minZ]} />
        <meshStandardMaterial map={floor} roughness={0.7} />
      </mesh>
      {def.solids.slice(0, -1).map((r, i) => (
        <WallFromRect key={i} r={r} h={WALL_H} color="#efe8da" room={[0, 0]} />
      ))}
      {/* a window on the back wall, painted trim in the house colour */}
      <Cutaway axis="z" at={-4.5} outward={-1}>
        <Box p={[2.0, 1.6, -4.36]} s={[1.3, 1.1, 0.04]} color={paint.trim} cast={false} />
        <Box p={[2.0, 1.6, -4.34]} s={[1.1, 0.9, 0.03]} color="#a9d4f0" emissive="#6aa8d8" cast={false} />
      </Cutaway>
      {/* the workbench (Käsityö) */}
      <group position={[-5.6, 0, 2.6]}>
        <Box p={[0, 0.85, 0]} s={[0.9, 0.08, 2.0]} color={WOOD.koivu} />
        {[[-0.35, -0.9], [0.35, -0.9], [-0.35, 0.9], [0.35, 0.9]].map(([x, z]) => <Box key={`${x}${z}`} p={[x!, 0.42, z!]} s={[0.08, 0.84, 0.08]} color="#8a6a44" />)}
        <Box p={[0, 0.25, 0]} s={[0.8, 0.05, 1.8]} color="#8a6a44" />
        <Box p={[0.1, 0.93, -0.5]} s={[0.12, 0.08, 0.5]} color="#c8312b" />
        <Box p={[0.05, 0.92, 0.4]} s={[0.4, 0.06, 0.1]} color="#c0c4ca" metal={0.9} rough={0.3} />
        <Box p={[-0.43, 1.6, 0]} s={[0.04, 1.0, 1.8]} color="#a8814d" />
      </group>
      {/* a rug */}
      <mesh rotation-x={-Math.PI / 2} position={[0.2, 0.01, 0.6]}>
        <planeGeometry args={[3.2, 2.2]} />
        <meshStandardMaterial color="#5d7c99" roughness={1} />
      </mesh>
      {(Object.keys(HOME_SLOTS) as FurnitureSlot[]).map((slot) => {
        const id = furniture[slot];
        return id ? <Piece key={slot} id={id} slot={slot} /> : <EmptySlot key={slot} slot={slot} />;
      })}
      {/* a bare bulb until you make a lamp */}
      {!furniture.valo && <pointLight position={[0, WALL_H - 0.4, 0]} color="#fff1d0" intensity={5} distance={9} decay={2} />}
    </group>
  );
}
