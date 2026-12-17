import type RAPIER from '@dimforge/rapier3d-compat';
import type { BlockedFn } from '../../movement/groundMotion';
import type { SolidSource } from '../../parkour/solids';
import type { BuildingSolid } from '../../world/collision';
import type { Crossing } from '../../world/crossings';
import type { PropCollider, PropShape } from '../../world/propCollider';
import type { Rapier } from './engine';
import { PhysicsWorld } from './physicsWorld';
import { TerrainStreamer, type FloorFn } from './terrainStreamer';
import { StaticStreamer, staticItems, TALL } from './staticScene';
import { CharacterPhysics } from './characterBody';
import { RapierSolids } from './rapierSolids';
import { SensorSet } from './sensors';

export interface PlayerPhysicsInput {
  buildings: readonly BuildingSolid[];
  props: readonly PropShape[];
  crossings: readonly Crossing[];
  /** Lowest and highest walking surface at (x, z). */
  floor: FloorFn;
  high: FloorFn;
  /** 2D gameplay no-go rules (track bed, water). */
  rules?: BlockedFn;
}

export interface PhysicsStats {
  colliders: number;
  /** Static cells loaded and town items built into colliders now. */
  cells: number;
  items: number;
  chunks: number;
  chunksBuilt: number;
  steps: number;
  motionSteps: number;
  rescues: number;
  queries: number;
  /** Time spent in physics this frame and on average (ms). */
  frameMs: number;
  avgMs: number;
  buildMs: number;
}

/**
 * Everything physical about the player outdoors, in one place: the Rapier
 * world with the town's static colliders, the streamed ground, the
 * character body and the parkour queries on the same colliders. A render
 * component owns one of these and calls `update` / `step` from its frame.
 */
export class PlayerPhysics {
  readonly pw: PhysicsWorld;
  readonly terrain: TerrainStreamer;
  readonly statics: StaticStreamer;
  readonly cp: CharacterPhysics;
  readonly sensors: SensorSet;
  /** Solids for the parkour queries (ground tops and walls), answered from the colliders. */
  readonly solids: readonly SolidSource[];
  private rs: RapierSolids;
  private houses: PropCollider | null = null;
  private houseColliders: RAPIER.Collider[] = [];
  private frameStart = 0;
  private frameMs = 0;
  private avgMs = 0;
  readonly buildMs: number;

  /** Lowest walking surface (the ragdoll's safety net). */
  readonly floor: (x: number, z: number) => number;

  constructor(R: Rapier, private input: PlayerPhysicsInput) {
    this.floor = input.floor;
    const t0 = now();
    this.pw = new PhysicsWorld(R);
    this.statics = new StaticStreamer(this.pw, staticItems(input));
    this.terrain = new TerrainStreamer(this.pw, input.floor);
    this.cp = new CharacterPhysics(this.pw, { rules: input.rules, floor: input.floor, terrain: this.terrain, statics: this.statics });
    this.sensors = new SensorSet(this.pw);
    this.rs = new RapierSolids(this.pw);
    this.solids = [this.rs];
    this.pw.flush();
    this.buildMs = now() - t0;
  }

  /** Player-built houses change with the save: swap their colliders when the collider object changes. */
  syncHouses(houses: PropCollider | null) {
    if (houses === this.houses) return;
    for (const c of this.houseColliders) this.pw.remove(c);
    this.houseColliders = [];
    this.houses = houses;
    if (!houses) return;
    for (const s of houses.shapes()) {
      const base = Number.isFinite(s.base) ? s.base : this.input.floor(s.x, s.z) - 1;
      const top = Number.isFinite(s.top) ? s.top : this.input.high(s.x, s.z) + TALL;
      if (!(top > base)) continue;
      if (s.kind === 'circle') this.houseColliders.push(this.pw.addCylinder(s.x, s.z, s.r, base, top, { kind: 'building', material: 'wood' }));
      else {
        const hh = (top - base) / 2;
        this.houseColliders.push(this.pw.addBox(s.x, base + hh, s.z, s.hw, hh, s.hd, Math.atan2(s.sin, s.cos), { kind: 'building', material: 'wood' }));
      }
    }
    this.pw.flush();
  }

  /** Before moving the body this frame: ground streamed in around it. */
  beginFrame(x: number, z: number) {
    this.frameStart = now();
    this.statics.update(x, z);
    this.terrain.update(x, z);
  }

  /** After moving it: the fixed physics steps (dynamic bodies, sensors), the body following the capsule. */
  endFrame(dt: number) {
    this.pw.step(dt, () => this.cp.syncBody());
    this.frameMs = now() - this.frameStart;
    this.avgMs = this.avgMs ? this.avgMs * 0.95 + this.frameMs * 0.05 : this.frameMs;
  }

  stats(): PhysicsStats {
    return {
      colliders: this.pw.colliderCount,
      cells: this.statics.loadedCells,
      items: this.statics.liveItems,
      chunks: this.terrain.loaded,
      chunksBuilt: this.terrain.built,
      steps: this.pw.steps,
      motionSteps: this.cp.steps,
      rescues: this.cp.rescues,
      queries: this.rs.queries,
      frameMs: this.frameMs,
      avgMs: this.avgMs,
      buildMs: this.buildMs,
    };
  }

  free() {
    this.pw.free();
  }
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
