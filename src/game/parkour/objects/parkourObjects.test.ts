import { describe, expect, it } from 'vitest';
import { createMover, stepMover, type MoveEvents, type MoveInput, type Mover } from '../../movement/movementController';
import { stepMotion, type BlockedFn, type GroundFn, type MotionStepper } from '../../movement/groundMotion';
import { solidBlocked, solidGround } from '../solids';
import { PropCollider } from '../../world/propCollider';
import { loadRapier } from '../../physics/rapier/engine';
import { PhysicsWorld } from '../../physics/rapier/physicsWorld';
import { TerrainStreamer } from '../../physics/rapier/terrainStreamer';
import { CharacterPhysics } from '../../physics/rapier/characterBody';
import { RapierSolids } from '../../physics/rapier/rapierSolids';
import { createPlaceholderWorld } from '../../world/placeholderWorld';
import type { WorldXZ } from '../../world/projection';
import {
  addParkourColliders, locateZones, objectShape, OBJ_SURFACE, placeParkourObjects, RoadNet, worldParts, yawAlong, zoneAt,
  type ParkourObjectKind, type PlacedObject,
} from './index';

const R = await loadRapier();
const flat = () => 0;
const input = (over: Partial<MoveInput> = {}): MoveInput => ({
  dirX: 0, dirZ: 0, sprint: false, crouch: false, jumpHeld: false, jumpPressed: false, rollPressed: false, ...over,
});

/** One object at the origin, its length across a run along +x (local x along world z). */
function sceneWith(backend: 'columns' | 'rapier', kind: ParkourObjectKind, v: number, x = 0, yaw = yawAlong(0, 1)) {
  const obj: PlacedObject = { id: 0, kind, v, x, z: 0, yaw, ground: 0 };
  const parts = worldParts([obj], flat);
  const pc = new PropCollider();
  addParkourColliders(pc, parts);
  if (backend === 'columns') return { ground: solidGround(flat, [pc]) as GroundFn, blocked: solidBlocked([pc]) as BlockedFn, motion: stepMotion as MotionStepper };
  const pw = new PhysicsWorld(R);
  for (const p of parts) {
    const info = { kind: 'parkour' as const, material: OBJ_SURFACE[p.mat] };
    if (p.shape === 'cyl') pw.addCylinder(p.x, p.z, p.w / 2, p.bottom, p.top, info);
    else pw.addBox(p.x, (p.bottom + p.top) / 2, p.z, p.w / 2, (p.top - p.bottom) / 2, p.d / 2, p.yaw, info);
  }
  const terrain = new TerrainStreamer(pw, flat, { size: 32, cells: 16, rings: 1 });
  terrain.update(0, 0, 1e6);
  pw.flush();
  const cp = new CharacterPhysics(pw, { terrain, floor: flat });
  const rs = new RapierSolids(pw);
  return { ground: solidGround(flat, [rs]), blocked: solidBlocked([rs]), motion: cp.stepper };
}

type Sc = ReturnType<typeof sceneWith>;
function run(m: Mover, sc: Sc, frames: number, inp: (m: Mover, i: number) => MoveInput, until?: (m: Mover) => boolean) {
  const evs: MoveEvents[] = [];
  for (let i = 0; i < frames; i++) {
    evs.push(stepMover(m, inp(m, i), 1 / 60, sc.ground, sc.blocked, sc.motion));
    if (until?.(m)) break;
  }
  return evs.map((e) => e.action).filter(Boolean) as string[];
}
/** Sprint at the object from x = -12 and press Space once when this close. */
function sprintJump(sc: Sc, at = -1.6, z = 0, frames = 500) {
  const m = createMover(-12, 0, z);
  let pressed = false;
  const acts = run(m, sc, frames, (mm) => {
    const press = !pressed && mm.motion.x > at;
    if (press) pressed = true;
    return input({ dirX: 1, sprint: true, jumpPressed: press, jumpHeld: press });
  }, (mm) => mm.motion.x > 4 && mm.motion.grounded);
  return { m, acts };
}

for (const backend of ['columns', 'rapier'] as const) describe(`objects on ${backend}`, () => {
  const sc = (k: ParkourObjectKind, v: number) => sceneWith(backend, k, v);

  // what each object is for, found from its shape alone
  for (const [kind, v, moves] of [
    ['rail', 0.3, ['vault', 'kong']],
    ['lowWall', 0.3, ['vault', 'kong']],
    ['barrier', 0.5, ['vault', 'kong']],
    ['planter', 0, ['vault', 'kong', 'mantle']],
    ['pallets', 0.9, ['vault', 'kong']],
  ] as const) {
    it(`${kind}: Space at a sprint gets you over it`, () => {
      const { m, acts } = sprintJump(sc(kind, v));
      expect(acts.some((a) => (moves as readonly string[]).includes(a))).toBe(true);
      expect(m.motion.x).toBeGreaterThan(4);
    });
  }

  it('bench: the seat is a step and the backrest one more, so a runner gets over without stopping', () => {
    const { m } = sprintJump(sc('bench', 0.5));
    expect(m.motion.x).toBeGreaterThan(4);
  });

  it('plinth and dock: too deep to vault, Space walking up to them mantles on top', () => {
    for (const [kind, top] of [['plinth', 1.3], ['dock', 1.2]] as const) {
      const s = sceneWith(backend, kind, 0.1, 3);
      const m = createMover(-3, 0, 0);
      let pressed = false;
      const acts = run(m, s, 400, (mm) => {
        const press = !pressed && mm.motion.x > 0.6;
        if (press) pressed = true;
        return input({ dirX: 1, walk: true, jumpPressed: press });
      }, (mm) => mm.state === 'walk' && mm.motion.y > 1);
      expect(acts).toContain('mantle');
      expect(m.motion.y).toBeCloseTo(top, 1);
    }
  });

  it('steps: walk up three blocks without jumping', () => {
    // run along the steps' length: local x along world x
    const s = sceneWith(backend, 'steps', 0, 0, 0);
    const m = createMover(-6, 0, 0);
    run(m, s, 400, () => input({ dirX: 1 }), (mm) => mm.motion.x > 2);
    expect(m.motion.y).toBeCloseTo(1.5, 1);
  });

  it('container: run up the side and hang from the roof edge', () => {
    const { m, acts } = sprintJump(sc('container', 0), -2.6, 0, 400);
    expect(acts).toContain('wallClimb');
    expect(m.state).not.toBe('tumble');
  });

  it('high wall: sprint-jump beside it to run along it', () => {
    // wall along +x, 0.6 m to the left of the runner
    const s = sceneWith(backend, 'highWall', 0.9, 8, 0);
    const m = createMover(-6, 0, -0.55);
    let ran = false;
    const acts = run(m, s, 400, (mm, i) => {
      if (mm.state === 'wallrun') ran = true;
      return input({ dirX: 1, sprint: true, jumpPressed: i === 60, jumpHeld: i >= 60 && i < 90 });
    }, (mm) => ran && mm.motion.grounded);
    expect(acts).toContain('wallrun');
  });

  it('bar frame: slide under the low bar', () => {
    // the low bar is local x -2..0: put the runner's line through it
    const s = sceneWith(backend, 'barFrame', 0, 4, yawAlong(0, 1));
    const m = createMover(-12, 0, 1);
    const acts = run(m, s, 400, (mm) => input({ dirX: 1, sprint: true, crouch: mm.motion.x > 1.5 }), (mm) => mm.motion.x > 7);
    expect(acts).toContain('slide');
    expect(m.motion.x).toBeGreaterThan(7);
  });

  it('bollards: run between them', () => {
    const s = sceneWith(backend, 'bollards', 0.5, 0);
    // bollards along z every 1.5 m (5 of them: -3, -1.5, 0, 1.5, 3): the gap at z = 0.75 lets a body through
    const m = createMover(-6, 0, 0.75);
    run(m, s, 300, () => input({ dirX: 1 }), (mm) => mm.motion.x > 3);
    expect(m.motion.x).toBeGreaterThan(3);
    expect(Math.abs(m.motion.z - 0.75)).toBeLessThan(0.3);
  });

  it('scaffold: walk under the first deck, jump to catch its edge', () => {
    const s = sceneWith(backend, 'scaffold', 0, 3);
    // under the deck between the posts (posts at local x -2, 0, 2 → world z)
    expect(s.blocked(3, 1, 3, 1, 0)).toBe(false);
    // standing on the first deck
    expect(s.ground(3, 1, 2.1)).toBeCloseTo(2.05, 1);
    expect(s.ground(3, 1, 4.1)).toBeCloseTo(4.05, 1);
  });
});

describe('shapes', () => {
  const kinds: ParkourObjectKind[] = ['rail', 'lowWall', 'planter', 'barrier', 'bollards', 'bench', 'steps', 'plinth', 'container', 'pallets', 'dock', 'scaffold', 'highWall', 'barFrame', 'bikeRack'];
  it('every kind builds parts inside its footprint, with sane heights', () => {
    for (const k of kinds)
      for (const v of [0, 0.33, 0.66, 0.99]) {
        const s = objectShape(k, v);
        expect(s.parts.length).toBeGreaterThan(0);
        for (const p of s.parts) {
          expect(Math.abs(p.x) + p.w / 2).toBeLessThanOrEqual(s.half[0] + 0.06);
          expect(Math.abs(p.z) + p.d / 2).toBeLessThanOrEqual(s.half[1] + 0.06);
          expect(p.h).toBeGreaterThan(p.base ?? 0);
          expect(p.h).toBeLessThan(4.5);
        }
      }
  });
  it('rigid on a slope: tops level, every standing part reaches below the ground', () => {
    const slope = (x: number) => x * 0.15;
    const o: PlacedObject = { id: 0, kind: 'rail', v: 0.9, x: 0, z: 0, yaw: 0, ground: 0 };
    const parts = worldParts([o], (x) => slope(x));
    const bar = parts.find((p) => p.shape === 'box')!;
    expect(bar.top).toBeCloseTo(1.0);
    for (const p of parts.filter((q) => q.shape === 'cyl')) expect(p.bottom).toBeLessThan(slope(p.x) - 0.2);
  });
});

describe('placement on the placeholder town', () => {
  const world = createPlaceholderWorld();
  const station: WorldXZ = [0, 40];
  const zones = locateZones(world, station, [{ at: [0, 0], r: 20 }]);
  const roads = new RoadNet(world.roads);
  const inBuilding = (p: WorldXZ, c: number) => world.buildings.some((b) => {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of b.footprint) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    return p[0] > minX - c && p[0] < maxX + c && p[1] > minZ - c && p[1] < maxZ + c;
  });
  const keep: WorldXZ = [30, 30];
  const make = () => placeParkourObjects({
    world, zones, ground: () => 0, building: inBuilding, excluded: (p) => Math.hypot(p[0], p[1]) < 15, keepClear: [{ at: keep, r: 6 }],
  });
  const objs = make();

  it('six zones, each with objects', () => {
    expect(zones.map((z) => z.id).sort()).toEqual(['asema', 'aurinkomaki', 'kauppakeskus', 'koulu', 'puisto', 'teollisuus']);
    for (const z of zones) expect(objs.filter((o) => o.zone === z.id).length).toBeGreaterThan(3);
    expect(zoneAt(zones, station)?.id).toBe('asema');
  });
  it('deterministic', () => {
    expect(make()).toEqual(objs);
  });
  it('nothing on a road, in a building, in the kept-free places', () => {
    for (const o of objs) {
      const s = objectShape(o.kind, o.v);
      for (const p of worldParts([o], () => 0)) {
        const r = roads.nearest([p.x, p.z]);
        if (r) expect(r.edge).toBeGreaterThan(r.kind === 'path' ? 0.3 : 1);
        if (o.kind !== 'dock') expect(inBuilding([p.x, p.z], 1)).toBe(false);
        expect(Math.hypot(p.x, p.z)).toBeGreaterThan(15);
      }
      expect(Math.hypot(o.x - keep[0], o.z - keep[1])).toBeGreaterThan(6 + Math.hypot(...s.half) - 1e-6);
    }
  });
  it('objects keep a run between them', () => {
    for (let i = 0; i < objs.length; i++)
      for (let j = i + 1; j < objs.length; j++) {
        const a = objs[i]!, b = objs[j]!;
        const ra = Math.hypot(...objectShape(a.kind, a.v).half), rb = Math.hypot(...objectShape(b.kind, b.v).half);
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(ra + rb + 2);
      }
  });
});
