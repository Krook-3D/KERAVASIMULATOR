import { describe, expect, it } from 'vitest';
import { SECONDARY, SecondaryMotion, type SecondaryInput } from './secondaryMotion';
import { createMover, PARKOUR, speedOf, stepMover, type MoveInput } from '../movement/movementController';
import { BoxSet, solidBlocked, solidGround } from '../parkour/solids';

const base: SecondaryInput = { vx: 0, vz: 0, yaw: 0, grounded: true };
function run(s: SecondaryMotion, secs: number, f: (t: number) => Partial<SecondaryInput>, dt = 1 / 60) {
  const trace: ReturnType<SecondaryMotion['update']>[] = [];
  for (let t = 0; t < secs; t += dt) trace.push({ ...s.update(dt, { ...base, ...f(t) }) });
  return trace;
}

describe('secondary motion', () => {
  it('at rest everything is zero', () => {
    const s = new SecondaryMotion();
    const o = run(s, 1, () => ({})).at(-1)!;
    for (const v of Object.values(o)) expect(Math.abs(v)).toBeLessThan(1e-9);
  });
  it('leans into a left turn, then straightens', () => {
    const s = new SecondaryMotion();
    // running +z at 7 m/s, curving left (towards +x) on a 10 m radius
    const w = 0.7;
    const turning = run(s, 1.5, (t) => ({ vx: 7 * Math.sin(w * t), vz: 7 * Math.cos(w * t), yaw: w * t }));
    const lean = turning.at(-1)!.torsoRoll;
    expect(lean).toBeGreaterThan(0.05);
    expect(lean).toBeLessThanOrEqual(SECONDARY.maxLean + 1e-9);
    // the head keeps the eyes level
    expect(turning.at(-1)!.headRoll).toBeCloseTo(-lean * SECONDARY.headHold, 6);
    const v = turning.length / 60;
    const after = run(s, 1.5, () => ({ vx: 7 * Math.sin(w * v), vz: 7 * Math.cos(w * v), yaw: w * v }));
    expect(Math.abs(after.at(-1)!.torsoRoll)).toBeLessThan(0.01);
  });
  it('a landing folds the chest forward and throws the arms, harder for a harder landing, then settles', () => {
    const peak = (speed: number) => {
      const s = new SecondaryMotion();
      const tr = run(s, 2, (t) => ({ landed: t === 0 ? speed : null }));
      return { pitch: Math.max(...tr.map((o) => o.torsoPitch)), arms: Math.max(...tr.map((o) => o.armOut)), end: tr.at(-1)! };
    };
    const soft = peak(3), hard = peak(9);
    expect(soft.pitch).toBeGreaterThan(0.02);
    expect(hard.pitch).toBeGreaterThan(soft.pitch);
    expect(hard.arms).toBeGreaterThan(soft.arms);
    expect(hard.pitch).toBeLessThanOrEqual(0.45);
    expect(Math.abs(hard.end.torsoPitch)).toBeLessThan(0.01);
  });
  it('a bump jolts the chest back', () => {
    const s = new SecondaryMotion();
    const tr = run(s, 1, (t) => ({ bump: t === 0 ? 7 : 0 }));
    expect(Math.min(...tr.map((o) => o.torsoPitch))).toBeLessThan(-0.05);
  });
  it('on a narrow top the arms go out and the body sways', () => {
    const s = new SecondaryMotion();
    const tr = run(s, 3, () => ({ narrow: 1, vz: 2 }));
    const late = tr.slice(-90);
    expect(Math.min(...late.map((o) => o.armOut))).toBeGreaterThan(SECONDARY.balanceArms * 0.7);
    const rolls = late.map((o) => o.torsoRoll);
    expect(Math.max(...rolls) - Math.min(...rolls)).toBeGreaterThan(0.05);
  });
  it('authored moves switch it off; dt 0 and long frames stay finite and bounded', () => {
    const s = new SecondaryMotion();
    run(s, 0.2, () => ({ landed: 9 }));
    const o = s.update(1 / 60, { ...base, posed: true });
    expect(o.torsoPitch).toBe(0);
    expect(o.armOut).toBe(0);
    s.update(0, base);
    for (let i = 0; i < 50; i++) {
      const q = s.update(0.2, { ...base, vx: (i % 2) * 30, landed: i % 7 === 0 ? 20 : null, bump: i % 5 === 0 ? 20 : 0, narrow: 1 });
      for (const v of Object.values(q)) {
        expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(v)).toBeLessThanOrEqual(1.6);
      }
    }
  });
});

describe('balancing on a narrow top', () => {
  const input = (over: Partial<MoveInput> = {}): MoveInput => ({ dirX: 0, dirZ: 0, sprint: false, crouch: false, jumpHeld: false, jumpPressed: false, rollPressed: false, ...over });
  const along = (width: number) => {
    // a wall top 1 m high, 30 m long along x
    const b = new BoxSet().add(0, 0, 15, width / 2, 1);
    const ground = solidGround(() => 0, [b]), blocked = solidBlocked([b]);
    const m = createMover(-12, 1, 0, Math.PI / 2);
    let top = 0;
    for (let i = 0; i < 180; i++) {
      stepMover(m, input({ dirX: 1, sprint: true }), 1 / 60, ground, blocked);
      top = Math.max(top, speedOf(m));
    }
    return { m, top };
  };
  it('a wall coping: careful steps, arms-out flag, still on top', () => {
    const { m, top } = along(0.45);
    expect(m.narrow).toBeGreaterThan(0.9);
    expect(top).toBeLessThanOrEqual(PARKOUR.balanceSpeed + 0.05);
    expect(m.motion.y).toBeCloseTo(1, 5);
    expect(Math.abs(m.motion.z)).toBeLessThan(0.05);
  });
  it('a wide top is plain ground: full sprint', () => {
    const { m, top } = along(3);
    expect(m.narrow).toBeLessThan(0.05);
    expect(top).toBeGreaterThan(PARKOUR.sprint - 0.5);
  });
});
