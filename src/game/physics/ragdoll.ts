import * as THREE from 'three';
import type { BlockedFn, GroundFn } from '../movement/groundMotion';
import { RigFK } from '../animation/fk';
import { JOINTS, type Joint, type Pose } from '../animation/pose';
import { BONE_PARENT, REST_JOINTS } from '../animation/rig';

/**
 * A small position-based (Verlet) ragdoll: one particle per joint of the rig,
 * kept together by distance constraints along the bones and across the
 * torso, with soft limits so knees and elbows bend the right way. It falls
 * under gravity, lands on the same ground function the player stands on and
 * stops at the same walls. Turned back into a pose (bone rotations) every
 * frame, so the skinned mesh follows it. No physics library: ~17 particles
 * and ~40 constraints are a few microseconds a step.
 */

const GRAVITY = 18;
const ITERATIONS = 8;
const SUBSTEP = 1 / 120;

/** Particle radius by joint (m, at scale 1): how far it stays off the ground. */
const RADIUS: Partial<Record<Joint, number>> = { head: 0.11, handL: 0.045, handR: 0.045, footL: 0.06, footR: 0.06, chest: 0.11, spine: 0.1, hips: 0.1 };
const radiusOf = (j: Joint) => RADIUS[j] ?? 0.07;

/** Extra struts that keep the torso a rigid box. */
const BRACES: [Joint, Joint][] = [
  ['thighL', 'thighR'], ['upperArmL', 'upperArmR'], ['thighL', 'spine'], ['thighR', 'spine'],
  ['upperArmL', 'neck'], ['upperArmR', 'neck'], ['upperArmL', 'spine'], ['upperArmR', 'spine'],
  ['hips', 'chest'], ['chest', 'head'], ['thighL', 'chest'], ['thighR', 'chest'], ['spine', 'neck'],
  ['thighL', 'upperArmL'], ['thighR', 'upperArmR'],
];
/** Limbs can't fold shut: shoulder–wrist and hip–ankle at least this long (fraction of the straight limb). */
const MIN_FOLD: [Joint, Joint, number][] = [
  ['upperArmL', 'handL', 0.35], ['upperArmR', 'handR', 0.35], ['thighL', 'footL', 0.4], ['thighR', 'footR', 0.4],
  // and the head doesn't fold into the chest
  ['head', 'spine', 0.85],
];

interface Link {
  a: number;
  b: number;
  len: number;
  /** Only pushes apart (a limit), never pulls together. */
  min: boolean;
}

const IDX = new Map<Joint, number>(JOINTS.map((j, i) => [j, i]));
const ix = (j: Joint) => IDX.get(j)!;

export class Ragdoll {
  /** World positions now and one substep ago (x, y, z per joint). */
  readonly pos = new Float64Array(JOINTS.length * 3);
  readonly prev = new Float64Array(JOINTS.length * 3);
  private links: Link[] = [];
  private acc = 0;
  /** Seconds simulated, and seconds everything has been nearly still. */
  t = 0;
  still = 0;
  readonly scale: number;
  private v = new THREE.Vector3();

  /**
   * Starts from a pose at a place: root at (x, y, z) facing `yaw`, scaled,
   * every joint moving with velocity `vel` (m/s). `spin` adds a turn: the
   * upper body gets extra velocity `spin` (m/s, world) to tip it over.
   */
  constructor(pose: Pose, x: number, y: number, z: number, yaw: number, scale: number, vel: [number, number, number], spin: [number, number, number] = [0, 0, 0]) {
    this.scale = scale;
    const fk = new RigFK().apply(pose);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    JOINTS.forEach((j, i) => {
      const [lx, ly, lz] = fk.at(j);
      // body space (+z forward) to world: yaw turns +z towards (sin yaw, cos yaw)
      const wx = x + (lx * c + lz * s) * scale, wy = y + ly * scale, wz = z + (-lx * s + lz * c) * scale;
      // how far up the body the joint is (0 feet … 1 head) decides how much of the spin it gets
      const up = Math.max(0, Math.min(1, (ly - 0.5) / 1.1));
      const vx = vel[0] + spin[0] * up, vy = vel[1] + spin[1] * up, vz = vel[2] + spin[2] * up;
      this.pos.set([wx, wy, wz], i * 3);
      this.prev.set([wx - vx * SUBSTEP, wy - vy * SUBSTEP, wz - vz * SUBSTEP], i * 3);
    });
    // lengths from the rest rig, so the body keeps its proportions whatever pose it started in
    const restLen = (a: Joint, b: Joint) => Math.hypot(...([0, 1, 2] as const).map((k) => REST_JOINTS[a][k] - REST_JOINTS[b][k])) * scale;
    const curLen = (a: Joint, b: Joint) => this.dist(ix(a), ix(b));
    for (const j of JOINTS) {
      const p = BONE_PARENT[j];
      if (p && p !== 'root') this.links.push({ a: ix(p), b: ix(j), len: restLen(p, j), min: false });
    }
    // braces keep the torso as it is now (it is rigid, so now is rest)
    for (const [a, b] of BRACES) this.links.push({ a: ix(a), b: ix(b), len: curLen(a, b), min: false });
    for (const [a, b, f] of MIN_FOLD) this.links.push({ a: ix(a), b: ix(b), len: restLen(a, b) * f, min: true });
  }

  private dist(a: number, b: number) {
    const p = this.pos;
    return Math.hypot(p[a * 3]! - p[b * 3]!, p[a * 3 + 1]! - p[b * 3 + 1]!, p[a * 3 + 2]! - p[b * 3 + 2]!);
  }

  at(j: Joint): [number, number, number] {
    const i = ix(j) * 3;
    return [this.pos[i]!, this.pos[i + 1]!, this.pos[i + 2]!];
  }

  /** Fastest joint speed over the last substep (m/s). */
  maxSpeed() {
    let m = 0;
    for (let i = 0; i < JOINTS.length; i++) {
      const k = i * 3;
      m = Math.max(m, Math.hypot(this.pos[k]! - this.prev[k]!, this.pos[k + 1]! - this.prev[k + 1]!, this.pos[k + 2]! - this.prev[k + 2]!) / SUBSTEP);
    }
    return m;
  }

  /** Advances the simulation by dt (fixed substeps inside, so the result doesn't depend on the frame rate). */
  step(dt: number, ground: GroundFn, blocked?: BlockedFn) {
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= SUBSTEP) {
      this.acc -= SUBSTEP;
      this.substep(ground, blocked);
      this.t += SUBSTEP;
      if (this.maxSpeed() < 0.35) this.still += SUBSTEP;
      else this.still = 0;
    }
  }

  /** At rest on the ground (or simulated long enough that it should be). */
  settled() {
    return (this.t > 0.7 && this.still > 0.3) || this.t > 3;
  }

  private substep(ground: GroundFn, blocked?: BlockedFn) {
    const p = this.pos, q = this.prev, h = SUBSTEP;
    const n = JOINTS.length;
    // integrate
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      for (let c = 0; c < 3; c++) {
        const x = p[k + c]!;
        const v = (x - q[k + c]!) * 0.998;
        q[k + c] = x;
        p[k + c] = x + v + (c === 1 ? -GRAVITY * h * h : 0);
      }
    }
    for (let it = 0; it < ITERATIONS; it++) {
      for (const l of this.links) {
        const a = l.a * 3, b = l.b * 3;
        const dx = p[b]! - p[a]!, dy = p[b + 1]! - p[a + 1]!, dz = p[b + 2]! - p[a + 2]!;
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        if (l.min && d >= l.len) continue;
        const f = ((d - l.len) / d) * 0.5;
        p[a] = p[a]! + dx * f; p[a + 1] = p[a + 1]! + dy * f; p[a + 2] = p[a + 2]! + dz * f;
        p[b] = p[b]! - dx * f; p[b + 1] = p[b + 1]! - dy * f; p[b + 2] = p[b + 2]! - dz * f;
      }
      this.hinges();
      if (it === ITERATIONS - 1 || it % 2 === 1) this.collide(ground, blocked);
    }
  }

  /** Knees bend forward, elbows backward: push a joint that went the wrong way back over the line. */
  private hinges() {
    const p = this.pos;
    const get = (j: Joint) => ix(j) * 3;
    const hips = get('hips'), tl = get('thighL'), tr = get('thighR'), sp = get('spine');
    // body frame: left (+x), up, forward = left × up
    const lx = p[tl]! - p[tr]!, ly = p[tl + 1]! - p[tr + 1]!, lz = p[tl + 2]! - p[tr + 2]!;
    const ux = p[sp]! - p[hips]!, uy = p[sp + 1]! - p[hips + 1]!, uz = p[sp + 2]! - p[hips + 2]!;
    let fx = ly * uz - lz * uy, fy = lz * ux - lx * uz, fz = lx * uy - ly * ux;
    const fl = Math.hypot(fx, fy, fz) || 1;
    fx /= fl; fy /= fl; fz /= fl;
    const bend = (root: Joint, mid: Joint, end: Joint, sign: number, margin: number) => {
      const a = get(root), m = get(mid), e = get(end);
      const cx = (p[a]! + p[e]!) / 2, cy = (p[a + 1]! + p[e + 1]!) / 2, cz = (p[a + 2]! + p[e + 2]!) / 2;
      const d = ((p[m]! - cx) * fx + (p[m + 1]! - cy) * fy + (p[m + 2]! - cz) * fz) * sign;
      if (d >= margin) return;
      const push = (margin - d) * sign * 0.5;
      p[m] = p[m]! + fx * push; p[m + 1] = p[m + 1]! + fy * push; p[m + 2] = p[m + 2]! + fz * push;
      // the ends give a little the other way
      for (const k of [a, e]) {
        p[k] = p[k]! - fx * push * 0.25; p[k + 1] = p[k + 1]! - fy * push * 0.25; p[k + 2] = p[k + 2]! - fz * push * 0.25;
      }
    };
    bend('thighL', 'shinL', 'footL', 1, 0.015 * this.scale);
    bend('thighR', 'shinR', 'footR', 1, 0.015 * this.scale);
    bend('upperArmL', 'forearmL', 'handL', -1, 0.0);
    bend('upperArmR', 'forearmR', 'handR', -1, 0.0);
  }

  private collide(ground: GroundFn, blocked?: BlockedFn) {
    const p = this.pos, q = this.prev;
    for (let i = 0; i < JOINTS.length; i++) {
      const k = i * 3;
      const r = radiusOf(JOINTS[i]!) * this.scale;
      // walls: a joint can't go through something solid at its height (to: where it is now, from: where it was)
      if (blocked && blocked(p[k]!, p[k + 2]!, q[k]!, q[k + 2]!, p[k + 1]! - r, 2 * r)) {
        p[k] = q[k]!;
        p[k + 2] = q[k + 2]!;
      }
      const g = ground(p[k]!, p[k + 2]!, p[k + 1]! + 0.3) + r;
      if (p[k + 1]! < g) {
        p[k + 1] = g;
        // on the ground: no bounce, and friction takes most of the sliding
        q[k + 1] = Math.max(q[k + 1]!, g);
        q[k] = p[k]! - (p[k]! - q[k]!) * 0.55;
        q[k + 2] = p[k + 2]! - (p[k + 2]! - q[k + 2]!) * 0.55;
      }
    }
  }

  /** Lowest point of the body over the ground (m), for checks. */
  lowest(ground: GroundFn) {
    let m = Infinity;
    for (let i = 0; i < JOINTS.length; i++) {
      const k = i * 3;
      m = Math.min(m, this.pos[k + 1]! - ground(this.pos[k]!, this.pos[k + 2]!, this.pos[k + 1]! + 0.3));
    }
    return m;
  }

  /** How the body lies: face down or up, the head's direction on the ground (unit x, z), and the hips. */
  lying(): { faceDown: boolean; head: [number, number]; hips: [number, number, number] } {
    const hips = this.at('hips'), neck = this.at('neck'), tl = this.at('thighL'), tr = this.at('thighR');
    const u = this.v.set(neck[0] - hips[0], neck[1] - hips[1], neck[2] - hips[2]);
    const l = new THREE.Vector3(tl[0] - tr[0], tl[1] - tr[1], tl[2] - tr[2]);
    const f = new THREE.Vector3().crossVectors(l, u);
    const hl = Math.hypot(u.x, u.z) || 1;
    return { faceDown: f.y < 0, head: [u.x / hl, u.z / hl], hips };
  }
}

// ---- particles back to a pose ----

const tmpQ = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();
const e = new THREE.Euler();

function frameQuat(out: THREE.Quaternion, left: THREE.Vector3, up: THREE.Vector3) {
  const y = up.clone().normalize();
  const x = left.clone().sub(y.clone().multiplyScalar(left.dot(y))).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  tmpM.makeBasis(x, y, z);
  return out.setFromRotationMatrix(tmpM);
}

/**
 * Writes the ragdoll's shape into `out` as seen from a root at (x, y, z)
 * facing `yaw` (the same convention as the rig: +z forward), so the skinned
 * mesh can show it.
 */
export function ragdollPose(rd: Pick<Ragdoll, 'at' | 'scale'>, x: number, y: number, z: number, yaw: number, out: Pose) {
  const sc = rd.scale;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  // world → body space
  const local = (j: Joint) => {
    const [wx, wy, wz] = rd.at(j);
    const dx = (wx - x) / sc, dy = (wy - y) / sc, dz = (wz - z) / sc;
    return new THREE.Vector3(dx * c - dz * s, dy, dx * s + dz * c);
  };
  const P = {} as Record<Joint, THREE.Vector3>;
  for (const j of JOINTS) P[j] = local(j);
  const sub = (a: Joint, b: Joint) => P[a].clone().sub(P[b]);
  const world = {} as Record<Joint, THREE.Quaternion>;

  // the torso's frames from its triangles; the rest rig's frames are the identity
  world.hips = frameQuat(new THREE.Quaternion(), sub('thighL', 'thighR'), sub('spine', 'hips'));
  world.chest = frameQuat(new THREE.Quaternion(), sub('upperArmL', 'upperArmR'), sub('neck', 'chest'));
  world.spine = frameQuat(new THREE.Quaternion(), sub('thighL', 'thighR').add(sub('upperArmL', 'upperArmR')), sub('chest', 'spine'));
  world.neck = frameQuat(new THREE.Quaternion(), sub('upperArmL', 'upperArmR'), sub('head', 'neck'));
  world.head = world.neck.clone();

  // limbs: turn the rest bone direction (in the parent's frame) onto the current one
  const limb = (j: Joint, child: Joint) => {
    const parent = BONE_PARENT[j] as Joint;
    const pq = world[parent];
    const rest = new THREE.Vector3(...REST_JOINTS[child]).sub(new THREE.Vector3(...REST_JOINTS[j])).normalize().applyQuaternion(pq);
    const now = sub(child, j).normalize();
    world[j] = new THREE.Quaternion().setFromUnitVectors(rest, now).multiply(pq);
  };
  for (const sd of ['L', 'R'] as const) {
    limb(`thigh${sd}`, `shin${sd}`);
    limb(`shin${sd}`, `foot${sd}`);
    world[`foot${sd}`] = world[`shin${sd}`].clone();
    limb(`upperArm${sd}`, `forearm${sd}`);
    limb(`forearm${sd}`, `hand${sd}`);
    world[`hand${sd}`] = world[`forearm${sd}`].clone();
  }
  // local rotation = parent⁻¹ · world
  for (const j of JOINTS) {
    const parent = BONE_PARENT[j];
    if (!parent || parent === 'root') tmpQ.copy(world[j]);
    else tmpQ.copy(world[parent as Joint]).invert().multiply(world[j]);
    e.setFromQuaternion(tmpQ, 'XYZ');
    const r = out.rot[j];
    r[0] = e.x;
    r[1] = e.y;
    r[2] = e.z;
  }
  out.hipsX = P.hips.x;
  out.hipsY = P.hips.y;
  out.hipsZ = P.hips.z;
}
