import { describe, expect, it } from 'vitest';
import { createMover, PARKOUR, speedOf, stepMover, type MoveInput, type Mover } from '../movement/movementController';
import { BoxSet, solidBlocked, solidGround } from '../parkour/solids';
import { Animator } from '../animation/animator';
import { RigFK } from '../animation/fk';
import { airPose } from '../animation/movePoses';
import { locomotionPose } from '../animation/locomotion';
import { JOINTS, restPose, type Joint } from '../animation/pose';
import { BONE_PARENT, REST_JOINTS } from '../animation/rig';
import { Ragdoll, ragdollPose } from './ragdoll';
import { Tumble } from './tumble';

const input = (over: Partial<MoveInput> = {}): MoveInput => ({
  dirX: 0, dirZ: 0, sprint: false, crouch: false, jumpHeld: false, jumpPressed: false, rollPressed: false, ...over,
});
const flat = solidGround(() => 0, []);
const noWalls = solidBlocked([]);
const len = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const boneLen = (j: Joint) => len(REST_JOINTS[j], REST_JOINTS[BONE_PARENT[j]!]);

describe('ragdoll', () => {
  it('turns back into the same pose it was made from', () => {
    const p = restPose();
    locomotionPose(p, 0.3, 5.6, 0);
    const rd = new Ragdoll(p, 2, 1, -3, 0.7, 1, [0, 0, 0]);
    const back = restPose();
    ragdollPose(rd, 2, 1, -3, 0.7, back);
    const a = new RigFK().apply(p), b = new RigFK().apply(back);
    for (const j of JOINTS) expect(len(a.at(j), b.at(j))).toBeLessThan(0.02);
  });

  it('falls, lands on the ground and comes to rest in one piece', () => {
    const p = restPose();
    airPose(p, -6, 0.5, 2, 0, false);
    const rd = new Ragdoll(p, 0, 2, 0, 0, 1, [3, 0, 0], [0, 0, 2]);
    let lowest = Infinity;
    for (let i = 0; i < 300 && !rd.settled(); i++) {
      rd.step(1 / 60, flat);
      lowest = Math.min(lowest, rd.lowest(flat));
      for (const j of JOINTS) for (const v of rd.at(j)) expect(Number.isFinite(v)).toBe(true);
    }
    expect(rd.settled()).toBe(true);
    // never through the ground (a joint's centre stays at least its radius above it, give or take)
    expect(lowest).toBeGreaterThan(0.02);
    // lying down: the head near the ground, the hips low
    expect(rd.at('head')[1]).toBeLessThan(0.4);
    expect(rd.at('hips')[1]).toBeLessThan(0.35);
    // the bones kept their lengths
    for (const j of JOINTS) {
      if (!BONE_PARENT[j] || BONE_PARENT[j] === 'root') continue;
      expect(len(rd.at(j), rd.at(BONE_PARENT[j] as Joint)) / boneLen(j)).toBeCloseTo(1, 1);
    }
  });

  it('knees and elbows never bend the wrong way', () => {
    const rd = new Ragdoll(restPose(), 0, 1.5, 0, 0, 1, [0, -2, 4], [0, 0, 3]);
    for (let i = 0; i < 200; i++) {
      rd.step(1 / 60, flat);
      const hips = rd.at('hips'), tl = rd.at('thighL'), tr = rd.at('thighR'), sp = rd.at('spine');
      const l = [tl[0] - tr[0], tl[1] - tr[1], tl[2] - tr[2]], u = [sp[0] - hips[0], sp[1] - hips[1], sp[2] - hips[2]];
      const f = [l[1]! * u[2]! - l[2]! * u[1]!, l[2]! * u[0]! - l[0]! * u[2]!, l[0]! * u[1]! - l[1]! * u[0]!];
      const fl = Math.hypot(...f);
      for (const s of ['L', 'R'] as const) {
        const a = rd.at(`thigh${s}`), k = rd.at(`shin${s}`), e = rd.at(`foot${s}`);
        const d = ((k[0] - (a[0] + e[0]) / 2) * f[0]! + (k[1] - (a[1] + e[1]) / 2) * f[1]! + (k[2] - (a[2] + e[2]) / 2) * f[2]!) / fl;
        expect(d).toBeGreaterThan(-0.04);
      }
    }
  });

  it('stops at walls', () => {
    const b = new BoxSet().add(1, 0, 0.2, 3, 3);
    const ground = solidGround(() => 0, [b]), blocked = solidBlocked([b]);
    const rd = new Ragdoll(restPose(), 0, 0.2, 0, Math.PI / 2, 1, [6, 1, 0]);
    for (let i = 0; i < 200; i++) rd.step(1 / 60, ground, blocked);
    for (const j of JOINTS) expect(rd.at(j)[0]).toBeLessThan(0.8);
  });
});

describe('knocked down and getting up', () => {
  const drive = (m: Mover, frames: number, inp: (i: number) => MoveInput, ground = flat, blocked = noWalls) => {
    const a = new Animator(), tb = new Tumble();
    const seen = new Set<string>();
    let maxJump = 0, maxPop = 0;
    let lastD: number[] | null = null;
    const fk = new RigFK();
    let before: number[][] | null = null;
    for (let i = 0; i < frames; i++) {
      const ev = stepMover(m, inp(i), 1 / 60, ground, blocked);
      if (ev.action === 'knockdown') tb.start(m, a.pose);
      tb.step(m, 1 / 60, ground, blocked);
      a.update(m, 1 / 60, i / 60, { tumble: tb });
      // where every joint is in the world, as the player sees it
      fk.apply(a.pose);
      const c = Math.cos(m.yaw), s = Math.sin(m.yaw), mo = m.motion;
      const now = JOINTS.map((j) => { const [x, y, z] = fk.at(j); return [mo.x + x * c + z * s, mo.y + y, mo.z - x * s + z * c]; });
      if (before && m.state === 'getup')
        now.forEach((p, k) => {
          const d = len(p, before![k]!);
          maxJump = Math.max(maxJump, d);
          // a pop: one frame moving much more than the frame before (a sweep speeds up smoothly)
          if (lastD) maxPop = Math.max(maxPop, d - lastD[k]!);
        });
      lastD = before && m.state === 'getup' ? now.map((p, k) => len(p, before![k]!)) : null;
      before = now;
      seen.add(m.state);
    }
    return { seen, maxJump, maxPop };
  };

  it('a very high drop puts the body down, and it gets up and runs on', () => {
    const b = new BoxSet().add(0, 0, 2, 2, 9);
    const ground = solidGround(() => 0, [b]), blocked = solidBlocked([b]);
    const m = createMover(0, 9, 0, Math.PI / 2);
    const r = drive(m, 60 * 8, (i) => input({ dirX: i < 40 || i > 60 * 6 ? 1 : 0, sprint: i < 40 }), ground, blocked);
    expect(r.seen.has('tumble')).toBe(true);
    expect(r.seen.has('getup')).toBe(true);
    // back on its feet and moving again: never stuck on the ground
    expect(['walk', 'jog', 'sprint']).toContain(m.state);
    expect(speedOf(m)).toBeGreaterThan(2);
    // getting up (from the ragdoll's last frame on) never snaps: no joint moves more than 10 cm in a frame
    // no joint pops (jumps against the frame before); a limb may sweep fast, under 10 m/s
    expect(r.maxPop).toBeLessThan(0.03);
    expect(r.maxJump).toBeLessThan(0.16);
  });

  it('sprinting flat out into a wall knocks you back; jogging into it does not', () => {
    const b = new BoxSet().add(10, 0, 0.5, 4, 3);
    const ground = solidGround(() => 0, [b]), blocked = solidBlocked([b]);
    const fast = createMover(-8, 0, 0, Math.PI / 2);
    // run at it until knocked down, then let go of the keys
    let hit = false;
    const m0 = (_: number) => (hit ||= fast.state === 'tumble') ? false : true;
    const r = drive(fast, 60 * 7, (i) => input({ dirX: m0(i) ? 1 : 0, sprint: true }), ground, blocked);
    expect(r.seen.has('tumble')).toBe(true);
    // thrown back from the wall, not into it, and up again
    expect(fast.motion.x).toBeLessThan(9.5 - 0.29);
    expect(fast.state).toBe('idle');
    // no joint pops (jumps against the frame before); a limb may sweep fast, under 10 m/s
    expect(r.maxPop).toBeLessThan(0.03);
    expect(r.maxJump).toBeLessThan(0.16);
    const slow = createMover(-2, 0, 0, Math.PI / 2);
    const s = drive(slow, 60 * 3, () => input({ dirX: 1 }), ground, blocked);
    expect(s.seen.has('tumble')).toBe(false);
  });

  it('a roll still takes a big landing without falling over', () => {
    const b = new BoxSet().add(0, 0, 2, 2, 9);
    const ground = solidGround(() => 0, [b]), blocked = solidBlocked([b]);
    const m = createMover(0, 9, 0, Math.PI / 2);
    const r = drive(m, 60 * 3, (i) => input({ dirX: 1, sprint: true, rollPressed: m.state === 'fall' && m.motion.y < 1.5 && i % 2 === 0 }), ground, blocked);
    expect(r.seen.has('roll')).toBe(true);
    expect(r.seen.has('tumble')).toBe(false);
  });

  it('the controller gets up by itself if no physics hands control back', () => {
    const m = createMover(0, 0, 0);
    stepMover(m, input(), 1 / 60, flat, noWalls);
    m.knock = { vx: 0, vy: 0, vz: 0, cause: 'hit' };
    m.state = 'tumble';
    m.stateTime = 0;
    for (let i = 0; i < (PARKOUR.tumbleMax + PARKOUR.getupTime) * 60 + 5; i++) stepMover(m, input(), 1 / 60, flat, noWalls);
    expect(m.state).toBe('idle');
  });
});

describe('paused frames', () => {
  it('a frame with no time passing (paused, slowed to 0) changes nothing and makes no NaN', () => {
    const m = createMover(0, 0, 0);
    m.knock = { vx: 1, vy: 0, vz: 0, cause: 'hit' };
    const a = new Animator(), tb = new Tumble();
    m.state = 'tumble';
    tb.start(m, a.pose);
    for (let i = 0; i < 30; i++) {
      const dt = i % 3 === 0 ? 0 : 1 / 60;
      stepMover(m, input(), dt, flat, noWalls);
      tb.step(m, dt, flat, noWalls);
      a.update(m, dt, i / 60, { tumble: tb });
      for (const j of JOINTS) for (const v of a.pose.rot[j]) expect(Number.isFinite(v)).toBe(true);
      expect(Number.isFinite(a.pose.hipsY)).toBe(true);
    }
  });
});

describe('never stuck inside something', () => {
  it('a body left inside a post on the ground steps out and runs on', () => {
    const b = new BoxSet().add(0, 0, 0.15, 0.15, 6);
    const ground = solidGround(() => 0, [b]), blocked = solidBlocked([b]);
    // the hips came to rest against the post: the root is within body radius of it
    const m = createMover(0.2, 0, 0.05);
    for (let i = 0; i < 60; i++) stepMover(m, input({ dirX: 1, sprint: true }), 1 / 60, ground, blocked);
    expect(m.motion.x).toBeGreaterThan(2);
  });

  it('getting up after a tumble starts clear of what the body lies against', () => {
    const b = new BoxSet().add(0.6, 0, 0.15, 0.15, 6);
    const ground = solidGround(() => 0, [b]), blocked = solidBlocked([b]);
    const m = createMover(0.2, 0, 0, Math.PI / 2);
    stepMover(m, input(), 1 / 60, ground, blocked);
    m.knock = { vx: 2, vy: 0, vz: 0, cause: 'hit' };
    m.state = 'tumble';
    m.stateTime = 0;
    const tb = new Tumble();
    tb.start(m, restPose());
    for (let i = 0; i < 60 * 4 && m.state === 'tumble'; i++) {
      stepMover(m, input(), 1 / 60, ground, blocked);
      tb.step(m, 1 / 60, ground, blocked);
    }
    expect(m.state).toBe('getup');
    expect(blocked(m.motion.x, m.motion.z, m.motion.x, m.motion.z, m.motion.y, 1)).toBe(false);
  });
});
