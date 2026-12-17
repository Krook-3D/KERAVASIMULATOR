import type { SurfaceMaterial } from '../../physics/rapier/materials';

/**
 * The street furniture and site clutter that makes Kerava runnable: rails,
 * low walls, planters, barriers, benches, containers, scaffolding… Each kind
 * is a handful of boxes and posts in its own frame (x along its length, z
 * across), sized like the real thing. Nothing here says which move to use on
 * it: the moves read the solid shapes the parts become (sense.ts), exactly as
 * they read buildings and parked cars.
 */
export type ParkourObjectKind =
  | 'rail'
  | 'lowWall'
  | 'planter'
  | 'barrier'
  | 'bollards'
  | 'bench'
  | 'steps'
  | 'plinth'
  | 'container'
  | 'pallets'
  | 'dock'
  | 'scaffold'
  | 'highWall'
  | 'barFrame'
  | 'bikeRack';

/** Looks; each maps to a physics surface. */
export type ObjMaterial = 'concrete' | 'brick' | 'steel' | 'paint' | 'wood' | 'container' | 'granite';

export const OBJ_SURFACE: Record<ObjMaterial, SurfaceMaterial> = {
  concrete: 'concrete',
  brick: 'brick',
  steel: 'metal',
  paint: 'metal',
  wood: 'wood',
  container: 'metal',
  granite: 'concrete',
};

/** One solid piece, in the object's frame. Heights are above the ground under the piece. */
export interface PartDef {
  shape: 'box' | 'cyl';
  x: number;
  z: number;
  /** Box: full size along local x and z. Cylinder: diameter in both. */
  w: number;
  d: number;
  /** Top above the ground. */
  h: number;
  /** Bottom above the ground; omitted = sunk into it (stands on the ground). */
  base?: number;
  mat: ObjMaterial;
}

export interface ObjectShape {
  parts: PartDef[];
  /** Half sizes of the footprint (local x, z), for spacing and clearance checks. */
  half: [number, number];
}

/** Finnish names, shown in the zone info and the report. */
export const OBJECT_NAMES: Record<ParkourObjectKind, string> = {
  rail: 'Kaide',
  lowWall: 'Matala muuri',
  planter: 'Kukkalaatikko',
  barrier: 'Betoniporsas',
  bollards: 'Pollaririvi',
  bench: 'Penkki',
  steps: 'Porrasmuurit',
  plinth: 'Kivijalka',
  container: 'Merikontti',
  pallets: 'Lavapino',
  dock: 'Lastauslaituri',
  scaffold: 'Rakennusteline',
  highWall: 'Korkea muuri',
  barFrame: 'Kuntoiluteline',
  bikeRack: 'Pyörätelineet',
};

const box = (x: number, z: number, w: number, d: number, h: number, mat: ObjMaterial, base?: number): PartDef => ({ shape: 'box', x, z, w, d, h, mat, base });
const cyl = (x: number, z: number, dia: number, h: number, mat: ObjMaterial, base?: number): PartDef => ({ shape: 'cyl', x, z, w: dia, d: dia, h, mat, base });

/** Evenly spaced positions from -len/2 to len/2, at most `gap` apart. */
function spaced(len: number, gap: number): number[] {
  const n = Math.max(1, Math.ceil(len / gap));
  return Array.from({ length: n + 1 }, (_, i) => -len / 2 + (len * i) / n);
}

/**
 * The parts of an object of `kind`. `v` (0–1) picks size and look within the
 * kind so neighbours differ; the same (kind, v) always gives the same shape.
 */
export function objectShape(kind: ParkourObjectKind, v: number): ObjectShape {
  const pick = <T,>(xs: readonly T[]): T => xs[Math.min(xs.length - 1, Math.floor(v * xs.length))]!;
  switch (kind) {
    case 'rail': {
      // a handrail on posts: thin top bar at hip height, room to slide under the bar between the posts
      const len = pick([3, 4, 4.5, 6]);
      const parts: PartDef[] = [box(0, 0, len + 0.1, 0.06, 1.0, 'steel', 0.94)];
      for (const x of spaced(len, 1.6)) parts.push(cyl(x, 0, 0.06, 0.95, 'steel'));
      return { parts, half: [len / 2 + 0.05, 0.05] };
    }
    case 'lowWall': {
      const len = pick([3, 4.5, 6, 8]);
      const h = pick([0.8, 0.95, 1.05, 1.2]);
      const mat = v < 0.5 ? 'concrete' : 'brick';
      return { parts: [box(0, 0, len, 0.4, h, mat), box(0, 0, len + 0.06, 0.48, h + 0.05, 'granite', h)], half: [len / 2 + 0.03, 0.24] };
    }
    case 'planter': {
      const s = pick([1.4, 1.8, 2.4]);
      return { parts: [box(0, 0, s, s, 0.7, 'concrete')], half: [s / 2, s / 2] };
    }
    case 'barrier': {
      // a row of jersey barriers with a gap you can weave through
      const n = pick([2, 3, 4]);
      const parts: PartDef[] = [];
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * 2.6;
        parts.push(box(x, 0, 2, 0.6, 0.45, 'concrete'), box(x, 0, 2, 0.3, 0.82, 'concrete'));
      }
      return { parts, half: [n * 1.3, 0.3] };
    }
    case 'bollards': {
      const n = pick([4, 5, 6]);
      const parts = Array.from({ length: n }, (_, i) => cyl((i - (n - 1) / 2) * 1.5, 0, 0.22, 0.9, 'paint'));
      return { parts, half: [(n - 1) * 0.75 + 0.11, 0.11] };
    }
    case 'bench': {
      // seat and backrest: the seat is a step, the backrest a low wall to vault
      return { parts: [box(0, 0.05, 1.9, 0.45, 0.46, 'wood'), box(0, -0.2, 1.9, 0.08, 0.86, 'wood', 0.46)], half: [0.95, 0.27] };
    }
    case 'steps': {
      // three blocks stepping up: step, step, mantle, then a drop off the back
      const parts = [box(-1.8, 0, 1.8, 2.4, 0.5, 'concrete'), box(0, 0, 1.8, 2.4, 1.0, 'concrete'), box(1.8, 0, 1.8, 2.4, 1.5, 'concrete')];
      return { parts, half: [2.7, 1.2] };
    }
    case 'plinth': {
      // a raised stone platform: too high to step, low enough to mantle
      const len = pick([4, 6, 8]);
      return { parts: [box(0, 0, len, 2.5, 1.3, 'granite')], half: [len / 2, 1.25] };
    }
    case 'container': {
      // a 20 ft shipping container: a wall to run up or a climb from the pallets next to it
      return { parts: [box(0, 0, 6.06, 2.44, 2.59, 'container')], half: [3.03, 1.22] };
    }
    case 'pallets': {
      const h = pick([0.6, 0.9, 1.2]);
      return { parts: [box(0, 0, 1.2, 0.8, h, 'wood')], half: [0.6, 0.4] };
    }
    case 'dock': {
      // a loading dock along a wall: mantle up, run along, drop
      const len = pick([6, 8, 10]);
      return { parts: [box(0, 0, len, 3, 1.2, 'concrete'), box(len / 2 - 0.6, 1.6, 1.2, 0.25, 0.2, 'concrete')], half: [len / 2, 1.75] };
    }
    case 'scaffold': {
      // two decks on posts: catch the first deck's edge, climb to the second
      const len = pick([4, 6]);
      const parts: PartDef[] = [box(0, 0, len, 1.4, 2.05, 'wood', 1.95), box(0, 0, len, 1.4, 4.05, 'wood', 3.95)];
      for (const x of spaced(len, 2)) for (const z of [-0.65, 0.65]) parts.push(cyl(x, z, 0.06, 4.05, 'steel'));
      return { parts, half: [len / 2 + 0.05, 0.75] };
    }
    case 'highWall': {
      // long and tall: a wall to run along
      const len = pick([10, 12, 15]);
      return { parts: [box(0, 0, len, 0.45, 3.4, v < 0.5 ? 'brick' : 'concrete')], half: [len / 2, 0.23] };
    }
    case 'barFrame': {
      // outdoor gym frame: a low bar to slide under, a mid bar to vault, posts
      const parts: PartDef[] = [box(-1, 0, 2, 0.08, 1.05, 'paint', 0.97), box(1, 0, 2, 0.08, 1.4, 'paint', 1.32)];
      for (const x of [-2, 0, 2]) parts.push(cyl(x, 0, 0.1, 2.2, 'paint'));
      return { parts, half: [2.05, 0.05] };
    }
    case 'bikeRack': {
      const n = pick([3, 4, 5]);
      const parts = Array.from({ length: n }, (_, i) => box((i - (n - 1) / 2) * 0.8, 0, 0.05, 0.7, 0.75, 'steel'));
      return { parts, half: [(n - 1) * 0.4 + 0.03, 0.35] };
    }
  }
}
