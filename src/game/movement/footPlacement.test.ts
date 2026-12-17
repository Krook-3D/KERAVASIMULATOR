import { describe, expect, it } from 'vitest';
import { ankleFrom, footPlacement, LEG, legIK } from './footPlacement';

describe('leg IK', () => {
  it('round-trips forward kinematics for poses a runner uses', () => {
    for (const [t, k] of [[0, 0.15], [-0.6, 0.4], [0.5, 1.2], [-0.2, 0.9]] as const) {
      const a = ankleFrom(t, k);
      const ik = legIK(a.fwd, a.down);
      const b = ankleFrom(ik.thighX, ik.shinX);
      expect(b.fwd).toBeCloseTo(a.fwd, 6);
      expect(b.down).toBeCloseTo(a.down, 6);
      // the knee bends forward, as a person's does
      expect(ik.shinX).toBeGreaterThanOrEqual(0);
    }
  });
  it('clamps targets out of reach to a straight leg pointing at them', () => {
    const ik = legIK(0, 2);
    expect(ik.shinX).toBeLessThan(0.05);
    expect(ankleFrom(ik.thighX, ik.shinX).down).toBeCloseTo(LEG.thigh + LEG.shin, 3);
  });
});

describe('foot placement', () => {
  const stand = { thighX: 0.02, shinX: 0.04, footX: 0 };
  it('leaves the animated pose alone on flat ground', () => {
    const p = footPlacement([stand, stand], [0, 0], 0);
    expect(p.pelvisDrop).toBe(0);
    expect(p.legs[0]).toEqual(stand);
  });
  it('on a step, lowers the hips for the low foot and bends the knee of the high one', () => {
    const p = footPlacement([stand, stand], [0.12, -0.08], 0);
    expect(p.pelvisDrop).toBeCloseTo(0.08, 6);
    const hip = 0.915;
    const ankle = (l: { thighX: number; shinX: number }) => hip - p.pelvisDrop - ankleFrom(l.thighX, l.shinX).down;
    const flat = hip - ankleFrom(stand.thighX, stand.shinX).down;
    // each ankle ends up where its ground is
    expect(ankle(p.legs[0]!)).toBeCloseTo(flat + 0.12, 4);
    expect(ankle(p.legs[1]!)).toBeCloseTo(flat - 0.08, 4);
    // feet stay level in the world (foot pitch compensates the leg)
    for (const l of p.legs) expect(l.thighX + l.shinX + l.footX).toBeCloseTo(stand.thighX + stand.shinX + stand.footX, 6);
  });
  it('pitches the feet toes-up on an uphill slope', () => {
    const p = footPlacement([stand, stand], [0.03, -0.03], 0.25);
    for (const l of p.legs) expect(l.thighX + l.shinX + l.footX).toBeCloseTo(stand.thighX + stand.shinX - Math.atan(0.25), 6);
  });
  it('never drops the hips further than the limit', () => {
    expect(footPlacement([stand, stand], [0, -1], 0).pelvisDrop).toBe(0.3);
  });
  it('crouching lowers the hips and bends the knees with the feet staying on the ground', () => {
    const p = footPlacement([stand, stand], [0, 0], 0, 1, 0.3, 0.25);
    expect(p.pelvisDrop).toBeCloseTo(0.25, 6);
    const hip = 0.915;
    const flat = hip - ankleFrom(stand.thighX, stand.shinX).down;
    for (const l of p.legs) {
      expect(hip - p.pelvisDrop - ankleFrom(l.thighX, l.shinX).down).toBeCloseTo(flat, 4);
      expect(l.shinX).toBeGreaterThan(0.8);
    }
  });
});
