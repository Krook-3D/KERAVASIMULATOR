import { describe, expect, it } from 'vitest';
import { createMover, stepMover, type MoveInput } from '../movement/movementController';
import { PK } from './moves';
import { BoxSet, solidBlocked, solidGround } from './solids';
import { inYard, placeYard, YARD_BLOCKS } from './yard';

const input = (over: Partial<MoveInput> = {}): MoveInput => ({
  dirX: 0, dirZ: 0, sprint: false, crouch: false, jumpHeld: false, jumpPressed: false, rollPressed: false, ...over,
});

describe('parkour yard', () => {
  const blocks = placeYard(() => 0, [0, 0]);
  const set = new BoxSet();
  for (const b of blocks) set.add(b.cx, b.cz, b.w / 2, b.d / 2, b.top, b.bottom);
  const ground = solidGround(() => 0, [set]), blocked = solidBlocked([set]);

  it('every block is inside the yard and none overlap', () => {
    for (const b of blocks) {
      expect(inYard([b.cx - b.w / 2, b.cz - b.d / 2], 0, [0, 0])).toBe(true);
      expect(inYard([b.cx + b.w / 2, b.cz + b.d / 2], 0, [0, 0])).toBe(true);
    }
    for (let i = 0; i < blocks.length; i++)
      for (let j = i + 1; j < blocks.length; j++) {
        const a = blocks[i]!, b = blocks[j]!;
        const apart = Math.abs(a.cx - b.cx) >= (a.w + b.w) / 2 - 1e-6 || Math.abs(a.cz - b.cz) >= (a.d + b.d) / 2 - 1e-6;
        // the staircase blocks touch on purpose; the bar sits on its posts
        if (!apart) expect([a.id, b.id].sort().join()).toMatch(/step1,step2|bar,post/);
      }
  });
  it('the obstacle heights fit the moves they are for', () => {
    const h = (id: string) => YARD_BLOCKS.find((b) => b.id === id)!.h;
    for (const id of ['vault1', 'vault2', 'vault3', 'kong', 'step1']) expect(h(id)).toBeGreaterThan(PK.lowMin);
    for (const id of ['vault1', 'vault2', 'vault3', 'kong', 'step1']) expect(h(id)).toBeLessThanOrEqual(PK.lowMax);
    expect(h('climb')).toBeGreaterThan(PK.lowMax);
    expect(h('climb')).toBeLessThanOrEqual(PK.climbMax);
    expect(h('ledge')).toBeGreaterThan(PK.climbMax);
    expect(h('runup')).toBeLessThanOrEqual(PK.wallClimbMax);
  });
  it('the vault lane can be run through with three vaults', () => {
    const m = createMover(-10, 0, -10);
    const acts: string[] = [];
    for (let i = 0; i < 400 && m.motion.z < 5; i++) {
      // press Space a step before each wall
      const near = [-6, -1.5, 3].some((z) => z - m.motion.z > 0.9 && z - m.motion.z < 1.6);
      const ev = stepMover(m, input({ dirZ: 1, sprint: true, jumpPressed: near && m.motion.grounded && m.state !== 'vault' }), 1 / 60, ground, blocked);
      if (ev.action) acts.push(ev.action);
    }
    expect(acts.filter((a) => a === 'vault').length).toBe(3);
    expect(m.motion.z).toBeGreaterThan(5);
  });
  it('the staircase climbs to the top block in two mantles', () => {
    const m = createMover(-3.5, 0, -3.5);
    const acts: string[] = [];
    for (let i = 0; i < 600 && !(m.motion.y > 2.1 && m.motion.grounded); i++) {
      const ev = stepMover(m, input({ dirZ: 1, walk: true, jumpPressed: i % 20 === 0 }), 1 / 60, ground, blocked);
      if (ev.action) acts.push(ev.action);
    }
    expect(acts.filter((a) => a === "mantle").length, acts.join()).toBe(2);
    expect(m.motion.y).toBeCloseTo(2.2, 6);
  });
});
