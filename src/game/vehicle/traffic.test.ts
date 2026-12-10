import { describe, expect, it } from 'vitest';
import { buildLanes, chaseTick, clearDistance, ESCAPE_HOLD, lanePoint, spawnCar, stepTraffic, stopChance } from './traffic';
import type { Road } from '../world/worldData';

const road = (points: [number, number][], kind: Road['kind'] = 'street'): Road => ({ kind, points } as Road);

describe('street traffic', () => {
  // an L: east along z=0, then south along x=100
  const lanes = buildLanes([road([[0, 0], [100, 0]]), road([[100, 0], [100, 120]]), road([[0, 50], [30, 50]], 'path')]);

  it('builds lanes from streets only and links ends that meet', () => {
    expect(lanes).toHaveLength(2);
    expect(lanes[0]!.length).toBeCloseTo(100);
    expect(lanes[0]!.links[1]).toContainEqual([1, 0]);
    expect(lanes[1]!.links[0]).toContainEqual([0, 1]);
  });

  it('splits a lane where the road is cut', () => {
    const cut = buildLanes([road([[0, 0], [200, 0]])], (p) => p[0] > 90 && p[0] < 110);
    expect(cut).toHaveLength(2);
  });

  it('keeps cars on the right of travel', () => {
    // heading east (+x), with +z south: right is +z
    const p = lanePoint(lanes[0]!, 50, 1, 2);
    expect(p.z).toBeCloseTo(2);
    const back = lanePoint(lanes[0]!, 50, -1, 2);
    expect(back.z).toBeCloseTo(-2);
  });

  it('drives along a lane and turns onto the connecting street', () => {
    let c = spawnCar(lanes, 1, false, () => 0)!;
    c = { ...c, lane: 0, s: 95, dir: 1, speed: 10 };
    c = stepTraffic(c, lanes, 1, 18, () => 0);
    expect(c.lane).toBe(1);
    expect(c.dir).toBe(1);
  });

  it('splits roads at shared junction nodes, so a T-junction in mid-street links up', () => {
    const t = buildLanes([road([[0, 0], [50, 0], [100, 0]]), road([[50, 0], [50, 80]])]);
    expect(t).toHaveLength(3);
    const stem = t.findIndex((l) => l.points[l.points.length - 1]![1] === 80);
    expect(t[stem]!.links[0].length).toBe(2);
  });

  it('never turns straight back at a junction while another way goes on', () => {
    const t = buildLanes([road([[0, 0], [50, 0]]), road([[50, 0], [100, 0]]), road([[50, 0], [50, 80]])]);
    for (const r of [0, 0.3, 0.6, 0.99]) {
      let c = spawnCar(t, 1, false, () => 0)!;
      c = { ...c, lane: 0, s: 49, dir: 1, speed: 10 };
      c = stepTraffic(c, t, 0.3, 18, () => r);
      expect(c.lane).not.toBe(0);
    }
  });

  it('glides through a lane change instead of jumping', () => {
    let c = spawnCar(lanes, 1, false, () => 0)!;
    c = { ...c, lane: 0, s: 99.9, dir: 1, speed: 10, ...lanePoint(lanes[0]!, 99.9, 1, lanes[0]!.width * 0.22) };
    const n = stepTraffic(c, lanes, 0.1, 18, () => 0);
    expect(Math.hypot(n.x - c.x, n.z - c.z)).toBeLessThan(1.6);
  });

  it('brakes for whatever is in front', () => {
    expect(clearDistance(0, 0, Math.PI / 2, [{ x: 8, z: 0.5 }])).toBeCloseTo(5.8);
    expect(clearDistance(0, 0, Math.PI / 2, [{ x: 8, z: 5 }])).toBe(18);
    expect(clearDistance(0, 0, Math.PI / 2, [{ x: -8, z: 0 }])).toBe(18);
    const c = { ...spawnCar(lanes, 1, false, () => 0.5)!, speed: 8 };
    expect(stepTraffic(c, lanes, 0.5, 3, () => 0.5).speed).toBeLessThan(8);
  });
});

describe('police on the road', () => {
  it('stops you more often with drugs or a stolen car', () => {
    expect(stopChance(0, false)).toBeCloseTo(0.05);
    expect(stopChance(10, false)).toBeGreaterThan(stopChance(2, false));
    expect(stopChance(0, true)).toBeGreaterThan(stopChance(0, false));
    expect(stopChance(100, true, -100)).toBeLessThanOrEqual(0.85);
  });

  it('a chase is won by staying away long enough', () => {
    let f = 0;
    for (let t = 0; t < ESCAPE_HOLD - 1; t++) f = chaseTick(f, 200, 1).farFor;
    expect(chaseTick(f, 200, 0.5).escaped).toBe(false);
    expect(chaseTick(f, 200, 1).escaped).toBe(true);
    expect(chaseTick(f, 20, 1).farFor).toBeLessThan(f);
  });
});
