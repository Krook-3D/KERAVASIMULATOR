import { describe, expect, it } from 'vitest';
import { CROUCH_DEPTH, gaitFor, landingDip, stepRate } from './gait';
import { PARKOUR } from './movementController';

describe('gait', () => {
  it('steps faster and longer the faster you go', () => {
    const w = gaitFor('walk', PARKOUR.walk), j = gaitFor('jog', PARKOUR.jog), s = gaitFor('sprint', PARKOUR.sprint);
    expect(w.cadence).toBeLessThan(j.cadence);
    expect(j.cadence).toBeLessThan(s.cadence);
    expect(w.stride).toBeLessThan(j.stride);
    expect(j.stride).toBeLessThan(s.stride);
    // step length (m) grows too: speed / steps per second
    const len = (v: number) => v / stepRate(v);
    expect(len(PARKOUR.walk)).toBeGreaterThan(0.8);
    expect(len(PARKOUR.walk)).toBeLessThan(len(PARKOUR.jog));
    expect(len(PARKOUR.sprint)).toBeLessThan(2.4);
  });
  it('leans into a sprint, back in a skid, and crouches low', () => {
    expect(gaitFor('sprint', PARKOUR.sprint).lean).toBeGreaterThan(gaitFor('jog', PARKOUR.jog).lean);
    expect(gaitFor('skid', 6).lean).toBeLessThan(0);
    expect(gaitFor('crouch', 1).crouch).toBe(CROUCH_DEPTH);
    expect(gaitFor('idle', 0).stride).toBe(0);
  });
  it('a landing dips and comes back up, deeper for harder landings', () => {
    expect(landingDip(-0.1, 10)).toBe(0);
    expect(landingDip(0.07, 3)).toBeLessThan(landingDip(0.07, 9));
    expect(landingDip(0.07, 9)).toBeGreaterThan(0.15);
    expect(landingDip(0.4, 9)).toBe(0);
    expect(landingDip(0.4, 9, 0.3)).toBeGreaterThan(0);
    expect(landingDip(0.05, 1.5)).toBe(0);
    // smooth: no jumps between frames
    let last = 0;
    for (let t = 0; t < 0.5; t += 1 / 240) {
      const d = landingDip(t, 12);
      expect(Math.abs(d - last)).toBeLessThan(0.03);
      last = d;
    }
  });
});
