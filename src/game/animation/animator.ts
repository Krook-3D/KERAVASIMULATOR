import type { Mover } from '../movement/movementController';
import { PARKOUR, speedOf } from '../movement/movementController';
import { gaitShape, locomotionPose } from './locomotion';
import { airPose, climbPose, hangPose, rollPose, skidPose, slidePose, vaultPose, wallClimbPose, wallRunLegs } from './movePoses';
import { LEDGE_GAP } from '../parkour/moves';
import type { Tumble } from '../physics/tumble';
import { getupPose } from './getup';
import { blendToward, clamp01, copyPose, restPose, type Pose } from './pose';

/**
 * Turns the movement controller's state into a body pose every frame: the
 * gait cycle for walking and running (feet planted, no sliding), the move
 * poses for everything else, and short cross-fades between them so a change
 * of state never snaps. Also says how to turn the whole body (a roll's spin,
 * a slide's lean back, a wall run's tilt).
 */
export interface BodyTurn {
  /** Pitch (rad, + forward) and roll (rad) of the whole body around its middle. */
  pitch: number;
  roll: number;
}

/** How fast each kind of change blends (1/s): quick into moves, softer back to running. */
const BLEND = { toMove: 22, toAir: 14, toGait: 12, gait: 30 };

export class Animator {
  readonly pose = restPose();
  private target = restPose();
  /** Gait cycle phase (cycles, the left leg's). */
  phase = 0;
  private last: string = 'idle';
  private sinceChange = 1;
  /** Steps taken (each half cycle), for footstep sounds. */
  steps = 0;
  private lastHalf = 0;
  /** Smoothed speed for the gait (m/s), so a stop eases the legs together. */
  private gaitSpeed = 0;
  turn: BodyTurn = { pitch: 0, roll: 0 };

  /**
   * `lean`: extra forward lean (rad) from the caller (acceleration, slope).
   * `airHeight`: height over the ground below while in the air (m).
   * `scale`: the character's size against the rig (1 = 1.7 m tall), so hands meet tops and ledges.
   */
  update(m: Mover, dt: number, t: number, opts: { lean?: number; airHeight?: number; scale?: number; tumble?: Tumble } = {}): Pose {
    const sc = opts.scale ?? 1;
    const st = m.state;
    const sp = speedOf(m);
    const key = m.trav ? `trav:${m.trav.kind}` : st;
    if (key !== this.last) {
      this.last = key;
      this.sinceChange = 0;
    } else this.sinceChange += dt;

    // the gait keeps cycling with the speed on the ground, so leaving a move picks the stride up where it is
    const grounded = m.motion.grounded && !m.trav;
    const gaitWanted = grounded && (st === 'idle' || st === 'walk' || st === 'jog' || st === 'sprint' || st === 'land' || st === 'crouch');
    this.gaitSpeed += ((gaitWanted || st === 'wallrun' ? sp : 0) - this.gaitSpeed) * Math.min(1, dt * 10);
    const g = gaitShape(this.gaitSpeed);
    this.phase += dt * g.rate * 0.5;
    const half = Math.floor(this.phase * 2);
    if (half !== this.lastHalf) {
      this.lastHalf = half;
      if (gaitWanted && sp > 0.5) this.steps++;
    }

    const out = this.target;
    locomotionPose(out, this.phase, this.gaitSpeed, t, opts.lean ?? 0);
    const turn: BodyTurn = { pitch: 0, roll: 0 };
    const tr = m.trav;
    const down = st === 'tumble' && opts.tumble?.rd;
    if (down) {
      // the ragdoll has the body: show it as it is
      copyPose(out, opts.tumble!.pose);
    } else if (st === 'getup' && opts.tumble) {
      getupPose(out, clamp01(m.stateTime / PARKOUR.getupTime), opts.tumble.faceDown, opts.tumble.from, t);
    } else if (tr) {
      const k = clamp01(tr.t / tr.dur);
      const dx = tr.dir[0], dz = tr.dir[1];
      const edgeFwd = ((tr.edge[0] - m.motion.x) * dx + (tr.edge[1] - m.motion.z) * dz) / sc;
      const topUp = (tr.top - m.motion.y) / sc;
      if (tr.kind === 'vault' || tr.kind === 'kong') vaultPose(out, k, tr.kind === 'kong', edgeFwd, topUp, tr.hold ?? [0.38, 0.62]);
      else if (tr.kind === 'wallClimb') wallClimbPose(out, k, edgeFwd, topUp);
      else climbPose(out, k, edgeFwd, topUp, tr.kind);
    } else if (st === 'hang' && m.ledge) {
      hangPose(out, LEDGE_GAP / sc, (m.ledge.top - m.motion.y) / sc, t);
    } else if (st === 'roll') {
      const k = clamp01(m.stateTime / PARKOUR.rollTime);
      rollPose(out, Math.min(1, Math.sin(Math.PI * k) * 2.2));
      // a full forward turn, eased in and out
      turn.pitch = Math.PI * 2 * (k * k * (3 - 2 * k));
    } else if (st === 'slide') {
      slidePose(out, clamp01(m.stateTime / 0.12), t);
      turn.pitch = -0.2;
    } else if (st === 'skid') {
      skidPose(out, m.stateTime);
    } else if (st === 'wallrun' && m.wall) {
      wallRunLegs(out, m.wall.side, t);
      turn.roll = -m.wall.side * 0.45;
    } else if (!m.motion.grounded) {
      airPose(out, m.motion.vy, m.motion.airTime, opts.airHeight ?? 1, t, m.sprintTakeoff);
    }

    // cross-fade: fast into a move, a little softer back into the gait
    const into = tr || st === 'hang' || st === 'roll' || st === 'slide' || st === 'wallrun' || st === 'skid';
    // down and getting up the pose is already continuous (it starts from the body's own shape)
    const direct = down || (st === 'getup' && !!opts.tumble);
    const rate = into ? BLEND.toMove : !m.motion.grounded ? BLEND.toAir : this.sinceChange < 0.25 ? BLEND.toGait : BLEND.gait;
    blendToward(this.pose, out, direct ? 1 : Math.min(1, dt * rate));
    // the roll's spin is not blended (a whole turn), the rest is
    this.turn = {
      pitch: st === 'roll' ? turn.pitch : this.turn.pitch + (turn.pitch - this.turn.pitch) * Math.min(1, dt * 14),
      roll: this.turn.roll + (turn.roll - this.turn.roll) * Math.min(1, dt * 10),
    };
    return this.pose;
  }

  /** Jump straight to the current target (a teleport or a cutscene ending). */
  snap() {
    blendToward(this.pose, this.target, 1);
  }
}


