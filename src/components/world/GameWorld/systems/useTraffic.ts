import { useEffect, useMemo, useRef, useState } from 'react';
import { drugUnits } from '../../../../game/shop/shop';
import { levelFromXp } from '../../../../game/xp/xp';
import { inEndGap } from '../../../../game/world/crossings';
import { isTrackBlocked } from '../../../../game/world/station';
import {
  buildLanes, chaseTick, spawnCar, stopChance, TRAFFIC,
  CATCH_DIST, POLICE_SIGHT, WITNESS_REPORT, type TrafficCar,
} from '../../../../game/vehicle/traffic';
import type { CarModelId, CarState } from '../../../../game/vehicle/cars';
import type { PoliceMode } from '../../TrafficLayer';
import { sfx } from '../../../../audio';
import type { GameCtx, Spot } from '../gameWorld.types';
import type { WorldSetup } from '../useWorldSetup';
import type { useDriving } from './useDriving';
import type { PutkaReason } from './useShop';

type Drive = ReturnType<typeof useDriving>;

/** Seconds between pull-over rolls while a patrol can see you driving. */
const STOP_CHECK = 4;
/** No new pull-over this soon after the last one, seconds. */
const STOP_COOLDOWN = 45;

/**
 * Street traffic and the police on the road: NPC cars you can steal when they
 * stand still beside you, patrols that pull you over now and then (more often
 * with drugs on you or in a stolen car), and the chase when you steal in front
 * of them, a witness calls it in or you ignore a stop.
 */
export function useTraffic(ctx: GameCtx, w: WorldSetup, drive: Drive, toPutka: (karma: number, reason: PutkaReason) => void, busy: boolean) {
  const { player, dispatch, scene, dialogue, cutscene, positionRef, clockRef, say, close, setToast } = ctx;

  const lanes = useMemo(() => {
    if (!w.world || !w.terrain || !w.layout) return [];
    const crossings = w.terrain.crossings, layout = w.layout;
    return buildLanes(w.world.roads, (p) => isTrackBlocked(layout, p) || crossings.some((c) => inEndGap(c, p)));
  }, [w.world, w.terrain, w.layout]);

  const carsRef = useRef<TrafficCar[]>([]);
  const police = useRef<PoliceMode>({ pursuers: new Map(), mode: null });
  /** Bumped when the car list is rebuilt, so the layer re-mounts its meshes. */
  const [roster, setRoster] = useState(0);
  const [stealSpots, setStealSpots] = useState<Spot[]>([]);
  const [mode, setMode] = useState<PoliceMode['mode']>(null);

  const s = useRef({ nextCheck: 0, lastStop: -999, stopSince: 0, stillFor: 0, farFor: 0, closeFor: 0, reportAt: 0, sirenAt: 0, stopFrom: null as [number, number] | null });

  // fill the streets around you once the lanes exist
  useEffect(() => {
    if (!lanes.length) return;
    const p = positionRef.current;
    const list: TrafficCar[] = [];
    for (let i = 0; i < TRAFFIC.cars; i++) {
      const c = spawnCar(lanes, i, i < TRAFFIC.police, Math.random, [p.x, p.z], 300) ?? spawnCar(lanes, i, i < TRAFFIC.police, Math.random);
      if (c) list.push(c);
    }
    carsRef.current = list;
    setRoster((r) => r + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lanes]);

  /** Moves a car to a lane out of sight (keeps its id, colour and livery). */
  const respawnFar = (i: number) => {
    const c = carsRef.current[i];
    if (!c) return;
    const p = positionRef.current;
    for (let k = 0; k < 30; k++) {
      const n = spawnCar(lanes, c.id, c.police, Math.random, [p.x, p.z], 380);
      if (n && Math.hypot(n.x - p.x, n.z - p.z) > 160) return void (carsRef.current[i] = { ...n, color: c.color, body: c.body });
    }
  };

  /** Moves a car onto a lane 50–100 m from you (a patrol called in from nearby). */
  const bringNear = (i: number) => {
    const c = carsRef.current[i];
    if (!c) return;
    const p = positionRef.current;
    for (let k = 0; k < 60; k++) {
      const n = spawnCar(lanes, c.id, c.police, Math.random, [p.x, p.z], 100);
      if (n && Math.hypot(n.x - p.x, n.z - p.z) > 50) return void (carsRef.current[i] = { ...n, color: c.color, body: c.body });
    }
  };

  const playerSpeed = () => (drive.driving ? Math.abs(drive.activeRef.current.speed) : 0);
  const skillLv = (id: 'hustling' | 'evasion' | 'running') => levelFromXp(player?.skills[id]?.xp ?? 0);

  const policeByDistance = () => {
    const p = positionRef.current;
    return carsRef.current
      .map((c, i) => ({ c, i, d: Math.hypot(c.x - p.x, c.z - p.z) }))
      .filter((o) => o.c.police)
      .sort((a, b) => a.d - b.d);
  };

  const pursue = (c: TrafficCar) => {
    const i = carsRef.current.indexOf(c);
    const p = positionRef.current;
    if (i >= 0 && Math.hypot(c.x - p.x, c.z - p.z) > 110) bringNear(i);
    const n = carsRef.current[i] ?? c;
    police.current.pursuers.set(n.id, { x: n.x, z: n.z, yaw: n.yaw, speed: n.speed, steer: 0 });
  };

  const endPolice = () => {
    const ids = new Set(police.current.pursuers.keys());
    police.current.pursuers.clear();
    police.current.mode = null;
    setMode(null);
    // the patrols go back to work somewhere else
    carsRef.current.forEach((c, i) => ids.has(c.id) && respawnFar(i));
    Object.assign(s.current, { farFor: 0, closeFor: 0, stillFor: 0, reportAt: 0, stopFrom: null });
  };

  const startChase = (why: string) => {
    const pol = police.current;
    if (pol.mode === 'chase') return;
    pol.mode = 'chase';
    setMode('chase');
    const list = policeByDistance();
    if (!pol.pursuers.size) list.slice(0, 2).forEach((o) => pursue(o.c));
    else if (list[0] && !pol.pursuers.has(list[0].c.id)) pursue(list[0].c);
    Object.assign(s.current, { farFor: 0, closeFor: 0, reportAt: 0 });
    sfx('siren');
    setToast(`🚨 ${why} Karista poliisit: pysy yli 130 m päässä 8 sekuntia.`);
  };

  /** Arrested at the end of a chase or a stop: the car and the goods go. */
  const arrest = (karma: number) => {
    endPolice();
    if (drive.ride === 'own') drive.exit();
    drive.loseStolen();
    dispatch({ type: 'confiscateDrugs' });
    toPutka(karma, 'traffic');
  };

  const caught = () => {
    const evade = Math.max(skillLv('evasion'), skillLv('running'));
    police.current.mode = null; // freeze the bookkeeping while the mash runs
    for (const [id, st] of police.current.pursuers) police.current.pursuers.set(id, { ...st, speed: 0 });
    drive.activeRef.current.speed = 0;
    say('🚓 Poliisi', 'Patrolli kiilaa eteen. "Kädet näkyviin ja ulos autosta!"', [
      {
        text: '🏃 Juokse! (rämpytä Spacea)',
        onPick: () =>
          ctx.escape({
            title: 'Poliisi',
            skill: evade,
            difficulty: 1.3,
            onDone: (ok) => {
              if (!ok) return say('🚓 Poliisi', '*Taklaa sinut asfalttiin* Siinä se oli.', [{ text: 'Auts.', onPick: () => arrest(-8) }]);
              // you slip away on foot; the car stays behind
              if (drive.ride === 'own') drive.exit();
              else if (drive.ride === 'stolen') drive.loseStolen();
              endPolice();
              dispatch({ type: 'grantReward', reward: { skillXp: { evasion: 80 } } });
              setToast('🏃 Pääsit karkuun jalan! +80 Kyttien pakoilu XP');
            },
          }),
      },
      { text: 'Antaudun.', onPick: () => arrest(-6) },
    ]);
  };

  /** You stopped for the patrol: the check itself. */
  const inspection = () => {
    s.current.stopFrom = null;
    drive.activeRef.current.speed = 0;
    const units = player ? drugUnits(player) : 0;
    const hustle = skillLv('hustling');
    const flee = { text: '💨 Kaasu pohjaan!', onPick: () => (close(), startChase('Pakenit tarkastuksesta!')) };
    const pass = (note?: string) => {
      endPolice();
      say('🚓 Poliisi', 'Selvä. Hyvää matkaa, ja ajetaan nätisti.', [{ text: 'Kiitos.', onPick: close }], note);
    };
    if (drive.ride === 'stolen') {
      return say('🚓 Poliisi', 'Konstaapeli katsoo rekisterikilpeä ja sitten sinua. "Tämä auto on ilmoitettu varastetuksi. Ulos autosta."', [
        { text: 'Antaudun.', onPick: () => arrest(-8) },
        flee,
      ]);
    }
    const search = () => {
      const found = units > 0 && Math.random() < Math.min(0.9, 0.3 + units * 0.1);
      if (!found) return pass(units ? 'Onnekas: ne eivät löytäneet mitään.' : undefined);
      say('🚓 Poliisi', 'Takakontista löytyy pussi, jota et osaa selittää. "No niin. Asemalle."', [{ text: 'Voi ei.', onPick: () => arrest(-6) }]);
    };
    say('🚓 Poliisi', 'Iltaa. Rutiinitarkastus, ajokortti ja rekisteriote. Onko autossa jotain, mitä meidän pitäisi tietää?', [
      { text: 'Ei mitään. Tarkastakaa vaan.', onPick: search },
      ...(units
        ? [{
            text: '[Hustlaus 5] Olen vain kotimatkalla töistä.',
            onPick: () => (hustle >= 5 ? (dispatch({ type: 'grantReward', reward: { skillXp: { hustling: 30 } } }), pass(`Hustlaus ${hustle}/5: onnistui`)) : search()),
          }]
        : []),
      flee,
    ]);
  };

  /** Take the car standing beside you. */
  const steal = (i: number) => {
    const c = carsRef.current[i];
    if (!c || drive.driving) return;
    const r = Math.random();
    // drives like the closest model: small cars like the old hatch, big ones like the wagon
    const model: CarModelId = c.body === 'hatch' ? 'romu' : c.body === 'sedan' && r < 0.3 ? 'tuunattu' : 'farmari';
    const st: CarState = { x: c.x, z: c.z, yaw: c.yaw, speed: 0, steer: 0 };
    const color = c.color;
    const seen = policeByDistance().find((o) => o.d < POLICE_SIGHT && !police.current.pursuers.has(o.c.id));
    respawnFar(i);
    drive.startStolen(st, model, color, c.body);
    dispatch({ type: 'adjustKarma', amount: -5 });
    sfx('steal');
    if (seen || police.current.mode) {
      if (seen) pursue(seen.c);
      startChase('Partio näki autovarkauden!');
    } else if (Math.random() < WITNESS_REPORT) {
      s.current.reportAt = clockRef.current + 6;
      setToast('🔑 Kuski juoksee pois huutaen puhelimeen… Ehkä kannattaa häipyä.');
    } else setToast('🔑 Varastit auton. Kukaan ei näyttänyt huomaavan. (karma −5)');
  };
  const stealRef = useRef(steal);
  stealRef.current = steal;

  // the police brain: a few times a second
  useEffect(() => {
    if (scene !== 'world' || !lanes.length) return;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(1, (now - last) / 1000);
      last = now;
      const t = clockRef.current;
      const p = positionRef.current;
      const st = s.current;
      const pol = police.current;
      const cars = carsRef.current;

      // keep the traffic around you: far cars come back nearer
      cars.forEach((c, i) => {
        if (!pol.pursuers.has(c.id) && Math.hypot(c.x - p.x, c.z - p.z) > TRAFFIC.near) respawnFar(i);
      });

      // cars standing beside you can be taken
      const spots: Spot[] = [];
      if (!drive.driving && !pol.mode)
        cars.forEach((c, i) => {
          if (!c.police && c.speed < 2.5 && Math.hypot(c.x - p.x, c.z - p.z) < 5)
            spots.push({ at: [c.x, c.z], label: '🔑 Varasta auto', info: 'Kuski odottaa. Ovi ei ole lukossa.', use: () => stealRef.current(i) });
        });
      setStealSpots((old) => (old.length === spots.length && old.every((o, k) => o.at[0] === spots[k]!.at[0]) ? old : spots));

      if (dialogue || cutscene || busy) return;
      const near = policeByDistance();

      // a witness called it in
      if (st.reportAt && t >= st.reportAt) {
        st.reportAt = 0;
        if (drive.ride === 'stolen') startChase('Joku soitti poliisille autovarkaudesta!');
      }

      if ((pol.mode === 'chase' || pol.mode === 'stop') && now > st.sirenAt) {
        st.sirenAt = now + 3200;
        sfx('siren', { gain: 0.7 });
      }

      if (pol.mode === 'stop') {
        const cop = near.find((o) => pol.pursuers.has(o.c.id));
        if (!cop) return endPolice();
        st.stopSince += dt;
        st.stillFor = playerSpeed() < 1 && cop.d < 25 ? st.stillFor + dt : 0;
        if (st.stillFor > 1.5) return inspection();
        // drove off or ignored it: that is a chase
        if (cop.d > 70 || st.stopSince > 25) return startChase(cop.d > 70 ? 'Et pysähtynyt poliisille!' : 'Poliisi kyllästyi odottamaan!');
        return;
      }

      if (pol.mode === 'chase') {
        const chasers = near.filter((o) => pol.pursuers.has(o.c.id));
        const nearest = chasers[0]?.d ?? Infinity;
        const r = chaseTick(st.farFor, nearest, dt, levelFromXp(player?.skills.evasion?.xp ?? 0));
        st.farFor = r.farFor;
        if (r.escaped) {
          endPolice();
          dispatch({ type: 'grantReward', reward: { skillXp: { evasion: 120 } } });
          setToast('😎 Karistit poliisit! +120 Kyttien pakoilu XP');
          return;
        }
        st.closeFor = nearest < CATCH_DIST && playerSpeed() < 2.5 ? st.closeFor + dt : 0;
        if (st.closeFor > 1.2) return caught();
        return;
      }

      // nobody after you: now and then a patrol in sight waves you over
      if (!drive.driving || t < st.nextCheck || t - st.lastStop < STOP_COOLDOWN) return;
      st.nextCheck = t + STOP_CHECK;
      const cop = near.find((o) => o.d < POLICE_SIGHT);
      if (!cop || !player) return;
      if (Math.random() > stopChance(drugUnits(player), drive.ride === 'stolen', player.karma ?? 0) * 0.35) return;
      st.lastStop = t;
      st.stopSince = 0;
      st.stillFor = 0;
      pol.mode = 'stop';
      setMode('stop');
      pursue(cop.c);
      sfx('siren');
      setToast('🚓 Poliisi vilkuttaa valoja perässäsi: pysähdy (S) tai pakene!');
    }, 250);
    return () => window.clearInterval(id);
  });

  // debug handles (?debug=1)
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('debug')) return;
    (window as unknown as Record<string, unknown>).__keravaTraffic = {
      cars: () => carsRef.current.map((c) => ({ id: c.id, police: c.police, body: c.body, x: Math.round(c.x), z: Math.round(c.z), speed: +c.speed.toFixed(1) })),
      lanes: () => lanes.length,
      mode: () => police.current.mode,
      chase: () => startChase('Debug-takaa-ajo!'),
      stop: () => { const c = policeByDistance()[0]; if (c) { police.current.mode = 'stop'; setMode('stop'); pursue(c.c); Object.assign(s.current, { stopSince: 0, stillFor: 0, reportAt: 0 }); } },
      /** Makes the nearest ordinary car pull up and wait; returns where it stands. */
      hold: () => {
        const p = positionRef.current;
        let best = -1, bd = Infinity;
        carsRef.current.forEach((c, i) => { const d = Math.hypot(c.x - p.x, c.z - p.z); if (!c.police && d < bd) (bd = d), (best = i); });
        const c = carsRef.current[best];
        if (!c) return null;
        carsRef.current[best] = { ...c, speed: 0, cruise: 0 };
        return { x: c.x, z: c.z, yaw: c.yaw };
      },
    };
  });

  /** Static obstacles plus the traffic, for your own car. */
  const blockedWithTraffic = useMemo(
    () => (x: number, z: number) => {
      if (drive.blocked(x, z)) return true;
      for (const c of carsRef.current) {
        const dx = x - c.x, dz = z - c.z;
        if (dx * dx + dz * dz > 9) continue;
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
        if (Math.abs(dx * fx + dz * fz) < 2.1 && Math.abs(dx * fz - dz * fx) < 0.9) return true;
      }
      return false;
    },
    [drive.blocked],
  );

  return { lanes, carsRef, police, roster, mode, stealSpots, blockedWithTraffic };
}
