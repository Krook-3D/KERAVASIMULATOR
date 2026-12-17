import type { WorldXZ } from '../../world/projection';
import { objectShape, type ObjMaterial, type ParkourObjectKind } from './parkourObjectDefinitions';
import type { ZoneId } from './parkourZones';

/** An object placed in the world. Its ground is the ground height under its centre. */
export interface PlacedObject {
  id: number;
  kind: ParkourObjectKind;
  v: number;
  x: number;
  z: number;
  /** Heading as a three.js rotation.y: local +x points along (cos yaw, -sin yaw). */
  yaw: number;
  ground: number;
  zone?: ZoneId;
}

/** One part in world space: centre, turn, full sizes and absolute bottom / top. */
export interface WorldPart {
  shape: 'box' | 'cyl';
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
  bottom: number;
  top: number;
  mat: ObjMaterial;
  object: number;
}

/** Parts standing on the ground go this far below the lowest ground under them. */
export const OBJECT_SINK = 0.3;

/** Local (lx, lz) in an object's frame to world (three.js rotation.y). */
export function toWorldXZ(o: Pick<PlacedObject, 'x' | 'z' | 'yaw'>, lx: number, lz: number): WorldXZ {
  const c = Math.cos(o.yaw), s = Math.sin(o.yaw);
  return [o.x + lx * c + lz * s, o.z - lx * s + lz * c];
}

/**
 * The world parts of placed objects. Each object is rigid: heights count from
 * its own ground, so rails stay straight and wall tops level; parts that
 * stand on the ground reach down below the lowest ground under them, so a
 * slope never shows a gap.
 */
export function worldParts(objects: readonly PlacedObject[], ground: (x: number, z: number) => number): WorldPart[] {
  const out: WorldPart[] = [];
  for (const o of objects) {
    for (const p of objectShape(o.kind, o.v).parts) {
      const [x, z] = toWorldXZ(o, p.x, p.z);
      let bottom: number;
      if (p.base !== undefined) bottom = o.ground + p.base;
      else {
        let lo = Infinity;
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]] as const) {
          const [gx, gz] = toWorldXZ(o, p.x + (sx * p.w) / 2, p.z + (sz * p.d) / 2);
          lo = Math.min(lo, ground(gx, gz));
        }
        bottom = Math.min(lo, o.ground) - OBJECT_SINK;
      }
      out.push({ shape: p.shape, x, z, yaw: o.yaw, w: p.w, d: p.d, bottom, top: o.ground + p.h, mat: p.mat, object: o.id });
    }
  }
  return out;
}

/** Parts grouped by shape and look, for one instanced mesh each. */
export function partBatches(parts: readonly WorldPart[]): Map<string, WorldPart[]> {
  const m = new Map<string, WorldPart[]>();
  for (const p of parts) {
    const k = `${p.shape}:${p.mat}`;
    const l = m.get(k);
    if (l) l.push(p);
    else m.set(k, [p]);
  }
  return m;
}
