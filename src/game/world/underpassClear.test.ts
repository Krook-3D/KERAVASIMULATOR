import { describe, expect, it } from 'vitest';
import type { Crossing } from './crossings';
import { clearUnderpasses, inUnderpass, polyArea } from './underpassClear';
import type { Building } from './worldData';
import type { WorldXZ } from './projection';

// an underpass along +x at the origin, 4 m wide road, 10 m under the tracks, 20 m ramps
const C = { kind: 'under', at: [0, 0], dir: [1, 0], railDir: [0, 1], halfWidth: 2, span: 10, ramp: 20, lift: -3, road: 'path', base: 0 } as Crossing;
const box = (x0: number, z0: number, x1: number, z1: number): Building => ({ footprint: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as WorldXZ[], height: 9 });

describe('underpass clearing', () => {
  it('splits a platform roof crossing the cut into the two sides', () => {
    const { buildings, cut } = clearUnderpasses([box(-2, -40, 2, 40)], [C]);
    expect(cut).toBe(1);
    expect(buildings).toHaveLength(2);
    for (const b of buildings) {
      expect(b.height).toBe(9);
      for (const [, z] of b.footprint) expect(Math.abs(z)).toBeGreaterThanOrEqual(2.25 + 0.5 - 1e-9);
    }
    // nothing is lost outside the corridor (2 × 4 × (40 − 2.75))
    expect(buildings.reduce((a, b) => a + polyArea(b.footprint), 0)).toBeCloseTo(2 * 4 * (40 - 2.75), 6);
  });
  it('keeps the part of a long block beyond the ramp end', () => {
    const { buildings } = clearUnderpasses([box(20, -1, 60, 1)], [C]);
    expect(buildings).toHaveLength(1);
    expect(Math.min(...buildings[0]!.footprint.map((p) => p[0]))).toBeCloseTo(30, 6);
  });
  it('leaves buildings clear of the corridor untouched (same object)', () => {
    const b = box(-5, 5, 5, 15);
    const r = clearUnderpasses([b], [C]);
    expect(r.cut).toBe(0);
    expect(r.buildings[0]).toBe(b);
  });
  it('drops a small shed standing in the cut', () => {
    expect(clearUnderpasses([box(-1, -1, 1, 1)], [C]).buildings).toHaveLength(0);
  });
  it('knows the cut floor from the ground beside it', () => {
    expect(inUnderpass([C], [5, 1.5])).toBe(true);
    expect(inUnderpass([C], [5, 3])).toBe(false);
    expect(inUnderpass([C], [35, 0])).toBe(false);
  });
});
