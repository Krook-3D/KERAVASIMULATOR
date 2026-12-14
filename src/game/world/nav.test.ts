import { describe, expect, it } from 'vitest';
import { alongPath, findPath, lineClear, pathLength, repairRoute, type Passable } from './nav';
import type { WorldXZ } from './projection';
import { populate } from '../npc/population';
import type { WorldData } from './worldData';

/** A 4 m thick wall from z = -20 to z = 20 at x ≈ 0, open beyond |z| > 20. */
const wall: Passable = ([x, z]) => !(Math.abs(x) < 2 && Math.abs(z) < 20);

describe('findPath', () => {
  it('goes straight when nothing is in the way', () => {
    expect(findPath([-10, 30], [10, 30], wall)).toEqual([[-10, 30], [10, 30]]);
  });

  it('walks round a wall instead of through it', () => {
    const p = findPath([-10, 0], [10, 0], wall)!;
    expect(p).not.toBeNull();
    for (let i = 1; i < p.length; i++) expect(lineClear(p[i - 1]!, p[i]!, wall)).toBe(true);
    expect(pathLength(p)).toBeGreaterThan(40); // has to go past an end of the wall
    expect(p.length).toBeLessThan(8); // string-pulled into a few legs
  });

  it('gives up when the goal is walled in', () => {
    const box: Passable = ([x, z]) => !(Math.abs(x - 20) < 8 && Math.abs(z) < 8 && (Math.abs(x - 20) > 5 || Math.abs(z) > 5));
    expect(findPath([0, 0], [20, 0], box, { margin: 15 })).toBeNull();
  });

  it('respects steps that are blocked between two free points (walls, climbs)', () => {
    const side = (x: number) => (x < 0 ? 0 : 1);
    const cliff: Passable = (to, from) => !from || side(to[0]) === side(from[0]) || Math.abs(to[1]) > 10;
    const p = findPath([-5, 0], [5, 0], cliff)!;
    expect(p.some(([, z]) => Math.abs(z) > 10)).toBe(true);
  });
});

describe('repairRoute', () => {
  it('detours a pavement route round a building corner', () => {
    const corner: Passable = ([x, z]) => !(Math.abs(x) < 4 && z > -6 && z < 3);
    const r = repairRoute([[-30, 0], [30, 0]], corner)!;
    expect(r[0]).toEqual([-30, 0]);
    expect(r[r.length - 1]).toEqual([30, 0]);
    expect(r.length).toBeGreaterThan(2);
    for (let i = 1; i < r.length; i++) expect(lineClear(r[i - 1]!, r[i]!, corner)).toBe(true);
  });

  it('keeps the longest walkable piece when there is no way round', () => {
    const river: Passable = ([x]) => Math.abs(x) > 3;
    const r = repairRoute([[-60, 0], [-10, 0], [10, 0], [40, 0]], river)!;
    expect(r).toEqual([[-60, 0], [-10, 0]]);
    expect(repairRoute([[-20, 0], [-10, 0], [10, 0], [20, 0]], river)).toBeNull();
  });
});

describe('alongPath', () => {
  it('walks the legs and stops at the end', () => {
    const p: WorldXZ[] = [[0, 0], [10, 0], [10, 10]];
    expect(alongPath(p, 5).p).toEqual([5, 0]);
    expect(alongPath(p, 15).p).toEqual([10, 5]);
    expect(alongPath(p, 99)).toMatchObject({ p: [10, 10], done: true });
  });
});

describe('town walkers', () => {
  it('never walk through a building on their route', () => {
    const house = ([x, z]: WorldXZ) => x > 40 && x < 60 && z > -6 && z < 3;
    const world = {
      source: 'placeholder', radius: 300, buildings: [], water: [], parks: [], forests: [], landmarks: [],
      roads: Array.from({ length: 6 }, (_, i) => ({ kind: 'street', points: [[0, i * 30], [50, i * 30 - 1], [100, i * 30]] })),
    } as unknown as WorldData;
    const passable: Passable = (p) => !house(p);
    const npcs = populate(world, () => true, [], passable).filter((n) => n.route);
    expect(npcs.length).toBeGreaterThan(0);
    for (const n of npcs) for (let i = 1; i < n.route!.length; i++) expect(lineClear(n.route![i - 1]!, n.route![i]!, passable)).toBe(true);
  });
});
