import { describe, expect, it } from 'vitest';
import { createMover, stepMover, type MoveInput } from '../movement/movementController';
import { findPath } from '../world/nav';
import { COUNTDOWN, inGate, medalFor, startRun, stepRun, townCourse, yardCourses, type Course } from './challenges';
import { Flow, FLOW, MOVE_POINTS } from './flow';
import { loadRecords, recordRun, RECORDS_KEY } from './records';
import { BoxSet, solidBlocked, solidGround } from './solids';
import { placeYard } from './yard';

const input = (over: Partial<MoveInput> = {}): MoveInput => ({
  dirX: 0, dirZ: 0, sprint: false, crouch: false, jumpHeld: false, jumpPressed: false, rollPressed: false, ...over,
});

const AT: [number, number] = [0, 0];
const set = new BoxSet();
for (const b of placeYard(() => 0, AT)) set.add(b.cx, b.cz, b.w / 2, b.d / 2, b.top, b.bottom);
const ground = solidGround(() => 0, [set]), blocked = solidBlocked([set]);
const courses = yardCourses(ground, AT);
const course = (id: string) => courses.find((c) => c.id === id)!;

describe('style points', () => {
  it('a chain multiplies, repeats score less, and it is banked when you stop', () => {
    const f = new Flow();
    f.add('vault', 0);
    f.add('vault', 0.5);
    f.add('wallrun', 1);
    expect(f.chainPoints).toBe(MOVE_POINTS.vault! + MOVE_POINTS.vault! * FLOW.repeat + MOVE_POINTS.wallrun!);
    expect(f.mult).toBeCloseTo(1 + 2 * FLOW.multStep);
    // keep moving: still the same chain
    for (let t = 1; t < 2; t += 0.1) f.step(t, 0.1, true);
    expect(f.chain.length).toBe(3);
    // stop for a moment: banked with the multiplier
    for (let t = 2; t < 3; t += 0.1) f.step(t, 0.1, false);
    expect(f.chain.length).toBe(0);
    expect(f.total).toBe(Math.round((100 + 50 + 180) * 1.5));
  });
  it('falling over loses the chain; plain jumps and rolls on flat ground score nothing', () => {
    const f = new Flow();
    f.add('kong', 0);
    f.lose(0.5);
    expect(f.total).toBe(0);
    expect(f.lastChain?.lost).toBe(true);
    expect(f.add('drop', 1)).toBe(0);
  });
});

describe('records', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
  };
  it('keeps the best time, the best style and the best medal, separately from the save', () => {
    const s = mem();
    expect(recordRun(s, 'holvikuja', 5, 300, 'pronssi').first).toBe(true);
    const r = recordRun(s, 'holvikuja', 4, 200, 'hopea');
    expect(r.bestTime).toBe(true);
    expect(r.bestStyle).toBe(false);
    expect(recordRun(s, 'holvikuja', 6, 400, null).bestStyle).toBe(true);
    expect(loadRecords(s).courses.holvikuja).toEqual({ time: 4, style: 400, medal: 'hopea' });
    expect([...s.m.keys()]).toEqual([RECORDS_KEY]);
  });
  it('unreadable records are no records', () => {
    const s = mem();
    s.setItem(RECORDS_KEY, '{nope');
    expect(loadRecords(s).courses).toEqual({});
    expect(loadRecords(null).courses).toEqual({});
  });
});

describe('courses', () => {
  it('gates on blocks are on their tops, so you have to get up there', () => {
    const p = course('portaat');
    expect(p.gates[1]!.y).toBeCloseTo(1.2, 5);
    expect(p.gates[2]!.y).toBeCloseTo(2.2, 5);
    expect(inGate(p.gates[1]!, p.gates[1]!.x, 0, p.gates[1]!.z)).toBe(false);
    expect(inGate(p.gates[1]!, p.gates[1]!.x, 1.2, p.gates[1]!.z)).toBe(true);
    // the wall run gate is in the air beside the wall
    const w = course('seinat');
    expect(w.gates[3]!.y).toBeCloseTo(1.0, 5);
    // every start is on open ground, not inside a block
    for (const c of courses) expect(ground(c.start.x, c.start.z, 50)).toBe(0);
  });

  it('countdown first, then the clock; gates only count in order', () => {
    const c = course('portaat');
    const run = startRun(c, 0);
    const g1 = c.gates[1]!;
    expect(stepRun(run, 1, g1.x, g1.y, g1.z, 0)).toEqual([]);
    expect(run.time).toBe(0);
    const ev = stepRun(run, COUNTDOWN, c.start.x, 0, c.start.z, 0);
    expect(ev[0]?.type).toBe('go');
    // standing on gate 2 before gate 1: nothing
    stepRun(run, 0.1, g1.x, g1.y, g1.z, 0);
    expect(run.next).toBe(0);
    const g0 = c.gates[0]!;
    expect(stepRun(run, 0.1, g0.x, g0.y, g0.z, 0.5)[0]).toMatchObject({ type: 'gate', index: 0 });
    // R takes you back to the last gate
    expect(run.checkpoint).toMatchObject({ x: g0.x, z: g0.z, yaw: 0.5 });
  });

  it('Holvikuja can be run by the real controller, for a medal', () => {
    const c = course('holvikuja');
    const m = createMover(c.start.x, 0, c.start.z, c.start.yaw);
    const run = startRun(c, 0);
    let finish: number | null = null, medal: string | null = null, vaults = 0;
    const walls = [-6, -1.5, 3];
    for (let i = 0; i < 60 * 15 && finish === null; i++) {
      const going = run.state === 'running';
      // press Space when the next wall is just ahead
      const near = walls.some((wz) => wz - m.motion.z > 0.9 && wz - m.motion.z < 1.6);
      const press = going && near && m.motion.grounded && m.state !== 'vault';
      const ev = stepMover(m, going ? input({ dirZ: 1, sprint: true, jumpPressed: press }) : input(), 1 / 60, ground, blocked);
      if (ev.action === 'vault' || ev.action === 'kong') {
        vaults++;
        run.flow.add(ev.action, run.time);
      }
      for (const e of stepRun(run, 1 / 60, m.motion.x, m.motion.y, m.motion.z, m.yaw)) if (e.type === 'finish') { finish = e.time; medal = e.medal; }
    }
    expect(vaults).toBe(3);
    expect(finish).not.toBeNull();
    // a clean run is a gold
    expect(medal).toBe("kulta");
    expect(finish!).toBeGreaterThan(c.medals[0] * 0.6);
    expect(medalFor(c, c.medals[2] + 1)).toBeNull();
  });

  it('the town course follows a walkable path with a gate every ~35 m and ends at the goal', () => {
    // open ground with a long wall in the way
    const wall = (p: [number, number]) => !(Math.abs(p[0] - 60) < 1 && p[1] > -80 && p[1] < 60);
    const t = townCourse(() => 0, wall, [130, -30], AT)!;
    expect(t).not.toBeNull();
    const last = t.gates[t.gates.length - 1]!;
    expect(Math.hypot(last.x - 130, last.z + 30)).toBeLessThan(0.5);
    let prev: [number, number] = [t.start.x, t.start.z];
    for (const g of t.gates) {
      const d = Math.hypot(g.x - prev[0], g.z - prev[1]);
      expect(d).toBeLessThan(45);
      // every leg is walkable
      expect(findPath(prev, [g.x, g.z], wall, { cell: 2, margin: 40 })).not.toBeNull();
      prev = [g.x, g.z];
    }
    const [gold, silver, bronze] = t.medals;
    expect(gold).toBeLessThan(silver);
    expect(silver).toBeLessThan(bronze);
    // no path, no course
    expect(townCourse(() => 0, () => false, [130, -30], AT)).toBeNull();
  });
});

/** Keeps the type import used. */
export type _C = Course;

describe('course starts', () => {
  it('are far enough apart that each ring offers one course', () => {
    const all = [...courses, townCourse(() => 0, () => true, [100, -100], AT)!];
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++)
        expect(Math.hypot(all[i]!.start.x - all[j]!.start.x, all[i]!.start.z - all[j]!.start.z)).toBeGreaterThan(5);
  });
});
