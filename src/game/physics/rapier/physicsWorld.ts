import { ShapeUtils, Vector2 } from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Rapier } from './engine';
import { GROUPS } from './groups';
import { MATERIALS, type SurfaceMaterial } from './materials';

type Collider = RAPIER.Collider;

/** What a collider is, for queries and debugging (Rapier keeps no user data on colliders). */
export interface ColliderInfo {
  kind: 'building' | 'prop' | 'terrain' | 'deck' | 'parkour' | 'player' | 'sensor' | 'ragdoll' | 'dynamic';
  material: SurfaceMaterial;
  /** Free tag for the owner (a parkour object's id, a sensor's name…). */
  tag?: string;
}

/** Fixed simulation rate (Hz). Rendering interpolates between steps. */
export const PHYSICS_HZ = 60;
/** Most fixed steps in one frame: after a long stall the simulation slows down instead of spiralling. */
const MAX_STEPS = 4;

/**
 * The one Rapier world of the outdoor scene: static colliders for the town,
 * the streamed terrain, and (as they come) dynamic bodies, sensors and the
 * ragdoll. Physics runs on a fixed step from an accumulator, never on React
 * state; `alpha` says how far the frame is between the last two steps.
 */
export class PhysicsWorld {
  readonly world: RAPIER.World;
  readonly events: RAPIER.EventQueue;
  private info = new Map<number, ColliderInfo>();
  private dirty = true;
  private acc = 0;
  /** Fraction (0–1) of a step the frame is past the last fixed step, for interpolating dynamic bodies. */
  alpha = 0;
  /** Fixed steps taken (for profiling and tests). */
  steps = 0;

  constructor(readonly R: Rapier, gravity = -16) {
    this.world = new R.World({ x: 0, y: gravity, z: 0 });
    this.world.timestep = 1 / PHYSICS_HZ;
    // the ragdoll's chains of joints hold their limits better with more solver iterations (default 4); a static town costs nothing extra
    this.world.numSolverIterations = 16;
    this.events = new R.EventQueue(true);
  }

  infoOf(c: Collider | number): ColliderInfo | undefined {
    return this.info.get(typeof c === 'number' ? c : c.handle);
  }

  get colliderCount() {
    return this.world.colliders.len();
  }

  /** Adds a collider from a description, with material and groups; marks the queries for a refresh. */
  add(desc: RAPIER.ColliderDesc, info: ColliderInfo, group: number = GROUPS.solid, body?: RAPIER.RigidBody): Collider {
    const m = MATERIALS[info.material];
    desc.setFriction(m.friction).setRestitution(m.restitution).setCollisionGroups(group).setSolverGroups(group);
    const c = this.world.createCollider(desc, body);
    this.info.set(c.handle, info);
    this.dirty = true;
    return c;
  }

  remove(c: Collider) {
    this.info.delete(c.handle);
    this.world.removeCollider(c, false);
    this.dirty = true;
  }

  /** A box centred at (x, y, z) with half extents, turned by `yaw` around Y (three.js rotation.y). */
  addBox(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw: number, info: ColliderInfo, group?: number) {
    const d = this.R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setRotation(yawQuat(yaw));
    return this.add(d, info, group);
  }

  /** An upright cylinder (a post, a trunk) from `base` to `top`. */
  addCylinder(x: number, z: number, r: number, base: number, top: number, info: ColliderInfo, group?: number) {
    const hh = Math.max(0.01, (top - base) / 2);
    return this.add(this.R.ColliderDesc.cylinder(hh, r).setTranslation(x, base + hh, z), info, group);
  }

  /**
   * A footprint polygon extruded from `base` to `top`, as solid convex
   * prisms (one per triangle of the footprint): solid, so a body inside one
   * counts as inside, unlike a hollow mesh. Returns the colliders.
   */
  addPrism(poly: readonly (readonly [number, number])[], base: number, top: number, info: ColliderInfo, group?: number): Collider[] {
    const pts = dedupe(poly);
    if (pts.length < 3 || !(top > base)) return [];
    const contour = pts.map(([x, z]) => new Vector2(x, z));
    const tris = ShapeUtils.triangulateShape(contour, []);
    const out: Collider[] = [];
    for (const [a, b, c] of tris) {
      const v = new Float32Array(18);
      [a, b, c].forEach((k, i) => {
        const [x, z] = pts[k!]!;
        v.set([x, base, z], i * 3);
        v.set([x, top, z], 9 + i * 3);
      });
      const d = this.R.ColliderDesc.convexHull(v);
      if (d) out.push(this.add(d, info, group));
    }
    return out;
  }

  /**
   * A square heightfield `size` metres across centred at (cx, cz), `n` cells a
   * side; heights[ix * (n + 1) + iz] is the height at
   * (cx - size/2 + ix * size/n, cz - size/2 + iz * size/n).
   */
  addHeightfield(cx: number, cz: number, size: number, n: number, heights: Float32Array, info: ColliderInfo, group: number = GROUPS.terrain) {
    const d = this.R.ColliderDesc.heightfield(n, n, heights, { x: size, y: 1, z: size }).setTranslation(cx, 0, cz);
    return this.add(d, info, group);
  }

  /** A triangle mesh (two-sided for collisions: a deck is solid from above and below). */
  addTrimesh(vertices: Float32Array, indices: Uint32Array, info: ColliderInfo, group?: number) {
    return this.add(this.R.ColliderDesc.trimesh(vertices, indices), info, group);
  }

  /**
   * Brings scene queries (rays, shape casts, the character controller) up to
   * date with colliders added or removed since the last step. Rapier only
   * refreshes its acceleration structure in a step, so this takes a
   * vanishingly short one.
   */
  flush() {
    if (!this.dirty) return;
    const dt = this.world.timestep;
    this.world.timestep = 1e-6;
    this.world.step();
    this.world.timestep = dt;
    this.dirty = false;
  }

  /** Advances the simulation by a frame's dt in fixed steps; returns the steps taken. */
  step(dt: number, before?: (h: number) => void): number {
    this.acc = Math.min(this.acc + Math.max(0, dt), MAX_STEPS / PHYSICS_HZ);
    const h = 1 / PHYSICS_HZ;
    let n = 0;
    while (this.acc >= h - 1e-9) {
      before?.(h);
      this.world.step(this.events);
      this.acc -= h;
      n++;
    }
    this.steps += n;
    if (n) this.dirty = false;
    this.alpha = this.acc / h;
    return n;
  }

  free() {
    this.events.free();
    this.world.free();
    this.info.clear();
  }
}

/** Quaternion for a turn of `yaw` around Y (same sense as three.js rotation.y). */
export function yawQuat(yaw: number) {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}

/** Drops repeated points and a closing point equal to the first (OSM rings are often closed). */
function dedupe(poly: readonly (readonly [number, number])[]): [number, number][] {
  const out: [number, number][] = [];
  for (const [x, z] of poly) {
    const last = out[out.length - 1];
    if (last && Math.abs(last[0] - x) < 1e-3 && Math.abs(last[1] - z) < 1e-3) continue;
    out.push([x, z]);
  }
  const f = out[0], l = out[out.length - 1];
  if (out.length > 1 && f && l && Math.abs(f[0] - l[0]) < 1e-3 && Math.abs(f[1] - l[1]) < 1e-3) out.pop();
  return out;
}
