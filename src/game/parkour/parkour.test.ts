import { describe, expect, it } from 'vitest';
import { createMover, speedOf, stepMover, type MoveEvents, type MoveInput, type Mover } from '../movement/movementController';
import { stepMotion, type BlockedFn, type GroundFn, type MotionStepper } from '../movement/groundMotion';
import { BoxSet, solidBlocked, solidGround, BODY } from './solids';
import { senseAhead, wallNormal } from './sense';
import { PK } from './moves';
import { loadRapier } from '../physics/rapier/engine';
import { PhysicsWorld } from '../physics/rapier/physicsWorld';
import { TerrainStreamer } from '../physics/rapier/terrainStreamer';
import { CharacterPhysics } from '../physics/rapier/characterBody';
import { RapierSolids } from '../physics/rapier/rapierSolids';

const R = await loadRapier();
const flat = () => 0;
const input = (over: Partial<MoveInput> = {}): MoveInput => ({
  dirX: 0, dirZ: 0, sprint: false, crouch: false, jumpHeld: false, jumpPressed: false, rollPressed: false, ...over,
});

/**
 * Every parkour test runs twice: on the old column checks (boxes answer the
 * ground and wall queries, stepMotion moves the body) and on Rapier (the
 * boxes are colliders, RapierSolids answers the queries and the character
 * controller moves the capsule), the way the game runs outdoors.
 */
type Backend = 'columns' | 'rapier';
interface Scene { boxes: BoxSet; ground: GroundFn; blocked: BlockedFn; motion: MotionStepper }

function makeScene(backend: Backend, build: (b: BoxSet) => void): Scene {
  const b = new BoxSet();
  build(b);
  if (backend === 'columns') return { boxes: b, ground: solidGround(flat, [b]), blocked: solidBlocked([b]), motion: stepMotion };
  const pw = new PhysicsWorld(R);
  for (const x of b.boxes) {
    const base = Math.max(x.base, -1), hh = (x.top - base) / 2;
    pw.addBox(x.x, base + hh, x.z, x.hw, hh, x.hd, Math.atan2(x.sin, x.cos), { kind: 'parkour', material: 'concrete' });
  }
  const terrain = new TerrainStreamer(pw, flat, { size: 32, cells: 16, rings: 1 });
  terrain.update(0, 0, 1e6);
  pw.flush();
  const cp = new CharacterPhysics(pw, { terrain, floor: flat });
  const rs = new RapierSolids(pw);
  return { boxes: b, ground: solidGround(flat, [rs]), blocked: solidBlocked([rs]), motion: cp.stepper };
}

for (const backend of ['columns', 'rapier'] as const) describe(backend, () => {
/** Height precision: exact on columns, within the controller's skin gap on Rapier. */
const P = backend === 'columns' ? 6 : 1;
const scene = (build: (b: BoxSet) => void) => makeScene(backend, build);

/** Runs along +x until `until` holds or the frames run out; presses jump when `pressAt` says so. */
function runAlong(m: Mover, sc: Scene, frames: number, inp: (m: Mover, i: number) => MoveInput, until?: (m: Mover) => boolean) {
  const evs: MoveEvents[] = [];
  for (let i = 0; i < frames; i++) {
    evs.push(stepMover(m, inp(m, i), 1 / 60, sc.ground, sc.blocked, sc.motion));
    if (until?.(m)) break;
  }
  return evs;
}
const actions = (evs: MoveEvents[]) => evs.map((e) => e.action).filter(Boolean);

describe('solids as ground and walls', () => {
  const sc = scene((b) => b.add(0, 0, 1, 1, 1.0).add(5, 0, 1, 1, 0.3).add(10, 0, 1, 1, 9, 2.2));
  it('a box top is ground once you are up there, a wall from below', () => {
    expect(sc.ground(0, 0, 0)).toBe(0);
    expect(sc.ground(0, 0, 1)).toBeCloseTo(1, 5);
    expect(sc.blocked(0, 0, -2, 0, 0)).toBe(true);
    expect(sc.blocked(0, 0, 0, 0, 1)).toBe(false);
  });
  it('a low box is a step, an overhang is only a wall for the head', () => {
    expect(sc.ground(5, 0, 0)).toBeCloseTo(0.3);
    expect(sc.blocked(5, 0, 3, 0, 0)).toBe(false);
    expect(sc.blocked(10, 0, 8, 0, 0)).toBe(false); // standing would hit nothing: 2.2 m base, 1.75 m body
    expect(sc.blocked(10, 0, 8, 0, 0.6)).toBe(true);
    expect(sc.blocked(10, 0, 8, 0, 0.6, BODY.slide)).toBe(false);
  });
  it('senses height, depth and landing of an obstacle ahead', () => {
    const ob = senseAhead(sc.ground, sc.blocked, -2.5, 0, 0, 1, 0, 1.5)!;
    expect(ob).not.toBeNull();
    expect(ob.height).toBeCloseTo(1, P);
    expect(ob.depth).toBeGreaterThan(1.7);
    expect(ob.depth).toBeLessThan(2.1);
    expect(ob.roomOnTop).toBe(true);
    expect(ob.landing).not.toBeNull();
    expect(ob.landing!.x).toBeGreaterThan(1.3);
  });
  it('finds which way a wall faces', () => {
    const w = scene((b) => b.add(0, 2, 5, 1, 4));
    const n = wallNormal(w.blocked, 0, 0, 0.75, 0.5)!;
    expect(n[1]).toBeCloseTo(-1, 1);
  });
});

describe('vaulting', () => {
  // a 1 m high, 0.6 m deep wall across the run at x = 0
  const sc = scene((b) => b.add(0, 0, 0.3, 5, 1.0));
  const vault = (sprint: boolean, freestyle = false) => {
    const m = createMover(-15, 0, 0);
    let pressed = false, exit = -1;
    const evs = runAlong(m, sc, 600, (mm) => {
      const press = !pressed && mm.motion.x > -1.6;
      if (press) pressed = true;
      if (exit < 0 && pressed && mm.state !== 'vault' && mm.motion.x > 0.5) exit = speedOf(mm);
      return input({ dirX: 1, sprint, freestyle, jumpPressed: press, jumpHeld: press });
    }, (mm) => mm.motion.x > 3);
    return { m, evs, exit };
  };
  it('Space at a low wall vaults it and keeps the run going', () => {
    const { m, evs } = vault(true);
    expect(actions(evs)).toContain('vault');
    expect(m.motion.x).toBeGreaterThan(3);
    expect(speedOf(m)).toBeGreaterThan(6.5);
    expect(m.motion.grounded).toBe(true);
  });
  it('the body clears the top of the wall all the way over', () => {
    const m = createMover(-15, 0, 0);
    let pressed = false;
    for (let i = 0; i < 600 && m.motion.x < 3; i++) {
      const press = !pressed && m.motion.x > -1.6;
      if (press) pressed = true;
      stepMover(m, input({ dirX: 1, sprint: true, jumpPressed: press }), 1 / 60, sc.ground, sc.blocked, sc.motion);
      if (Math.abs(m.motion.x) < 0.3 + BODY.radius * 0.5) expect(m.motion.y).toBeGreaterThan(1.0);
    }
  });
  it('a kong vault with F keeps a little more speed', () => {
    const plain = vault(true), kong = vault(true, true);
    expect(actions(kong.evs)).toContain('kong');
    expect(kong.exit).toBeGreaterThan(plain.exit);
  });
  it('without Space the wall stops you', () => {
    const m = createMover(-15, 0, 0);
    runAlong(m, sc, 300, () => input({ dirX: 1, sprint: true }));
    expect(m.motion.x).toBeLessThan(-0.3);
  });
});

describe('climbing', () => {
  it('Space at a deep box of waist height steps up onto it (mantle)', () => {
    const sc = scene((b) => b.add(3, 0, 2.5, 3, 1.1));
    const m = createMover(-3, 0, 0);
    let pressed = false;
    const evs = runAlong(m, sc, 300, (mm) => {
      const press = !pressed && mm.motion.x > 0;
      if (press) pressed = true;
      return input({ dirX: 1, walk: true, jumpPressed: press });
    }, (mm) => mm.state === 'walk' && mm.motion.y > 1);
    expect(actions(evs)).toContain('mantle');
    expect(m.motion.y).toBeCloseTo(1.1, P);
    expect(m.motion.x).toBeGreaterThan(0.5);
  });
  it('a 2 m wall: Space pulls you up on top', () => {
    const sc = scene((b) => b.add(3, 0, 2.5, 3, 2.0));
    const m = createMover(-3, 0, 0);
    const evs = runAlong(m, sc, 400, (mm, i) => input({ dirX: 1, jumpPressed: mm.motion.x > -0.6 && i % 10 === 0 }), (mm) => mm.motion.grounded && mm.motion.y > 1.9);
    expect(actions(evs)).toContain('climb');
    expect(m.motion.y).toBeCloseTo(2.0, P);
  });
  it('a 3 m wall: run up it, hang from the ledge, Space climbs up', () => {
    const sc = scene((b) => b.add(3, 0, 2.5, 3, 3.0));
    const m = createMover(-12, 0, 0);
    let pressed = false;
    const evs = runAlong(m, sc, 400, (mm) => {
      const press = !pressed && mm.motion.x > -0.9;
      if (press) pressed = true;
      return input({ dirX: 1, sprint: true, jumpPressed: press });
    }, (mm) => mm.state === 'hang');
    expect(actions(evs)).toContain('wallClimb');
    expect(m.state).toBe('hang');
    expect(m.motion.y).toBeCloseTo(3 - PK.hang, P);
    // hold still a moment, then Space
    runAlong(m, sc, 10, () => input());
    expect(m.state).toBe('hang');
    const up = runAlong(m, sc, 120, (_, i) => input({ jumpPressed: i === 0 }), (mm) => mm.motion.grounded);
    expect(actions(up)).toContain('climbUp');
    expect(m.motion.y).toBeCloseTo(3, P);
  });
  it('jumping at a ledge in reach catches it; C lets go', () => {
    const sc = scene((b) => b.add(3, 0, 2.5, 3, 2.3));
    const m = createMover(0.1, 0, 0);
    const evs = runAlong(m, sc, 120, (_, i) => input({ dirX: 1, jumpPressed: i === 0, jumpHeld: true }), (mm) => mm.state === 'hang');
    // first Space at the wall is a climb (2.3 m with room on top): a pull-up
    expect(actions(evs)[0]).toBe('climb');
    // a plain jump at a ledge too high to climb from standing but in reach of the hands
    const sc2 = scene((b) => b.add(3, 0, 2.5, 3, 2.9));
    const h = createMover(0.1, 0, 0);
    const e2 = runAlong(h, sc2, 120, (_, i) => input({ dirX: 1, jumpPressed: i === 0, jumpHeld: true }), (mm) => mm.state === 'hang');
    expect(actions(e2)).toContain('grab');
    expect(h.state).toBe('hang');
    const drop = runAlong(h, sc2, 120, (_, i) => input({ crouch: i < 3 }), (mm) => mm.motion.grounded);
    expect(actions(drop)).toContain('drop');
    expect(h.motion.y).toBeCloseTo(0, P);
  });
  it('shimmies along a ledge and stops where it ends', () => {
    const sc = scene((b) => b.add(3, 0, 2.5, 2, 2.9));
    const h = createMover(0.1, 0, 0);
    runAlong(h, sc, 120, (_, i) => input({ dirX: 1, jumpPressed: i === 0, jumpHeld: true }), (mm) => mm.state === 'hang');
    expect(h.state).toBe('hang');
    // facing +x, right is -z
    runAlong(h, sc, 400, () => input({ dirZ: -1 }));
    expect(h.state).toBe('hang');
    expect(h.motion.z).toBeLessThan(-1.2);
    expect(h.motion.z).toBeGreaterThan(-2.2);
  });
});

describe('wall moves', () => {
  it('runs along a wall when sprint-jumping beside it, then drops off its end', () => {
    // a long wall on the left (+z side) of a run along +x
    const sc = scene((b) => b.add(10, 1.0, 12, 0.3, 5));
    const m = createMover(-6, 0, 0.3);
    let maxY = 0, ran = false;
    const evs = runAlong(m, sc, 400, (mm, i) => {
      if (mm.state === 'wallrun') ran = true;
      maxY = Math.max(maxY, mm.motion.y);
      return input({ dirX: 1, sprint: true, jumpPressed: i === 60, jumpHeld: i >= 60 && i < 90 });
    }, (mm) => ran && mm.motion.grounded);
    expect(actions(evs)).toContain('wallrun');
    expect(maxY).toBeGreaterThan(1.1);
    // carried on along the wall at speed
    expect(m.motion.x).toBeGreaterThan(8);
  });
  it('Space against a wall in the air kicks off it', () => {
    const sc = scene((b) => b.add(2, 0, 0.3, 5, 6));
    const m = createMover(0, 0, 0);
    const evs = runAlong(m, sc, 200, (mm, i) => input({ dirX: 1, jumpPressed: i === 0 || (i > 20 && mm.motion.x > 1.3 && i % 4 === 0), jumpHeld: true }), (mm) => mm.motion.grounded && mm.stateTime > 0.1 && mm.motion.x < 1);
    expect(actions(evs)).toContain('walljump');
    expect(m.motion.x).toBeLessThan(1);
  });
});

describe('sliding', () => {
  it('C at a sprint slides under a low bar that blocks a standing runner', () => {
    // a bar from 1.0 m to 1.4 m across the way at x = 4
    const sc = scene((b) => b.add(4, 0, 0.2, 5, 1.4, 1.0));
    const run = (slide: boolean) => {
      const m = createMover(-12, 0, 0);
      const evs = runAlong(m, sc, 400, (mm) => input({ dirX: 1, sprint: true, crouch: slide && mm.motion.x > 1.5 }), (mm) => mm.motion.x > 6);
      return { m, evs };
    };
    const slid = run(true);
    expect(actions(slid.evs)).toContain('slide');
    expect(slid.m.motion.x).toBeGreaterThan(6);
    const stood = run(false);
    expect(stood.m.motion.x).toBeLessThan(4);
  });
  it('a slide slows down and ends', () => {
    const sc = scene(() => {});
    const m = createMover(0, 0, 0);
    runAlong(m, sc, 120, () => input({ dirX: 1, sprint: true }));
    const evs = runAlong(m, sc, 120, () => input({ dirX: 1, sprint: true, crouch: true }));
    expect(actions(evs)).toContain('slide');
    expect(m.state).toBe('crouch');
    expect(speedOf(m)).toBeLessThan(PK.slideEnd + 0.5);
  });
});
});
