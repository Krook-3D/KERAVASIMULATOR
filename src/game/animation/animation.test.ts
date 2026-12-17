import { describe, expect, it } from 'vitest';
import { createMover, stepMover, type MoveInput } from '../movement/movementController';
import { PARKOUR } from '../movement/movementController';
import { BoxSet, solidBlocked, solidGround } from '../parkour/solids';
import { PK } from '../parkour/moves';
import { Animator } from './animator';
import { armIK, RigFK } from './fk';
import { footAt, gaitShape, locomotionPose } from './locomotion';
import { JOINTS, restPose, type Pose } from './pose';

const input = (over: Partial<MoveInput> = {}): MoveInput => ({
  dirX: 0, dirZ: 0, sprint: false, crouch: false, jumpHeld: false, jumpPressed: false, rollPressed: false, ...over,
});
const fk = new RigFK();

describe('rig kinematics', () => {
  it('arm IK puts the wrist where asked, also with the chest leaning', () => {
    for (const lean of [0, 0.4]) {
      for (const [f, d] of [[0.2, 0.3], [0.35, -0.2], [0.1, 0.45]] as const) {
        const p = restPose();
        p.rot.spine[0] = lean;
        fk.apply(p);
        const sh = fk.at('upperArmL');
        const ik = armIK(f, d, lean);
        p.rot.upperArmL[0] = ik.upperX;
        p.rot.forearmL[0] = ik.foreX;
        fk.apply(p);
        const w = fk.at('handL');
        expect(w[2] - sh[2]).toBeCloseTo(f, 2);
        expect(sh[1] - w[1]).toBeCloseTo(d, 2);
        // the elbow bends forward, never backwards
        expect(ik.foreX).toBeLessThanOrEqual(0);
      }
    }
  });
});

describe('gait cycle', () => {
  it('the planted foot stays still on the ground while the body moves (no foot sliding)', () => {
    for (const speed of [1.4, PARKOUR.jog, PARKOUR.sprint]) {
      const g = gaitShape(speed);
      const p = restPose();
      const dt = 1 / 240;
      let phase = 0.02, bodyZ = 0;
      let prev: number | null = null, maxSlip = 0;
      for (let i = 0; i < 400; i++) {
        locomotionPose(p, phase, speed, 0);
        fk.apply(p);
        const foot = fk.at('footL');
        const worldZ = bodyZ + foot[2];
        const inStance = ((phase % 1) + 1) % 1 < g.duty - 0.02 && ((phase % 1) + 1) % 1 > 0.02;
        if (inStance && prev !== null) maxSlip = Math.max(maxSlip, Math.abs(worldZ - prev) / dt);
        prev = inStance ? worldZ : null;
        // the planted ankle is at ankle height over the ground
        if (inStance) expect(foot[1]).toBeCloseTo(0.085, 1);
        phase += dt * g.rate * 0.5;
        bodyZ += speed * dt;
      }
      // well under 5 % of the running speed
      expect(maxSlip).toBeLessThan(speed * 0.05 + 0.05);
    }
  });
  it('the swinging foot clears the ground', () => {
    const g = gaitShape(PARKOUR.jog);
    const hipDown = 0.8;
    for (let w = 0.1; w < 0.9; w += 0.05) {
      const f = footAt(g, g.duty + (1 - g.duty) * w, hipDown);
      expect(f.down).toBeLessThan(hipDown - 0.02);
    }
  });
  it('a sprint takes longer, higher steps than a walk', () => {
    const w = gaitShape(1.4), s = gaitShape(PARKOUR.sprint);
    // step length = distance per step
    expect(PARKOUR.sprint / s.rate).toBeGreaterThan(2 * (1.4 / w.rate));
    expect(s.lift).toBeGreaterThan(w.lift);
    expect(s.duty).toBeLessThan(0.5);
    expect(w.duty).toBeGreaterThan(0.5);
  });
});

describe('animator', () => {
  const run = (m: ReturnType<typeof createMover>, a: Animator, frames: number, inp: (i: number) => MoveInput, ground = solidGround(() => 0, []), blocked = solidBlocked([])) => {
    let maxJump = 0;
    const before = restPose();
    for (let i = 0; i < frames; i++) {
      stepMover(m, inp(i), 1 / 60, ground, blocked);
      for (const j of JOINTS) for (const c of [0, 1, 2] as const) before.rot[j][c] = a.pose.rot[j][c];
      a.update(m, 1 / 60, i / 60);
      for (const j of JOINTS) for (const c of [0, 1, 2] as const) maxJump = Math.max(maxJump, Math.abs(a.pose.rot[j][c] - before.rot[j][c]));
    }
    return maxJump;
  };
  it('no joint snaps between frames when starting, stopping, jumping and landing', () => {
    const m = createMover(0, 0, 0), a = new Animator();
    const jump = run(m, a, 400, (i) => input({ dirX: i < 300 ? 1 : 0, sprint: i > 60 && i < 300, jumpPressed: i === 150, jumpHeld: i > 150 && i < 170 }));
    // at 60 fps no joint turns more than about 0.45 rad in a frame (a fast running swing is ~0.25)
    expect(jump).toBeLessThan(0.45);
  });
  it('hands reach the top of a wall while vaulting it', () => {
    const b = new BoxSet().add(0, 0, 0.3, 5, 1.0);
    const ground = solidGround(() => 0, [b]), blocked = solidBlocked([b]);
    const m = createMover(-15, 0, 0), a = new Animator();
    let pressed = false, best = Infinity;
    for (let i = 0; i < 600 && m.motion.x < 3; i++) {
      const press = !pressed && m.motion.x > -1.6;
      if (press) pressed = true;
      stepMover(m, input({ dirX: 1, sprint: true, jumpPressed: press }), 1 / 60, ground, blocked);
      a.update(m, 1 / 60, i / 60);
      if (m.state === 'vault' && Math.abs(m.motion.x) < 0.35) {
        fk.apply(a.pose);
        const h = fk.at('handL');
        // hand height in the world against the wall's top (the body faces +x here: body z is world x)
        best = Math.min(best, Math.abs(m.motion.y + h[1] - 1.0));
      }
    }
    expect(best).toBeLessThan(0.12);
  });
  it('hanging hands are at the ledge', () => {
    const b = new BoxSet().add(3, 0, 2.5, 3, 2.9);
    const ground = solidGround(() => 0, [b]), blocked = solidBlocked([b]);
    const m = createMover(0.1, 0, 0), a = new Animator();
    let grabbed = false;
    for (let i = 0; i < 200 && !(m.state === 'hang' && m.stateTime > 0.4); i++) {
      // jump up to the ledge, then let go of the keys and just hang
      if (m.state === 'hang') grabbed = true;
      stepMover(m, grabbed ? input() : input({ dirX: 1, jumpPressed: i === 0, jumpHeld: true }), 1 / 60, ground, blocked);
      a.update(m, 1 / 60, i / 60);
    }
    expect(m.state).toBe('hang');
    fk.apply(a.pose);
    const h = fk.at('handR');
    expect(m.motion.y + h[1]).toBeCloseTo(2.9, 1);
    expect(m.motion.y).toBeCloseTo(2.9 - PK.hang, 6);
  });
  it('counts a step for every footfall while running', () => {
    const m = createMover(0, 0, 0), a = new Animator();
    run(m, a, 240, () => input({ dirX: 1 }));
    // ~3 steps/s at a jog for most of 4 s
    expect(a.steps).toBeGreaterThan(9);
    expect(a.steps).toBeLessThan(15);
  });
});

/** Keeps the type import used (Pose shape checked by tsc). */
export type _P = Pose;
