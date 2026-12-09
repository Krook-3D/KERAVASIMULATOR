import { describe, expect, it } from 'vitest';
import { JUMP, rollSpin, stepJump } from './movement';

describe('jump and roll', () => {
  it('a jump goes up about 0.8 m and lands after about 0.6 s', () => {
    let y = 0.001, vy = JUMP.speed, t = 0, top = 0, landed = false;
    while (!landed && t < 3) {
      const j = stepJump(y, vy, 1 / 60);
      ({ y, vy, landed } = j);
      top = Math.max(top, y);
      t += 1 / 60;
    }
    expect(landed).toBe(true);
    expect(top).toBeGreaterThan(0.7);
    expect(top).toBeLessThan(0.9);
    expect(t).toBeGreaterThan(0.55);
    expect(t).toBeLessThan(0.7);
    expect(y).toBe(0);
  });

  it('a roll turns the body once, eased', () => {
    expect(rollSpin(0)).toBe(0);
    expect(rollSpin(1)).toBeCloseTo(Math.PI * 2);
    expect(rollSpin(0.5)).toBeCloseTo(Math.PI);
    expect(rollSpin(2)).toBeCloseTo(Math.PI * 2);
    expect(rollSpin(0.1)).toBeLessThan(Math.PI * 0.2);
  });
});
