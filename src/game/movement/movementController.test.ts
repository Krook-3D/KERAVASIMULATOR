import { describe, expect, it } from 'vitest';
import type { BlockedFn, GroundFn } from './groundMotion';
import { createMover, PARKOUR, speedOf, stepMover, type MoveEvents, type MoveInput, type Mover } from './movementController';

const flat: GroundFn = () => 0;
/** Flat ground with a drop of `h` metres for x > 0. */
const ledge = (h: number): GroundFn => (x) => (x < 0 ? h : 0);
/** Ground that is a deep pit for x in (a, b). */
const gap = (a: number, b: number): GroundFn => (x) => (x > a && x < b ? -20 : 0);

const input = (over: Partial<MoveInput> = {}): MoveInput => ({
  dirX: 0, dirZ: 0, sprint: false, crouch: false, jumpHeld: false, jumpPressed: false, rollPressed: false, ...over,
});

/** Runs `frames` frames of input (a function of the frame index) at `fps`. */
function run(m: Mover, frames: number, fps: number, inp: (i: number) => MoveInput, ground: GroundFn = flat, blocked?: BlockedFn) {
  const evs: MoveEvents[] = [];
  for (let i = 0; i < frames; i++) evs.push(stepMover(m, inp(i), 1 / fps, ground, blocked));
  return evs;
}

/** Time (s) to reach `v` m/s running along +x from a standstill. */
function timeTo(v: number, sprint: boolean) {
  const m = createMover(0, 0, 0);
  for (let i = 0; i < 600; i++) {
    stepMover(m, input({ dirX: 1, sprint }), 1 / 120, flat);
    if (speedOf(m) >= v - 1e-6) return (i + 1) / 120;
  }
  return Infinity;
}

/** Runs up to speed, jumps at x = 0 and returns where it lands and how high it got. */
function jumpFrom(sprint: boolean, holdFrames = 999) {
  const m = createMover(-40, 0, 0);
  let jumped = -1, peak = 0, landX = NaN, takeoffX = NaN;
  for (let i = 0; i < 1200; i++) {
    const press = jumped < 0 && m.motion.x >= 0;
    const ev = stepMover(m, input({ dirX: 1, sprint, jumpPressed: press, jumpHeld: press || (jumped >= 0 && i - jumped < holdFrames) }), 1 / 120, flat);
    if (ev.jumped) {
      jumped = i;
      takeoffX = m.motion.x;
    }
    if (jumped >= 0) peak = Math.max(peak, m.motion.y);
    if (jumped >= 0 && ev.landed !== null) {
      landX = m.motion.x;
      break;
    }
  }
  return { dist: landX - takeoffX, peak };
}

describe('acceleration and momentum', () => {
  it('gets going quickly but takes longer to reach a full sprint', () => {
    const toJog = timeTo(PARKOUR.jog, false);
    const toSprint = timeTo(PARKOUR.sprint, true);
    expect(toJog).toBeGreaterThan(0.2);
    expect(toJog).toBeLessThan(0.45);
    expect(toSprint).toBeGreaterThan(toJog + 0.25);
    expect(toSprint).toBeLessThan(1.3);
  });
  it('never goes past the target speed and settles exactly on it', () => {
    const m = createMover(0, 0, 0);
    let top = 0;
    run(m, 240, 60, () => input({ dirX: 1, sprint: true }));
    for (const _ of run(m, 60, 60, () => input({ dirX: 1, sprint: true }))) top = Math.max(top, speedOf(m));
    expect(top).toBeCloseTo(PARKOUR.sprint, 6);
  });
  it('slows to a stop over a short distance when the keys are let go', () => {
    const m = createMover(0, 0, 0);
    run(m, 120, 60, () => input({ dirX: 1, sprint: true }));
    const x0 = m.motion.x;
    run(m, 60, 60, () => input());
    expect(speedOf(m)).toBe(0);
    const slide = m.motion.x - x0;
    expect(slide).toBeGreaterThan(1);
    expect(slide).toBeLessThan(2.5);
    expect(m.state).toBe('idle');
  });
  it('turns wider at a sprint than at a walk', () => {
    const radius = (sprint: boolean, walk: boolean) => {
      const m = createMover(0, 0, 0);
      run(m, 180, 60, () => input({ dirX: 1, sprint, walk }));
      // hold "left" (+z) for a tenth of a second and see how far the direction turned
      run(m, 6, 60, () => input({ dirZ: 1, sprint, walk }));
      return Math.atan2(m.vz, m.vx);
    };
    expect(radius(false, true)).toBeGreaterThan(radius(true, false) + 0.5);
  });
  it('skids before reversing at speed, but turns on the spot from a walk', () => {
    const m = createMover(0, 0, 0);
    run(m, 120, 60, () => input({ dirX: 1, sprint: true }));
    const evs = run(m, 3, 60, () => input({ dirX: -1, sprint: true }));
    expect(evs.length).toBe(3);
    expect(m.state).toBe('skid');
    expect(m.vx).toBeGreaterThan(0); // still sliding forwards
    run(m, 60, 60, () => input({ dirX: -1, sprint: true }));
    expect(m.vx).toBeLessThan(-3);

    const w = createMover(0, 0, 0);
    run(w, 60, 60, () => input({ dirX: 1, walk: true }));
    run(w, 3, 60, () => input({ dirX: -1, walk: true }));
    expect(w.state).not.toBe('skid');
  });
  it('a wall takes the speed pushed into it', () => {
    const wall: BlockedFn = (x) => x > 5;
    const m = createMover(0, 0, 0);
    run(m, 120, 60, () => input({ dirX: 1, sprint: true }), flat, wall);
    expect(m.motion.x).toBeLessThanOrEqual(5);
    expect(speedOf(m)).toBeLessThan(0.5);
  });
});

describe('jumping', () => {
  it('a sprinting jump goes clearly further than a standing or jogging one', () => {
    const jog = jumpFrom(false);
    const sprint = jumpFrom(true);
    expect(sprint.dist).toBeGreaterThan(jog.dist * 1.4);
    expect(sprint.dist).toBeGreaterThan(5);
    expect(sprint.dist).toBeLessThan(7.5);
  });
  it('holding jump goes higher than tapping it', () => {
    const held = jumpFrom(false);
    const tap = jumpFrom(false, 3);
    expect(held.peak).toBeGreaterThan(0.8);
    expect(held.peak).toBeLessThan(1.1);
    expect(tap.peak).toBeLessThan(held.peak * 0.6);
    expect(tap.peak).toBeGreaterThan(0.2);
  });
  it('jump pressed just before landing still fires on touchdown (buffer)', () => {
    const m = createMover(0, 0, 0);
    run(m, 1, 60, () => input({ jumpPressed: true, jumpHeld: true }));
    // fall until a few centimetres above the ground, then press
    for (let i = 0; i < 120 && !(m.motion.vy < 0 && m.motion.y < 0.25); i++) stepMover(m, input(), 1 / 60, flat);
    expect(m.motion.grounded).toBe(false);
    let rejumped = false;
    for (let i = 0; i < 20; i++) if (stepMover(m, input({ jumpPressed: i === 0, jumpHeld: true }), 1 / 60, flat).jumped) rejumped = true;
    expect(rejumped).toBe(true);
  });
  it('a jump pressed long before landing is dropped', () => {
    const m = createMover(0, 0, 0);
    run(m, 1, 60, () => input({ jumpPressed: true, jumpHeld: true }));
    run(m, 10, 60, () => input({ jumpHeld: true }));
    run(m, 1, 60, () => input({ jumpPressed: true })); // way up in the air
    let rejumped = false;
    for (let i = 0; i < 120; i++) if (stepMover(m, input(), 1 / 60, flat).jumped) rejumped = true;
    expect(rejumped).toBe(false);
  });
  it('a jump just after running off an edge still counts (coyote time)', () => {
    const late = (frames: number) => {
      const m = createMover(-3, 2, 0);
      let left = -1, jumped = false;
      for (let i = 0; i < 200; i++) {
        const press = left >= 0 && i === left + frames;
        const ev = stepMover(m, input({ dirX: 1, jumpPressed: press, jumpHeld: press }), 1 / 60, ledge(2));
        if (left < 0 && !m.motion.grounded) left = i;
        if (ev.jumped) jumped = true;
      }
      return jumped;
    };
    expect(late(3)).toBe(true); // 50 ms late
    expect(late(15)).toBe(false); // 250 ms late
  });
  it('air control steers a little but cannot add a run-up', () => {
    // a standing jump pushing forwards in the air goes only a short way
    const m = createMover(0, 0, 0);
    run(m, 1, 120, () => input({ jumpPressed: true, jumpHeld: true }));
    for (let i = 0; i < 240 && !m.motion.grounded; i++) stepMover(m, input({ dirX: 1, jumpHeld: true }), 1 / 120, flat);
    expect(m.motion.x).toBeGreaterThan(0.5);
    expect(m.motion.x).toBeLessThan(2);
    // a sprint jump can't be stopped dead in the air by pulling back
    const s = createMover(-40, 0, 0);
    run(s, 300, 120, () => input({ dirX: 1, sprint: true }));
    run(s, 1, 120, () => input({ dirX: 1, sprint: true, jumpPressed: true, jumpHeld: true }));
    for (let i = 0; i < 240 && !s.motion.grounded; i++) stepMover(s, input({ dirX: -1, jumpHeld: true }), 1 / 120, flat);
    expect(s.vx).toBeGreaterThan(3);
  });
  it('clears a 4 m gap at a sprint, falls into it from a jog', () => {
    const tryGap = (sprint: boolean) => {
      const m = createMover(-40, 0, 0);
      let jumped = false;
      for (let i = 0; i < 1200; i++) {
        const press = !jumped && m.motion.x > -0.3;
        const ev = stepMover(m, input({ dirX: 1, sprint, jumpPressed: press, jumpHeld: true }), 1 / 120, gap(0, 4));
        if (ev.jumped) jumped = true;
        if (m.motion.y < -1) return false;
        if (m.motion.x > 8) return true;
      }
      return false;
    };
    expect(tryGap(true)).toBe(true);
    expect(tryGap(false)).toBe(false);
  });
});

describe('landing and rolling', () => {
  const dropFrom = (h: number, roll = false) => {
    const m = createMover(-6, h, 0);
    let landing: MoveEvents['landing'] = null, landedSpeed = 0;
    for (let i = 0; i < 600; i++) {
      const nearGround = !m.motion.grounded && m.motion.y < 0.6 && m.motion.y > 0;
      const ev = stepMover(m, input({ dirX: 1, sprint: true, rollPressed: roll && nearGround }), 1 / 120, ledge(h));
      if (ev.landing && ev.landed !== null && m.motion.x > 0) {
        landing = ev.landing;
        landedSpeed = speedOf(m);
        break;
      }
    }
    return { m, landing, landedSpeed };
  };
  it('a small drop is a soft landing that keeps the run going', () => {
    const r = dropFrom(1);
    expect(r.landing).toBe('soft');
    expect(r.landedSpeed).toBeGreaterThan(6);
  });
  it('a big drop is a hard landing that stops you for a moment', () => {
    const r = dropFrom(4);
    expect(r.landing).toBe('hard');
    expect(r.landedSpeed).toBeLessThan(4.5);
    // recovering: can't sprint off straight away
    run(r.m, 12, 60, () => input({ dirX: 1, sprint: true }));
    expect(speedOf(r.m)).toBeLessThan(PARKOUR.sprint * PARKOUR.recoverSpeed + 0.1);
    run(r.m, 90, 60, () => input({ dirX: 1, sprint: true }));
    expect(speedOf(r.m)).toBeGreaterThan(PARKOUR.jog);
  });
  it('a very big drop knocks you down, and you get up again', () => {
    const r = dropFrom(9);
    expect(r.landing).toBe('veryHard');
    expect(r.m.state).toBe('tumble');
    expect(r.m.knock?.cause).toBe('landing');
    // with no physics to hand back control the controller stands up by itself: never stuck on the ground
    run(r.m, Math.ceil((PARKOUR.tumbleMax + PARKOUR.getupTime) * 60) + 2, 60, () => input({ dirX: 1 }));
    expect(['idle', 'walk', 'jog']).toContain(r.m.state);
    run(r.m, 60, 60, () => input({ dirX: 1 }));
    expect(speedOf(r.m)).toBeGreaterThan(2);
  });
  it('rolling the same big drop keeps the speed instead', () => {
    const r = dropFrom(4, true);
    expect(r.landing).toBe('roll');
    expect(r.m.state).toBe('roll');
    expect(r.landedSpeed).toBeGreaterThan(6);
    run(r.m, Math.ceil(PARKOUR.rollTime * 60) + 2, 60, () => input({ dirX: 1, sprint: true }));
    expect(r.m.state).not.toBe('roll');
    expect(speedOf(r.m)).toBeGreaterThan(6);
  });
  it('rolls from the ground on Q and comes out of it running', () => {
    const m = createMover(0, 0, 0);
    run(m, 60, 60, () => input({ dirX: 1 }));
    const ev = stepMover(m, input({ dirX: 1, rollPressed: true }), 1 / 60, flat);
    expect(ev.rolled).toBe(true);
    expect(m.state).toBe('roll');
    const x0 = m.motion.x;
    run(m, 36, 60, () => input({ dirX: 1 }));
    expect(m.state).not.toBe('roll');
    expect(m.motion.x - x0).toBeGreaterThan(2.5);
  });
});

describe('crouch and states', () => {
  it('crouching is slow and cannot jump', () => {
    const m = createMover(0, 0, 0);
    const evs = run(m, 120, 60, (i) => input({ dirX: 1, crouch: true, jumpPressed: i === 60 }));
    expect(m.state).toBe('crouch');
    expect(speedOf(m)).toBeCloseTo(PARKOUR.crouch, 6);
    expect(evs.some((e) => e.jumped)).toBe(false);
  });
  it('states follow the speed: walk, jog, sprint', () => {
    const m = createMover(0, 0, 0);
    run(m, 120, 60, () => input({ dirX: 1, walk: true }));
    expect(m.state).toBe('walk');
    run(m, 120, 60, () => input({ dirX: 1 }));
    expect(m.state).toBe('jog');
    run(m, 120, 60, () => input({ dirX: 1, sprint: true }));
    expect(m.state).toBe('sprint');
  });
  it('arriving at a target stops there without overshooting', () => {
    const m = createMover(0, 0, 0);
    let left = 3;
    for (let i = 0; i < 300 && left > 1e-6; i++) left -= stepMover(m, input({ dirX: 1, arriveDist: left }), 1 / 60, flat).moved;
    expect(m.motion.x).toBeLessThanOrEqual(3 + 1e-6);
    expect(m.motion.x).toBeGreaterThan(3 - 1e-3);
  });
});

describe('frame-rate independence', () => {
  const course = (fps: number) => {
    const m = createMover(-20, 0, 0);
    const frames = Math.round(3 * fps);
    let jumpedAt = -1;
    for (let i = 0; i < frames; i++) {
      const t = i / fps;
      const press = jumpedAt < 0 && t >= 1.5;
      if (press) jumpedAt = i;
      stepMover(m, input({ dirX: 1, sprint: true, jumpPressed: press, jumpHeld: t < 1.8 }), 1 / fps, flat);
    }
    return m;
  };
  it('the same run and jump ends in nearly the same place at 30, 60 and 144 fps', () => {
    const a = course(30), b = course(60), c = course(144);
    expect(Math.abs(a.motion.x - b.motion.x)).toBeLessThan(0.35);
    expect(Math.abs(c.motion.x - b.motion.x)).toBeLessThan(0.15);
    expect(Math.abs(a.motion.y - b.motion.y)).toBeLessThan(0.15);
  });
  it('a 10 fps hitch does not change the acceleration', () => {
    const slow = createMover(0, 0, 0), fast = createMover(0, 0, 0);
    run(slow, 5, 10, () => input({ dirX: 1, sprint: true }));
    run(fast, 30, 60, () => input({ dirX: 1, sprint: true }));
    expect(Math.abs(slow.motion.x - fast.motion.x)).toBeLessThan(0.02);
    expect(Math.abs(speedOf(slow) - speedOf(fast))).toBeLessThan(0.01);
  });
});
