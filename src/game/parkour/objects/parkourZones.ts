import type { WorldXZ } from '../../world/projection';
import type { WorldData, Building } from '../../world/worldData';
import type { ParkourObjectKind } from './parkourObjectDefinitions';

/**
 * Six parkour zones, each in a real kind of place in Kerava and stocked with
 * what such a place has: the station's rails and barriers, the hill park's
 * walls and steps, the shopping centre's car park, a school yard, the
 * industrial estate's containers and docks, and the central park. Zones are
 * found from the map data (the station, a named hill, building kinds,
 * parks), so they land on the same spots on the real map and fall back
 * sensibly on the placeholder town.
 */
export type ZoneId = 'asema' | 'aurinkomaki' | 'kauppakeskus' | 'koulu' | 'teollisuus' | 'puisto';

export interface ZoneDef {
  id: ZoneId;
  name: string;
  /** One line on what you find there (zone banner). */
  blurb: string;
  radius: number;
  /** How many objects to try to place. */
  count: number;
  /** Relative weights of the kinds placed there. */
  mix: Partial<Record<ParkourObjectKind, number>>;
}

export const ZONE_DEFS: Record<ZoneId, ZoneDef> = {
  asema: {
    id: 'asema',
    name: 'Asema',
    blurb: 'Kaiteita, pollareita ja betoniporsaita aseman ympärillä',
    radius: 110,
    count: 48,
    mix: { rail: 4, bollards: 2, barrier: 2, lowWall: 2, bench: 2, bikeRack: 2, planter: 1 },
  },
  aurinkomaki: {
    id: 'aurinkomaki',
    name: 'Aurinkomäki',
    blurb: 'Muureja, porrasmuureja ja penkkejä mäen puistossa',
    radius: 70,
    count: 36,
    mix: { lowWall: 3, steps: 2, bench: 2, planter: 1, rail: 2, plinth: 1 },
  },
  kauppakeskus: {
    id: 'kauppakeskus',
    name: 'Kauppakeskuksen parkki',
    blurb: 'Betoniporsaita, pollareita ja kukkalaatikoita parkkipaikalla',
    radius: 70,
    count: 36,
    mix: { barrier: 3, bollards: 2, planter: 2, lowWall: 1, plinth: 1, bikeRack: 1 },
  },
  koulu: {
    id: 'koulu',
    name: 'Koulun piha',
    blurb: 'Kuntoilutelineitä, kaiteita ja muureja koulun pihalla',
    radius: 70,
    count: 34,
    mix: { barFrame: 2, rail: 2, lowWall: 2, steps: 1, bench: 1, highWall: 1, bikeRack: 1 },
  },
  teollisuus: {
    id: 'teollisuus',
    name: 'Teollisuusalue',
    blurb: 'Kontteja, lavapinoja, laitureita ja telineitä',
    radius: 110,
    count: 48,
    mix: { container: 3, pallets: 3, dock: 2, scaffold: 2, highWall: 1, barrier: 1 },
  },
  puisto: {
    id: 'puisto',
    name: 'Keskuspuisto',
    blurb: 'Muureja, kivijalkoja ja seinäjuoksumuureja puistossa',
    radius: 80,
    count: 36,
    mix: { lowWall: 3, plinth: 2, highWall: 2, steps: 1, planter: 1, bench: 1 },
  },
};

export interface Zone extends ZoneDef {
  at: WorldXZ;
}

const centroid = (f: readonly WorldXZ[]): WorldXZ => {
  let x = 0, z = 0;
  for (const p of f) {
    x += p[0];
    z += p[1];
  }
  return [x / f.length, z / f.length];
};
const area = (f: readonly WorldXZ[]) => {
  let a = 0;
  for (let i = 0; i < f.length; i++) {
    const p = f[i]!, q = f[(i + 1) % f.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a / 2);
};
const d2 = (a: WorldXZ, b: WorldXZ) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Biggest building of one of `kinds` within `reach` of `from`, by footprint area (nearer wins ties). */
function biggest(buildings: readonly Building[], kinds: readonly string[], from: WorldXZ, reach: number): WorldXZ | null {
  let best: WorldXZ | null = null, score = 0;
  for (const b of buildings) {
    if (!b.kind || !kinds.includes(b.kind)) continue;
    const c = centroid(b.footprint);
    const d = d2(c, from);
    if (d > reach) continue;
    const s = area(b.footprint) / (1 + d / reach);
    if (s > score) {
      score = s;
      best = c;
    }
  }
  return best;
}

/** Densest cluster centre of buildings of `kinds` (summed footprint within 120 m), or null. */
function cluster(buildings: readonly Building[], kinds: readonly string[], from: WorldXZ, reach: number): WorldXZ | null {
  const cs = buildings.filter((b) => b.kind && kinds.includes(b.kind)).map((b) => ({ c: centroid(b.footprint), a: area(b.footprint) })).filter((b) => d2(b.c, from) < reach);
  let best: WorldXZ | null = null, score = 0;
  for (const p of cs) {
    let s = 0;
    for (const q of cs) if (d2(p.c, q.c) < 120) s += q.a;
    if (s > score) {
      score = s;
      best = p.c;
    }
  }
  return best;
}

/**
 * The zones' centres on this map. `station` is the station's world position;
 * `keepOut` are points no zone may centre on (the tori, the training yard):
 * a zone found too close to one is pushed away along the line between them.
 */
export function locateZones(world: WorldData, station: WorldXZ, keepOut: readonly { at: WorldXZ; r: number }[] = []): Zone[] {
  const b = world.buildings;
  const hill = (world.hills ?? []).filter((h) => h.name === 'Aurinkomäki').sort((p, q) => d2([p.x, p.z], station) - d2([q.x, q.z], station))[0];
  const off = (dx: number, dz: number): WorldXZ => [station[0] + dx, station[1] + dz];
  const parks = world.parks
    .map((p) => ({ c: centroid(p.outline), a: area(p.outline) }))
    .filter((p) => d2(p.c, station) < 450 && d2(p.c, station) > 120)
    .sort((p, q) => q.a - p.a);
  const at: Record<ZoneId, WorldXZ> = {
    asema: station,
    aurinkomaki: hill ? [hill.x, hill.z] : off(-120, 60),
    kauppakeskus: biggest(b, ['parking', 'retail'], off(-80, 200), 260) ?? off(-90, 180),
    koulu: biggest(b, ['school'], station, 500) ?? off(-250, -120),
    teollisuus: cluster(b, ['industrial', 'warehouse'], station, 900) ?? off(500, -300),
    puisto: parks[0]?.c ?? off(-150, -200),
  };
  const zones = (Object.keys(ZONE_DEFS) as ZoneId[]).map((id) => ({ ...ZONE_DEFS[id], at: at[id] }));
  // keep zones off the keep-out spots and from swallowing each other
  for (const z of zones) {
    for (const k of keepOut) {
      const d = d2(z.at, k.at);
      const need = k.r + z.radius * 0.4;
      if (d < need && z.id !== 'asema') {
        const ux = d > 1e-3 ? (z.at[0] - k.at[0]) / d : 1, uz = d > 1e-3 ? (z.at[1] - k.at[1]) / d : 0;
        z.at = [k.at[0] + ux * need, k.at[1] + uz * need];
      }
    }
  }
  return zones;
}

/** The zone (x, z) is in, if any (nearest centre wins where two overlap). */
export function zoneAt(zones: readonly Zone[], p: WorldXZ): Zone | null {
  let best: Zone | null = null, bd = Infinity;
  for (const z of zones) {
    const d = d2(z.at, p);
    if (d < z.radius && d < bd) {
      bd = d;
      best = z;
    }
  }
  return best;
}
