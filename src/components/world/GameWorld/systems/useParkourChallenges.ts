import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type * as THREE from 'three';
import { sfx } from '../../../../audio';
import type { MoveEvents, Mover } from '../../../../game/movement/movementController';
import { speedOf } from '../../../../game/movement/movementController';
import { startRun, stepRun, townCourse, yardCourses, type Course, type Medal, type Run } from '../../../../game/parkour/challenges';
import { Flow, MOVE_NAMES } from '../../../../game/parkour/flow';
import { loadRecords, recordRun, type CourseRecord } from '../../../../game/parkour/records';
import { solidGround } from '../../../../game/parkour/solids';
import type { WorldXZ } from '../../../../game/world/projection';
import type { ControlState } from '../../controls';
import type { WorldSetup } from '../useWorldSetup';

/** Standing this close to a course's start (m) offers it. */
const START_RADIUS = 2.2;
/** Further than this from the next gate (m) and the run is called off. */
const LOST_DIST = 140;

export interface ChallengeHudState {
  /** Standing at a course's start: what it is and your best. */
  offer: { course: Course; record: CourseRecord | null } | null;
  run: { name: string; state: Run['state']; countdown: number; time: number; gate: number; gates: number; hint: string | null; dist: number; falls: number; style: number } | null;
  result: { name: string; time: number; medal: Medal | null; style: number; bestTime: boolean; bestStyle: boolean; first: boolean; record: CourseRecord; medals: [number, number, number] } | null;
  /** The style chain going on, and the last one that ended. */
  chain: { moves: string[]; points: number; mult: number } | null;
  lastChain: { points: number; lost: boolean; age: number } | null;
  /** Style points banked this session outside courses. */
  freeTotal: number;
}

const storage = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/**
 * Parkour courses and style points in the world: offers a course at its
 * start ring (E starts it), runs the countdown (input held), the clock, the
 * gates and R back to the last gate, scores moves into style chains, and
 * keeps records. Fed every frame by the player controller (onMove).
 */
export function useParkourChallenges(opts: {
  w: WorldSetup;
  inWorld: boolean;
  positionRef: MutableRefObject<THREE.Vector3>;
  controlRef: MutableRefObject<ControlState>;
  blocked: boolean;
}) {
  const { w, inWorld, positionRef, controlRef, blocked } = opts;

  const courses = useMemo((): Course[] => {
    if (!w.terrain || !w.solids) return [];
    const terrain = w.terrain;
    const base = (x: number, z: number, y: number) => (w.groundBelow ? w.groundBelow(x, z, y) : terrain.groundAt(x, z));
    const ground = solidGround(base, w.solids);
    const list = yardCourses(ground);
    const door = w.doors?.['station-town'];
    if (door && w.npcPassable) {
      // the goal: just outside the station's town-side door
      const goal: WorldXZ = [door.at[0] + door.outward[0] * 6, door.at[1] + door.outward[1] * 6];
      const t = townCourse((x, z) => base(x, z, terrain.groundAt(x, z) + 0.5), w.npcPassable, goal);
      if (t) list.push(t);
    }
    return list;
  }, [w.terrain, w.solids, w.groundBelow, w.doors, w.npcPassable]);

  const run = useRef<Run | null>(null);
  const flow = useRef(new Flow());
  const clock = useRef(0);
  const offer = useRef<Course | null>(null);
  const result = useRef<ChallengeHudState['result']>(null);
  const resultAt = useRef(0);
  const [hold, setHold] = useState(false);
  const [hud, setHud] = useState<ChallengeHudState>({ offer: null, run: null, result: null, chain: null, lastChain: null, freeTotal: 0 });
  const [active, setActive] = useState<Run | null>(null);

  const scoring = () => run.current?.flow ?? flow.current;

  /** Every frame from the player controller. */
  const onMove = useCallback((ev: MoveEvents, m: Mover, dt: number) => {
    clock.current += dt;
    const t = clock.current;
    const f = scoring();
    if (ev.action === 'knockdown') {
      f.lose(t);
      if (run.current?.state === 'running') run.current.falls++;
    } else if (ev.action && ev.action !== 'drop') {
      f.add(ev.action, t);
    }
    if (ev.landing === 'roll') f.add('rollLanding', t);
    const mo = m.motion;
    const moving = !mo.grounded || speedOf(m) > 2.6 || !!m.trav || m.state === 'hang';
    f.step(t, dt, moving);

    const r = run.current;
    if (r) {
      for (const e of stepRun(r, dt, mo.x, mo.y, mo.z, m.yaw)) {
        if (e.type === 'go') {
          setHold(false);
          sfx('toast');
        } else if (e.type === 'gate') sfx('coin');
        else if (e.type === 'finish') {
          const rec = recordRun(storage(), r.course.id, e.time, e.style, e.medal);
          result.current = { name: r.course.name, time: e.time, medal: e.medal, style: e.style, bestTime: rec.bestTime, bestStyle: rec.bestStyle, first: rec.first, record: rec.records.courses[r.course.id]!, medals: r.course.medals };
          resultAt.current = t;
          sfx('register');
          run.current = null;
          setActive(null);
        }
      }
      const g = r.course.gates[r.next];
      if (r.state === 'running' && g && Math.hypot(mo.x - g.x, mo.z - g.z) > LOST_DIST) {
        run.current = null;
        setActive(null);
      }
    }
    // standing at a start, nothing running: offer that course
    offer.current = null;
    if (!run.current)
      for (const c of courses)
        if (Math.hypot(mo.x - c.start.x, mo.z - c.start.z) < START_RADIUS) offer.current = c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courses]);

  const begin = useCallback((c: Course) => {
    const p = positionRef.current;
    p.set(c.start.x, p.y, c.start.z);
    // the camera behind the runner, looking down the course
    controlRef.current.yaw = Math.atan2(-Math.sin(c.start.yaw), -Math.cos(c.start.yaw));
    run.current = startRun(c, p.y);
    result.current = null;
    setActive(run.current);
    setHold(true);
    sfx('click');
  }, [positionRef, controlRef]);

  const cancel = useCallback(() => {
    run.current = null;
    setActive(null);
    setHold(false);
  }, []);

  // E at a start begins the course; Backspace calls a run off
  useEffect(() => {
    if (!inWorld) return;
    const down = (e: KeyboardEvent) => {
      if (e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'KeyE' && offer.current && !run.current && !blocked) begin(offer.current);
      else if (e.code === 'Backspace' && run.current) cancel();
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [inWorld, blocked, begin, cancel]);

  // leaving the world (a door, a cutscene) ends a run
  useEffect(() => {
    if (!inWorld) cancel();
  }, [inWorld, cancel]);

  // the HUD reads the refs ten times a second
  useEffect(() => {
    const id = window.setInterval(() => {
      const r = run.current, f = scoring(), t = clock.current;
      const p = positionRef.current;
      const g = r ? r.course.gates[r.next] : null;
      const recs = offer.current ? loadRecords(storage()).courses : null;
      setHud({
        offer: offer.current && !result.current ? { course: offer.current, record: recs?.[offer.current.id] ?? null } : null,
        run: r ? { name: r.course.name, state: r.state, countdown: r.countdown, time: r.time, gate: r.next, gates: r.course.gates.length, hint: g?.hint ?? null, dist: g ? Math.hypot(p.x - g.x, p.z - g.z) : 0, falls: r.falls, style: r.flow.total + Math.round(r.flow.chainPoints * r.flow.mult) } : null,
        result: result.current && t - resultAt.current < 9 ? result.current : null,
        chain: f.chain.length ? { moves: f.chain.slice(-4).map((m) => MOVE_NAMES[m.kind] ?? m.kind), points: Math.round(f.chainPoints * f.mult), mult: f.mult } : null,
        lastChain: f.lastChain && t - f.lastChain.at < 2.2 ? { points: f.lastChain.points, lost: f.lastChain.lost, age: t - f.lastChain.at } : null,
        freeTotal: flow.current.total,
      });
      if (result.current && t - resultAt.current >= 9) result.current = null;
    }, 100);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positionRef]);

  // ?debug=1: window.__keravaCourses() lists the courses, __keravaRun() the run going on
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('debug')) return;
    const win = window as unknown as Record<string, unknown>;
    win.__keravaCourses = () => courses.map((c) => ({ id: c.id, name: c.name, start: c.start, gates: c.gates, medals: c.medals }));
    win.__keravaRun = () => (run.current ? { id: run.current.course.id, state: run.current.state, time: run.current.time, next: run.current.next } : null);
    return () => {
      delete win.__keravaCourses;
      delete win.__keravaRun;
    };
  }, [courses]);

  /** R during a run: back to the last gate (or the start). */
  const resetPoint = useCallback(() => {
    const r = run.current;
    if (!r || r.state !== 'running') return null;
    r.resets++;
    return r.checkpoint;
  }, []);

  return { courses, active, hud, hold, onMove, resetPoint, cancel };
}
