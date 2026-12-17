import { describe, expect, it } from 'vitest';
import { loadRapier } from './engine';
import { PhysicsWorld } from './physicsWorld';
import { TerrainStreamer } from './terrainStreamer';
import { CharacterPhysics } from './characterBody';
import { RapierSolids } from './rapierSolids';
import { RapierRagdoll, RAGDOLL_BONES } from './ragdoll';
import { ragdollPose } from '../ragdoll';
import { Tumble } from '../tumble';
import { RigFK } from '../../animation/fk';
import { Animator } from '../../animation/animator';
import { airPose } from '../../animation/movePoses';
import { locomotionPose } from '../../animation/locomotion';
import { JOINTS, restPose, type Joint, type Pose } from '../../animation/pose';
import { BONE_PARENT, REST_JOINTS } from '../../animation/rig';
import { createMover, speedOf, stepMover, type MoveInput } from '../../movement/movementController';
import { solidBlocked, solidGround } from '../../parkour/solids';

const R = await loadRapier();
const floor = () => 0;
const len = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

function ground(gravity = -16) {
  const pw = new PhysicsWorld(R, gravity);
  const t = new TerrainStreamer(pw, floor, { size: 32, cells: 16, rings: 1 });
  t.update(0, 0, 1e6);
  pw.flush();
  return pw;
}

const input = (over: Partial<MoveInput> = {}): MoveInput => ({
  dirX: 0, dirZ: 0, sprint: false, crouch: false, jumpHeld: false, jumpPressed: false, rollPressed: false, ...over,
});

describe('Rapier ragdoll', () => {
  it('has a body for every segment and follows the skeleton it was made from', () => {
    const p = restPose();
    locomotionPose(p, 0.3, 5.6, 0);
    const pw = ground();
    const rd = new RapierRagdoll(pw, p, 2, 1, -3, 0.7, 1, [0, 0, 0]);
    expect(RAGDOLL_BONES.length).toBe(16);
    // joint positions read from the bodies = the pose's forward kinematics
    const fk = new RigFK().apply(p);
    const c = Math.cos(0.7), s = Math.sin(0.7);
    for (const j of JOINTS) {
      const [lx, ly, lz] = fk.at(j);
      expect(len(rd.at(j), [2 + lx * c + lz * s, 1 + ly, -3 - lx * s + lz * c])).toBeLessThan(0.002);
    }
    // and back into the same pose for the mesh
    const back = restPose();
    ragdollPose(rd, 2, 1, -3, 0.7, back);
    const b = new RigFK().apply(back);
    for (const j of JOINTS) expect(len(fk.at(j), b.at(j))).toBeLessThan(0.02);
  });

  it('falls, lands and comes to rest in one piece: no explosion, jitter, spinning or ground penetration', () => {
    const p = restPose();
    airPose(p, -6, 0.5, 2, 0, false);
    const pw = ground();
    const rd = new RapierRagdoll(pw, p, 0, 2, 0, 0, 1, [3, 0, 0], [0, 0, 2], { ownsStep: true, floor });
    let lowest = Infinity;
    for (let i = 0; i < 300 && !rd.settled(); i++) {
      rd.step(1 / 60);
      lowest = Math.min(lowest, rd.lowest(floor));
      for (const j of JOINTS) for (const v of rd.at(j)) expect(Number.isFinite(v)).toBe(true);
    }
    expect(rd.settled()).toBe(true);
    expect(rd.broken).toBe(false);
    // no joint ever under the ground (the segments' surfaces keep them above it)
    expect(lowest).toBeGreaterThan(0);
    expect(rd.at('head')[1]).toBeLessThan(0.45);
    expect(rd.at('hips')[1]).toBeLessThan(0.35);
    // bones keep their lengths (the joints hold)
    for (const j of JOINTS) {
      const parent = BONE_PARENT[j];
      if (!parent || parent === 'root') continue;
      const rest = len(REST_JOINTS[j], REST_JOINTS[parent]);
      expect(Math.abs(len(rd.at(j), rd.at(parent as Joint)) - rest)).toBeLessThan(0.02);
    }
    // at rest it stays at rest: no creeping, jitter or spin over two more seconds
    const before = JOINTS.map((j) => rd.at(j));
    const corrections = rd.corrections;
    let maxW = 0;
    for (let i = 0; i < 120; i++) {
      rd.step(1 / 60);
      for (const b of rd.bodies.values()) {
        const w = b.angvel();
        maxW = Math.max(maxW, Math.hypot(w.x, w.y, w.z));
      }
    }
    JOINTS.forEach((j, k) => expect(len(rd.at(j), before[k]!)).toBeLessThan(0.02));
    expect(maxW).toBeLessThan(1);
    // at rest the safety net has nothing to do
    expect(rd.corrections).toBe(corrections);
  });

  it('knees and elbows only bend the way they can', () => {
    const pw = ground();
    const rd = new RapierRagdoll(pw, restPose(), 0, 1.5, 0, 0, 1, [0, -2, 4], [0, 0, 3], { ownsStep: true, floor });
    for (let i = 0; i < 200; i++) {
      rd.step(1 / 60);
      for (const s of ['L', 'R'] as const) {
        expect(rd.localEuler(`shin${s}`)[0]).toBeGreaterThan(-0.12);
        expect(rd.localEuler(`forearm${s}`)[0]).toBeLessThan(0.12);
      }
    }
  });

  it('active mode holds the target pose, full mode lets it go', () => {
    // in zero gravity: start with elbows and knees bent, target the straight rest pose
    const bent = restPose();
    for (const s of ['L', 'R'] as const) {
      bent.rot[`forearm${s}`][0] = -1.4;
      bent.rot[`shin${s}`][0] = 1.3;
    }
    const run = (active: boolean) => {
      const pw = new PhysicsWorld(R, 0);
      const rd = new RapierRagdoll(pw, bent, 0, 5, 0, 0, 1, [0, 0, 0], [0, 0, 0], { ownsStep: true });
      rd.setActive(active ? restPose() : null, 260);
      for (let i = 0; i < 90; i++) rd.step(1 / 60);
      return { elbow: rd.localEuler('forearmL')[0], knee: rd.localEuler('shinR')[0], mode: rd.mode };
    };
    const a = run(true), f = run(false);
    expect(a.mode).toBe('active');
    expect(Math.abs(a.elbow)).toBeLessThan(0.15);
    expect(Math.abs(a.knee)).toBeLessThan(0.15);
    expect(f.mode).toBe('full');
    expect(f.elbow).toBeLessThan(-1.2);
    expect(f.knee).toBeGreaterThan(1.1);
  });

  it('is fast enough: a full ragdoll step in a world', () => {
    const pw = ground();
    const rd = new RapierRagdoll(pw, restPose(), 0, 1.2, 0, 0, 1, [2, 0, 0], [0, 0, 2], { ownsStep: true, floor });
    const t0 = performance.now();
    for (let i = 0; i < 120; i++) rd.step(1 / 60);
    const ms = (performance.now() - t0) / 120;
    expect(ms).toBeLessThan(2);
  });
});

describe('knocked down on the Rapier ragdoll', () => {
  function scene(build: (pw: PhysicsWorld) => void) {
    const pw = ground();
    build(pw);
    pw.flush();
    const t = new TerrainStreamer(pw, floor, { size: 32, cells: 16, rings: 1 });
    t.update(0, 0, 1e6);
    const cp = new CharacterPhysics(pw, { terrain: t, floor });
    const rs = new RapierSolids(pw);
    return { pw, cp, ground: solidGround(floor, [rs]), blocked: solidBlocked([rs]) };
  }
  /** Drives the controller, the tumble on Rapier and the animator like the game does (world stepped once a frame). */
  function drive(sc: ReturnType<typeof scene>, m: ReturnType<typeof createMover>, frames: number, inp: (i: number) => MoveInput) {
    const a = new Animator(), tb = new Tumble();
    const seen = new Set<string>();
    let faceDown: boolean | null = null, rootJump = 0, modes = new Set<string>();
    let pose: Pose | null = null;
    for (let i = 0; i < frames; i++) {
      const was = m.state;
      const before = [m.motion.x, m.motion.y, m.motion.z];
      const ev = stepMover(m, inp(i), 1 / 60, sc.ground, sc.blocked, sc.cp.stepper);
      if (ev.action === 'knockdown') tb.start(m, a.pose, 1, { pw: sc.pw, floor, external: true });
      if (tb.rd && 'mode' in tb.rd) modes.add((tb.rd as RapierRagdoll).mode);
      tb.step(m, 1 / 60, sc.ground, sc.blocked);
      if (was === 'tumble' && m.state === 'getup') {
        faceDown = tb.faceDown;
        rootJump = len(before, [m.motion.x, m.motion.y, m.motion.z]);
      }
      pose = a.update(m, 1 / 60, i / 60, { tumble: tb });
      sc.pw.step(1 / 60, () => sc.cp.syncBody());
      seen.add(m.state);
    }
    return { seen, faceDown, rootJump, modes, pose, tb };
  }

  it('a very high drop: active, then full ragdoll, face down, gets up and runs on', () => {
    const sc = scene((pw) => pw.addBox(0, 4.5, 0, 2, 4.5, 2, 0, { kind: 'prop', material: 'concrete' }));
    const m = createMover(0, 9, 0, Math.PI / 2);
    const r = drive(sc, m, 60 * 8, (i) => input({ dirX: i < 40 || i > 60 * 6 ? 1 : 0, sprint: i < 40 }));
    expect(r.seen.has('tumble')).toBe(true);
    expect(r.seen.has('getup')).toBe(true);
    expect(r.modes.has('active')).toBe(true);
    expect(r.modes.has('full')).toBe(true);
    expect(r.faceDown).toBe(true);
    // no teleport at the hand-over to getting up
    expect(r.rootJump).toBeLessThan(0.4);
    expect(['walk', 'jog', 'sprint']).toContain(m.state);
    expect(speedOf(m)).toBeGreaterThan(2);
    // the ragdoll's bodies are gone once it is up
    expect(r.tb.rd).toBeNull();
    expect(sc.pw.world.bodies.len()).toBe(1); // only the player's kinematic body
  });

  it('sprinting into a wall: on the back, up again, the keys work', () => {
    const sc = scene((pw) => pw.addBox(10, 1.5, 0, 0.5, 1.5, 4, 0, { kind: 'prop', material: 'concrete' }));
    const m = createMover(-8, 0, 0, Math.PI / 2);
    let hit = false;
    const r = drive(sc, m, 60 * 9, () => input({ dirX: (hit ||= m.state === 'tumble') ? 0 : 1, sprint: true }));
    expect(r.seen.has('tumble')).toBe(true);
    expect(r.faceDown).toBe(false);
    expect(m.motion.x).toBeLessThan(9.5 - 0.29);
    expect(m.state).toBe('idle');
    const after = drive(sc, m, 60, () => input({ dirX: -1 }));
    expect(after.seen.has('tumble')).toBe(false);
    expect(speedOf(m)).toBeGreaterThan(3);
  });
});
