import { beforeAll, describe, expect, it } from 'vitest';
import { loadRapier, type Rapier } from './engine';
import { PhysicsWorld } from './physicsWorld';
import { TerrainStreamer, type FloorFn } from './terrainStreamer';
import { CharacterPhysics } from './characterBody';
import { RapierSolids } from './rapierSolids';
import { buildStaticScene, StaticStreamer, staticItems } from './staticScene';
import { SensorSet } from './sensors';
import { BoxSet, solidBlocked, solidGround } from '../../parkour/solids';
import { Animator } from '../../animation/animator';
import { Tumble } from '../tumble';
import { speedOf } from '../../movement/movementController';
import { createMover, stepMover, type MoveInput } from '../../movement/movementController';
import { PropCollider } from '../../world/propCollider';
import type { Crossing } from '../../world/crossings';

let R: Rapier;
beforeAll(async () => {
  R = await loadRapier();
});

function scene(floor: FloorFn = () => 0) {
  const pw = new PhysicsWorld(R);
  const terrain = new TerrainStreamer(pw, floor, { size: 16, cells: 32, rings: 2 });
  const cp = new CharacterPhysics(pw, { terrain, floor });
  return { pw, terrain, cp };
}

const run = (dirX: number, dirZ: number, more: Partial<MoveInput> = {}): MoveInput => ({
  dirX, dirZ, sprint: true, crouch: false, jumpHeld: false, jumpPressed: false, rollPressed: false, ...more,
});

/** Steps the mover with Rapier for `seconds` at 60 fps; returns the lowest height seen and the events. */
function simulate(s: ReturnType<typeof scene>, m: ReturnType<typeof createMover>, input: MoveInput | ((t: number) => MoveInput), seconds: number, ground: (x: number, z: number, y: number) => number = () => 0) {
  let minY = Infinity, landed = 0, blocked = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    const inp = typeof input === 'function' ? input(t) : input;
    s.terrain.update(m.motion.x, m.motion.z, 5000);
    const ev = stepMover(m, inp, 1 / 60, ground, undefined, s.cp.stepper);
    s.pw.step(1 / 60, () => s.cp.syncBody());
    minY = Math.min(minY, m.motion.y);
    if (ev.landed !== null) landed++;
    if (ev.blocked) blocked++;
  }
  return { minY, landed, blocked };
}

describe('Rapier character body', () => {
  it('stands and runs on flat streamed ground without sinking or bouncing', () => {
    const s = scene();
    const m = createMover(0, 0, 0);
    s.cp.place(0, 0, 0);
    const r = simulate(s, m, run(1, 0), 2);
    expect(m.motion.x).toBeGreaterThan(8);
    expect(m.motion.grounded).toBe(true);
    expect(r.minY).toBeGreaterThan(-0.05);
    expect(Math.abs(m.motion.y)).toBeLessThan(0.05);
    expect(r.landed).toBe(0);
    expect(s.cp.rescues).toBe(0);
  });

  it('runs up and down a walkable slope staying on it', () => {
    const slope: FloorFn = (x) => Math.max(0, x) * 0.45;
    const s = scene(slope);
    const m = createMover(-2, 0, 0);
    s.cp.place(-2, 0, 0);
    simulate(s, m, run(1, 0), 2.5, (x) => slope(x, 0));
    expect(m.motion.x).toBeGreaterThan(8);
    expect(Math.abs(m.motion.y - slope(m.motion.x, 0))).toBeLessThan(0.12);
    expect(m.motion.grounded).toBe(true);
    // and back down: snapped to the slope the whole way, no falling state
    let airborne = 0;
    for (let i = 0; i < 90; i++) {
      stepMover(m, run(-1, 0), 1 / 60, (x) => slope(x, 0), undefined, s.cp.stepper);
      if (!m.motion.grounded) airborne++;
    }
    expect(airborne).toBe(0);
    expect(s.cp.rescues).toBe(0);
  });

  it('stops at ground too steep to walk up', () => {
    const cliff: FloorFn = (x) => Math.max(0, x - 2) * 2.2; // ~66°
    const s = scene(cliff);
    const m = createMover(0, 0, 0);
    s.cp.place(0, 0, 0);
    simulate(s, m, run(1, 0), 2, (x) => cliff(x, 0));
    expect(m.motion.y).toBeLessThan(0.7);
    expect(m.motion.x).toBeLessThan(2.8);
  });

  it('climbs stairs and walks down them without taking off', () => {
    const s = scene();
    // 8 steps of 0.17 m rise, 0.3 m run, from x = 1
    for (let i = 0; i < 8; i++) s.pw.addBox(1 + i * 0.3 + 1.5, (i + 1) * 0.17 / 2, 0, 1.5, ((i + 1) * 0.17) / 2, 2, 0, { kind: 'prop', material: 'concrete' });
    const top = 8 * 0.17;
    s.pw.flush();
    const m = createMover(0, 0, 0);
    s.cp.place(0, 0, 0);
    simulate(s, m, run(1, 0, { sprint: false }), 1.4);
    expect(m.motion.x).toBeGreaterThan(3.4);
    expect(m.motion.y).toBeGreaterThan(top - 0.1);
    let air = 0;
    for (let i = 0; i < 150 && m.motion.x > 0.2; i++) {
      stepMover(m, run(-1, 0, { sprint: false }), 1 / 60, () => 0, undefined, s.cp.stepper);
      if (!m.motion.grounded) air++;
    }
    expect(m.motion.y).toBeLessThan(0.05);
    expect(air).toBeLessThan(4);
  });

  it('never passes through a thin wall, even at high speed in one long step', () => {
    const s = scene();
    s.pw.addBox(3, 2, 0, 0.1, 2, 4, 0, { kind: 'prop', material: 'concrete' });
    s.pw.flush();
    const m = createMover(0, 0, 0);
    s.cp.place(0, 0, 0);
    simulate(s, m, run(1, 0), 2);
    expect(m.motion.x).toBeLessThan(3 - 0.1 - 0.29);
    // a 40 m/s step straight through it
    const mo = m.motion;
    const r = s.cp.stepper(mo, { dirX: 0, dirZ: 0, speed: 0, vel: [40, 0] }, 0.2, () => 0);
    expect(mo.x).toBeLessThan(3 - 0.1 - 0.29);
    expect(r.blocked).toBe(true);
    expect(s.cp.wallNormal?.[0]).toBeLessThan(-0.9);
  });

  it('slides along a wall it runs into at an angle, keeping speed along it', () => {
    const s = scene();
    s.pw.addBox(0, 2, 2, 20, 2, 0.2, 0, { kind: 'prop', material: 'concrete' });
    s.pw.flush();
    const m = createMover(0, 0, 0);
    s.cp.place(0, 0, 0);
    const d = Math.SQRT1_2;
    simulate(s, m, run(d, d), 2.5);
    expect(m.motion.z).toBeLessThan(2 - 0.2 - 0.28);
    expect(m.motion.x).toBeGreaterThan(8);
  });

  it('jumps, lands once and reports the landing', () => {
    const s = scene();
    const m = createMover(0, 0, 0);
    s.cp.place(0, 0, 0);
    simulate(s, m, run(0, 0), 0.2);
    let peak = 0, landed = 0;
    for (let i = 0; i < 90; i++) {
      const ev = stepMover(m, run(0, 0, { jumpPressed: i === 0, jumpHeld: i < 20 }), 1 / 60, () => 0, undefined, s.cp.stepper);
      peak = Math.max(peak, m.motion.y);
      if (ev.landed !== null) landed++;
    }
    expect(peak).toBeGreaterThan(0.6);
    expect(landed).toBe(1);
    expect(m.motion.grounded).toBe(true);
    expect(Math.abs(m.motion.y)).toBeLessThan(0.05);
  });

  it('runs off a ledge, falls and lands on the ground below', () => {
    const s = scene();
    s.pw.addBox(0, 1, 0, 2, 1, 2, 0, { kind: 'prop', material: 'concrete' });
    s.pw.flush();
    const m = createMover(0, 2, 0);
    s.cp.place(0, 2, 0);
    let fell = false, land: number | null = null;
    for (let i = 0; i < 120; i++) {
      const ev = stepMover(m, run(1, 0, { sprint: false }), 1 / 60, (x, z, y) => (Math.abs(x) < 2 && Math.abs(z) < 2 && y > 1.5 ? 2 : 0), undefined, s.cp.stepper);
      if (!m.motion.grounded) fell = true;
      if (ev.landed !== null) land = ev.landed;
    }
    expect(fell).toBe(true);
    expect(land).not.toBeNull();
    expect(land!).toBeGreaterThan(3);
    expect(m.motion.y).toBeLessThan(0.05);
    expect(m.motion.x).toBeGreaterThan(2.3);
  });

  it('a ceiling stops a jump', () => {
    const s = scene();
    s.pw.addBox(0, 2.2, 0, 2, 0.1, 2, 0, { kind: 'prop', material: 'concrete' });
    s.pw.flush();
    const m = createMover(0, 0, 0);
    s.cp.place(0, 0, 0);
    let peak = 0;
    for (let i = 0; i < 60; i++) {
      stepMover(m, run(0, 0, { jumpPressed: i === 0, jumpHeld: true }), 1 / 60, () => 0, undefined, s.cp.stepper);
      peak = Math.max(peak, m.motion.y);
    }
    // head (1.75 m) under the slab's underside at 2.1
    expect(peak).toBeLessThan(2.1 - 1.75 + 0.05);
    expect(m.motion.grounded).toBe(true);
  });

  it('crouched fits under a bar a standing body cannot pass', () => {
    const s = scene();
    s.pw.addBox(3, 1.3 + 0.5, 0, 0.2, 0.5, 3, 0, { kind: 'prop', material: 'metal' });
    s.pw.flush();
    const stand = createMover(0, 0, 0);
    s.cp.place(0, 0, 0);
    simulate(s, stand, run(1, 0, { sprint: false }), 1.5);
    expect(stand.motion.x).toBeLessThan(3);
    const s2 = scene();
    s2.pw.addBox(3, 1.3 + 0.5, 0, 0.2, 0.5, 3, 0, { kind: 'prop', material: 'metal' });
    s2.pw.flush();
    const crouch = createMover(0, 0, 0);
    s2.cp.place(0, 0, 0);
    simulate(s2, crouch, run(1, 0, { sprint: false, crouch: true }), 4);
    expect(crouch.motion.x).toBeGreaterThan(4);
  });

  it('obeys 2D gameplay rules that are not geometry (track bed, water)', () => {
    const pw = new PhysicsWorld(R);
    const terrain = new TerrainStreamer(pw, () => 0, { size: 16, cells: 16, rings: 1 });
    const cp = new CharacterPhysics(pw, { terrain, rules: (x) => x > 2 });
    const m = createMover(0, 0, 0);
    cp.place(0, 0, 0);
    for (let i = 0; i < 120; i++) stepMover(m, run(1, 0.2), 1 / 60, () => 0, undefined, cp.stepper);
    expect(m.motion.x).toBeLessThanOrEqual(2);
    expect(m.motion.z).toBeGreaterThan(0.5);
  });
});

describe('Rapier world pieces', () => {
  it('answers tops and walls like the box solids it was built from', () => {
    const pw = new PhysicsWorld(R);
    const boxes = new BoxSet();
    const props = new PropCollider();
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 40; i++) {
      const x = rnd() * 40 - 20, z = rnd() * 40 - 20, hw = 0.3 + rnd() * 2, hd = 0.3 + rnd() * 2, yaw = rnd() * 3, base = rnd() < 0.3 ? 1 + rnd() : 0, top = base + 0.3 + rnd() * 3;
      boxes.add(x, z, hw, hd, top, base, yaw);
      props.box(x, z, hw, hd, yaw, top, base);
    }
    buildStaticScene(pw, { props: props.shapes(), floor: () => 0, high: () => 0 });
    pw.flush();
    const solids = new RapierSolids(pw);
    let tops = 0, walls = 0, n = 0;
    for (let i = 0; i < 600; i++) {
      const x = rnd() * 44 - 22, z = rnd() * 44 - 22, y = rnd() * 4;
      const a = boxes.topBelow(x, z, y, 0.6), b = solids.topBelow(x, z, y, 0.6);
      if ((a === -Infinity) !== (b === -Infinity) || (Number.isFinite(a) && Math.abs(a - b) > 0.01)) tops++;
      const wa = boxes.blocks(x, z, 0.3, y + 0.6, y + 1.75), wb = solids.blocks(x, z, 0.3, y + 0.6, y + 1.75);
      if (wa !== wb) walls++;
      n++;
    }
    // the box solids test a square around the body, Rapier the real circle: rare corner cases differ
    expect(tops / n).toBeLessThan(0.01);
    expect(walls / n).toBeLessThan(0.04);
  });

  it('extrudes concave building footprints as solid prisms', () => {
    const pw = new PhysicsWorld(R);
    // an L-shaped building 6 m tall
    const poly: [number, number][] = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10], [0, 0]];
    buildStaticScene(pw, { buildings: [{ poly, base: -1, top: 6 }], floor: () => 0, high: () => 0 });
    pw.flush();
    const solids = new RapierSolids(pw);
    expect(solids.blocks(2, 2, 0.3, 0.5, 1.7)).toBe(true); // deep inside
    expect(solids.blocks(8, 8, 0.3, 0.5, 1.7)).toBe(false); // in the notch of the L
    expect(solids.topBelow(2, 8, 6.2, 0.6)).toBeCloseTo(6, 2);
    expect(solids.topBelow(8, 8, 6.2, 0.6)).toBe(-Infinity);
  });

  it('streams terrain chunks around the player and drops far ones', () => {
    const pw = new PhysicsWorld(R);
    const t = new TerrainStreamer(pw, () => 0, { size: 16, cells: 8, rings: 1 });
    t.update(0, 0, 1e6);
    expect(t.loaded).toBe(9);
    t.update(200, 0, 1e6);
    expect(t.loaded).toBe(9);
    expect(t.has(0, 0)).toBe(false);
    // a teleport: ground under the body at once
    const cp = new CharacterPhysics(pw, { terrain: t });
    const m = createMover(-500, 0, 300);
    cp.place(-500, 0, 300);
    for (let i = 0; i < 30; i++) stepMover(m, run(0, 0), 1 / 60, () => 0, undefined, cp.stepper);
    expect(Math.abs(m.motion.y)).toBeLessThan(0.05);
  });

  it('streams static colliders around the player and frees far ones', () => {
    const pw = new PhysicsWorld(R);
    const props = new PropCollider();
    for (let i = 0; i < 400; i++) props.box((i % 20) * 20 - 200, Math.floor(i / 20) * 20 - 200, 1, 1, 0, 2, 0);
    // one long wall crossing many cells: built once, freed only when no cell of it is near
    props.box(0, 30, 150, 0.3, 0, 3, 0);
    const st = new StaticStreamer(pw, staticItems({ props: props.shapes(), floor: () => 0, high: () => 0 }), 32, 1);
    st.ensure(0, 0);
    const solids = new RapierSolids(pw);
    expect(solids.blocks(0, 0, 0.3, 0.5, 1.5)).toBe(true);
    expect(solids.blocks(0, 30, 0.3, 0.5, 1.5)).toBe(true);
    for (let i = 0; i < 20; i++) st.update(0, 0, 9);
    const near = pw.colliderCount;
    expect(near).toBeLessThan(60);
    // walk east along the wall: it stays, the boxes behind go
    for (let x = 0; x <= 140; x += 8) st.update(x, 20, 9);
    pw.flush();
    expect(solids.blocks(0, 0, 0.3, 0.5, 1.5)).toBe(false);
    expect(solids.blocks(140, 30, 0.3, 0.5, 1.5)).toBe(true);
    expect(st.built).toBeGreaterThan(st.liveItems);
    expect(pw.colliderCount).toBeLessThan(70);
  });

  it('walks on a bridge deck and underneath it', () => {
    const c: Crossing = { kind: 'over', at: [0, 0], dir: [1, 0], railDir: [0, 1], halfWidth: 4, span: 10, ramp: 20, lift: 7, road: 'major', base: 0 } as unknown as Crossing;
    const onDeck = (x: number, z: number) => Math.abs(x) < 11 && Math.abs(z) <= 4.25;
    const high: FloorFn = (x, z) => (onDeck(x, z) ? 7 : 0);
    const pw = new PhysicsWorld(R);
    const terrain = new TerrainStreamer(pw, () => 0, { size: 16, cells: 32, rings: 2 });
    buildStaticScene(pw, { crossings: [c], floor: () => 0, high });
    pw.flush();
    const cp = new CharacterPhysics(pw, { terrain, floor: () => 0 });
    // on the deck, running along the road
    const top = createMover(-8, 7, 0);
    cp.place(-8, 7, 0);
    for (let i = 0; i < 60; i++) stepMover(top, run(1, 0, { sprint: false }), 1 / 60, () => 7, undefined, cp.stepper);
    expect(top.motion.y).toBeGreaterThan(6.9);
    expect(top.motion.grounded).toBe(true);
    // under it, along the tracks
    const under = createMover(0, 0, -10);
    cp.place(0, 0, -10);
    for (let i = 0; i < 90; i++) {
      terrain.update(under.motion.x, under.motion.z);
      stepMover(under, run(0, 1, { sprint: false }), 1 / 60, () => 0, undefined, cp.stepper);
    }
    expect(under.motion.z).toBeGreaterThan(-3);
    expect(Math.abs(under.motion.y)).toBeLessThan(0.05);
  });

  it('reports the player entering and leaving a sensor', () => {
    const s = scene();
    const sensors = new SensorSet(s.pw);
    sensors.addBox('gate', 4, 1, 0, 0.5, 1, 2);
    const m = createMover(0, 0, 0);
    s.cp.place(0, 0, 0);
    const seen: string[] = [];
    for (let t = 0; t < 2; t += 1 / 60) {
      s.terrain.update(m.motion.x, m.motion.z, 5000);
      stepMover(m, run(1, 0, { sprint: false }), 1 / 60, () => 0, undefined, s.cp.stepper);
      s.pw.step(1 / 60, () => s.cp.syncBody());
      for (const e of sensors.drain()) seen.push(`${e.name}:${e.inside ? 'in' : 'out'}`);
    }
    expect(seen).toEqual(['gate:in', 'gate:out']);
  });

  it('steps on a fixed clock whatever the frame rate', () => {
    const pw = new PhysicsWorld(R);
    let n = 0;
    for (let i = 0; i < 30; i++) n += pw.step(1 / 30);
    expect(n).toBe(60);
    expect(pw.step(5)).toBe(4); // a stall is capped, not replayed
  });
});

describe('knocked down on Rapier', () => {
  /** Boxes as Rapier colliders, the parkour queries on them, the ragdoll and the animator, like the game. */
  function world(build: (pw: PhysicsWorld) => void) {
    const pw = new PhysicsWorld(R);
    build(pw);
    const terrain = new TerrainStreamer(pw, () => 0, { size: 32, cells: 16, rings: 1 });
    terrain.update(0, 0, 1e6);
    pw.flush();
    const cp = new CharacterPhysics(pw, { terrain, floor: () => 0 });
    const rs = new RapierSolids(pw);
    return { pw, cp, ground: solidGround(() => 0, [rs]), blocked: solidBlocked([rs]) };
  }
  const drive = (w: ReturnType<typeof world>, m: ReturnType<typeof createMover>, frames: number, inp: (i: number) => MoveInput) => {
    const a = new Animator(), tb = new Tumble();
    const seen = new Set<string>();
    for (let i = 0; i < frames; i++) {
      const ev = stepMover(m, inp(i), 1 / 60, w.ground, w.blocked, w.cp.stepper);
      if (ev.action === 'knockdown') tb.start(m, a.pose);
      tb.step(m, 1 / 60, w.ground, w.blocked);
      a.update(m, 1 / 60, i / 60, { tumble: tb });
      w.pw.step(1 / 60, () => w.cp.syncBody());
      seen.add(m.state);
    }
    return seen;
  };

  it('sprinting into a wall knocks the body back, it gets up and keeps control', () => {
    const w = world((pw) => pw.addBox(10, 1.5, 0, 0.5, 1.5, 4, 0, { kind: 'prop', material: 'concrete' }));
    const m = createMover(-8, 0, 0, Math.PI / 2);
    let hit = false;
    const seen = drive(w, m, 60 * 7, () => run((hit ||= m.state === 'tumble') ? 0 : 1, 0));
    expect(seen.has('tumble')).toBe(true);
    expect(seen.has('getup')).toBe(true);
    expect(m.motion.x).toBeLessThan(9.5 - 0.29);
    expect(m.state).toBe('idle');
    // input works again after the recovery
    drive(w, m, 60, () => run(-1, 0));
    expect(speedOf(m)).toBeGreaterThan(3);
  });

  it('a very high drop puts the body down and it gets up and runs on', () => {
    const w = world((pw) => pw.addBox(0, 4.5, 0, 2, 4.5, 2, 0, { kind: 'prop', material: 'concrete' }));
    const m = createMover(0, 9, 0, Math.PI / 2);
    const seen = drive(w, m, 60 * 8, (i) => run(i < 40 || i > 60 * 6 ? 1 : 0, 0, { sprint: i < 40 }));
    expect(seen.has('tumble')).toBe(true);
    expect(['walk', 'jog', 'sprint']).toContain(m.state);
    expect(m.motion.y).toBeLessThan(0.05);
    expect(w.cp.rescues).toBe(0);
  });
});
