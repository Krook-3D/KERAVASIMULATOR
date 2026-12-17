import { describe, expect, it } from 'vitest';
import { createMotion, MOTION, sampleGround, slopeSpeedFactor, stepMotion, type GroundFn } from './groundMotion';

const flat: GroundFn = () => 0;
/** A hillside rising `grade` metres per metre along +x. */
const hill = (grade: number): GroundFn => (x) => Math.max(0, x) * grade;
/** Flat, then a ledge dropping `h` metres at x = 0. */
const ledge = (h: number): GroundFn => (x) => (x < 0 ? h : 0);

/** Runs `seconds` of steady input at a fixed frame rate; returns the trace of (state, ground) per frame. */
function run(ground: GroundFn, seconds: number, fps: number, dir: [number, number], speed: number, start: [number, number] = [-5, 0], jumpAt = -1) {
  const s = createMotion(start[0], ground(start[0], start[1], 10), start[1]);
  const trace: { x: number; y: number; g: number; grounded: boolean; landed: number | null }[] = [];
  const dt = 1 / fps;
  for (let i = 0; i < seconds * fps; i++) {
    const r = stepMotion(s, { dirX: dir[0], dirZ: dir[1], speed, jump: i === jumpAt ? 5 : 0 }, dt, ground);
    trace.push({ x: s.x, y: s.y, g: ground(s.x, s.z, s.y), grounded: s.grounded, landed: r.landed });
  }
  return { s, trace };
}

describe('ground probing', () => {
  it('finds the slope and normal of a plane', () => {
    const g = sampleGround((x, z) => 0.5 * x + 0.25 * z, 3, 4, 10);
    expect(g.height).toBeCloseTo(2.5, 6);
    expect(g.grade).toBeCloseTo(Math.hypot(0.5, 0.25), 6);
    const [nx, ny, nz] = g.normal;
    expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 6);
    // normal is perpendicular to the plane's gradient directions
    expect(nx * 1 + ny * 0.5).toBeCloseTo(0, 6);
    expect(nz * 1 + ny * 0.25).toBeCloseTo(0, 6);
  });
  it('is slower uphill and a little faster downhill', () => {
    const g = sampleGround(hill(0.2), 5, 0, 10);
    expect(slopeSpeedFactor(g, 1, 0)).toBeCloseTo(0.84, 2);
    expect(slopeSpeedFactor(g, -1, 0)).toBeCloseTo(1.04, 2);
    expect(slopeSpeedFactor(g, 0, 1)).toBeCloseTo(1, 6); // across the slope: no change
  });
});

describe('walking on slopes', () => {
  it('feet stay exactly on the ground running up and down a hill (no sinking, no floating)', () => {
    for (const grade of [0.1, 0.3, 0.6]) {
      const up = run(hill(grade), 3, 60, [1, 0], 7);
      for (const f of up.trace) {
        expect(f.grounded).toBe(true);
        expect(Math.abs(f.y - f.g)).toBeLessThan(1e-9);
      }
      const down = run(hill(grade), 3, 60, [-1, 0], 7, [25, 0]);
      for (const f of down.trace) {
        expect(f.grounded).toBe(true);
        expect(Math.abs(f.y - f.g)).toBeLessThan(1e-9);
      }
    }
  });
  it('speed changes smoothly with the slope, never jumps', () => {
    const { trace } = run(hill(0.3), 3, 60, [1, 0], 7);
    let last = 0;
    for (let i = 1; i < trace.length; i++) {
      const v = (trace[i]!.x - trace[i - 1]!.x) * 60;
      if (i > 1) expect(Math.abs(v - last)).toBeLessThan(2.0);
      last = v;
    }
    // on the hill: 7 m/s × (1 − 0.8 × 0.3) = 5.3 m/s
    expect(last).toBeCloseTo(7 * (1 - MOTION.uphillLoss * 0.3), 1);
  });
  it('climbs a kerb, is stopped by a wall of ground, and by a slope too steep to walk', () => {
    const kerb: GroundFn = (x) => (x > 0 ? 0.15 : 0);
    expect(run(kerb, 1.5, 60, [1, 0], 7).s.x).toBeGreaterThan(4);
    const wall: GroundFn = (x) => (x > 0 ? 1.2 : 0);
    expect(run(wall, 1.5, 60, [1, 0], 7).s.x).toBeLessThan(0.01);
    const cliff = hill(2.5);
    expect(run(cliff, 1.5, 60, [1, 0], 7).s.x).toBeLessThan(0.25);
  });
  it('is the same at 30, 60 and 144 frames per second', () => {
    const at = (fps: number) => run(hill(0.25), 2, fps, [0.8, 0.6], 7).s;
    const a = at(30), b = at(60), c = at(144);
    expect(Math.abs(a.x - b.x)).toBeLessThan(0.05);
    expect(Math.abs(c.x - b.x)).toBeLessThan(0.05);
    expect(Math.abs(a.y - b.y)).toBeLessThan(0.05);
  });
});

describe('ledges, jumps and landings', () => {
  it('walking off a ledge is a fall that keeps the walking speed and lands on the ground below', () => {
    const { trace, s } = run(ledge(3), 2, 60, [1, 0], 6, [-2, 0]);
    const airborne = trace.filter((f) => !f.grounded);
    expect(airborne.length).toBeGreaterThan(10);
    const land = trace.find((f) => f.landed !== null)!;
    // fell 3 m: lands at about sqrt(2 g h)
    expect(land.landed!).toBeCloseTo(Math.sqrt(2 * MOTION.gravity * 3), 0);
    expect(s.grounded).toBe(true);
    expect(s.y).toBe(0);
    // it moved forward while falling
    expect(land.x).toBeGreaterThan(1.5);
  });
  it('a gentle downhill is followed, not jumped off', () => {
    const { trace } = run((x) => -0.4 * Math.max(0, x), 2, 60, [1, 0], 7);
    expect(trace.every((f) => f.grounded)).toBe(true);
  });
  it('a jump on a slope lands back on the slope, at the slope\'s height there', () => {
    const g = hill(0.3);
    const { trace } = run(g, 2, 60, [1, 0], 6, [2, 0], 10);
    const land = trace.findIndex((f, i) => i > 10 && f.landed !== null);
    expect(land).toBeGreaterThan(10);
    const f = trace[land]!;
    expect(f.y).toBeCloseTo(g(f.x, 0, 0), 6);
    // a real ballistic flight: it rose v²/2g above where it took off (not a hop drawn on top of the slope)
    const takeoff = trace[9]!.y;
    const peak = Math.max(...trace.slice(10, land).map((t) => t.y));
    expect(peak - takeoff).toBeCloseTo((5 * 5) / (2 * MOTION.gravity), 1);
    expect(Math.min(...trace.slice(10, land).map((t) => t.y - t.g))).toBeGreaterThanOrEqual(0);
  });
  it('a standing jump on flat ground lasts 2 v / g', () => {
    const { trace } = run(flat, 1.5, 120, [0, 0], 0, [0, 0], 0);
    const land = trace.findIndex((f) => f.landed !== null);
    expect((land + 1) / 120).toBeCloseTo((2 * 5) / MOTION.gravity, 1);
  });
  it('a wall stops you in the air and takes your speed away', () => {
    const s = createMotion(0, 0, 0);
    stepMotion(s, { dirX: 1, dirZ: 0, speed: 6, jump: 5 }, 1 / 60, flat, (x) => x > 0.5);
    for (let i = 0; i < 20; i++) stepMotion(s, { dirX: 0, dirZ: 0, speed: 0 }, 1 / 60, flat, (x) => x > 0.5);
    expect(s.x).toBeLessThanOrEqual(0.5);
    expect(s.vx).toBe(0);
  });
});
