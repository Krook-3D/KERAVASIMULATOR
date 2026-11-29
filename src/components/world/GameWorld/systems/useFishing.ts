import { useEffect, useMemo, useRef, useState } from 'react';
import { levelFromXp } from '../../../../game/xp/xp';
import { ROAD_WIDTH } from '../../../../game/world/worldData';
import { isTrackBlocked } from '../../../../game/world/station';
import { canAdd } from '../../../../game/store/gameReducer';
import {
  bestRod, biteWait, biteWindow, escapeChance, FISH_BY_ID, placeFishingSpots, radiationTick, rollCatch,
  RAD_SICK, RAD_TICK, type FishingSpot, type RodId,
} from '../../../../game/fishing/fish';
import { sfx } from '../../../../audio';
import type { GameCtx, Spot } from '../gameWorld.types';
import type { WorldSetup } from '../useWorldSetup';

export type FishPhase = 'wait' | 'bite' | 'landed' | 'lost' | 'early';

export interface FishingSession {
  spot: FishingSpot;
  rod: RodId;
  phase: FishPhase;
  /** What came up last (for the overlay). */
  last?: string;
}

/**
 * Fishing on the Keravanjoki banks: walk to a 🎣 spot with a rod in the
 * backpack, wait for the float to dip and strike with Space. Mutant fish come
 * mostly from the old factory pipe; eating them costs health and adds
 * radiation, which fades by itself (and makes you ill while it is high).
 */
export function useFishing(ctx: GameCtx, w: WorldSetup) {
  const { player, dispatch, scene, positionRef, setToast } = ctx;

  const spots = useMemo((): FishingSpot[] => {
    if (!w.world || !w.collider || !w.terrain || !w.layout) return [];
    const river = w.world.roads.find((r) => r.kind === 'river');
    if (!river) return [];
    const half = ROAD_WIDTH.river / 2 + 5;
    const { collider, terrain, layout } = w;
    const ok = (p: [number, number]) => !collider.isBlocked(p, 1) && !isTrackBlocked(layout, p) && terrain.heightAt(p[0], p[1]) >= terrain.surfaceAt(p[0], p[1]) - 0.2;
    return placeFishingSpots(river.points, half, ok);
  }, [w.world, w.collider, w.terrain, w.layout]);

  const [session, setSession] = useState<FishingSession | null>(null);
  const live = useRef({ biteAt: 0, biteEnd: 0, nextCast: 0 });
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const playerRef = useRef(player);
  playerRef.current = player;

  const level = () => levelFromXp(playerRef.current?.skills.fishing?.xp ?? 0);
  const has = (id: string) => !!playerRef.current?.inventory.some((s) => s.itemId === id);

  const cast = (now: number, rod: RodId) => {
    live.current = { biteAt: now + biteWait(rod, Math.random) * 1000, biteEnd: 0, nextCast: 0 };
    sfx('splash', { gain: 0.35 });
  };

  const start = (spot: FishingSpot) => {
    const rod = bestRod(has);
    if (!rod) return setToast('🎣 Tarvitset onkivavan. Motonetista saa (Autotarvikkeet ja kalastus).');
    setSession({ spot, rod, phase: 'wait' });
    cast(performance.now(), rod);
    setToast(spot.toxic ? '☢️ Vanhan tehtaan putkesta valuu jotain vihreää. Täällä kalat ovat… erikoisia.' : `🎣 ${spot.name}. Odota, että koho painuu, ja iske Spacella.`);
  };
  const stop = () => setSession(null);

  /** Space: strike. In time it hooks the fish, too early it scares it off. */
  const strike = () => {
    const s = sessionRef.current;
    const p = playerRef.current;
    if (!s || !p) return;
    const now = performance.now();
    if (s.phase !== 'wait' && s.phase !== 'bite') return;
    const L = live.current;
    if (s.phase === 'wait') {
      setSession({ ...s, phase: 'early', last: undefined });
      L.nextCast = now + 1400;
      return;
    }
    // hooked: will it stay on?
    const f = rollCatch(level(), s.spot.toxic, s.rod, Math.random);
    if (Math.random() < escapeChance(f, level(), s.rod)) {
      setSession({ ...s, phase: 'lost', last: f.kind === 'mutant' ? 'Jokin hehkuva' : 'Iso kala' });
      dispatch({ type: 'grantReward', reward: { skillXp: { fishing: 3 } } });
      L.nextCast = now + 1800;
      return;
    }
    if (!canAdd(p, f.id)) {
      setToast('🎒 Reppu on täynnä. Kala pulahti takaisin jokeen.');
      setSession({ ...s, phase: 'lost', last: f.name });
      L.nextCast = now + 1800;
      return;
    }
    dispatch({ type: 'addItem', itemId: f.id });
    dispatch({ type: 'grantReward', reward: { skillXp: { fishing: f.xp } } });
    sfx(f.kind === 'mutant' ? 'alarm' : 'splash', { gain: f.kind === 'mutant' ? 0.25 : 0.6 });
    setSession({ ...s, phase: 'landed', last: f.id });
    setToast(f.kind === 'mutant' ? `☢️ ${f.name}! +${f.xp} Kalastus XP. Ei ehkä kannata syödä.` : f.kind === 'junk' ? `${f.icon} ${f.name}. No, joki siistiytyi vähän. +${f.xp} XP` : `🐟 ${f.name}! +${f.xp} Kalastus XP`);
    L.nextCast = now + 1800;
  };

  // the bite loop: float dips, stays down for a moment, recast after each try
  useEffect(() => {
    if (!session) return;
    const id = window.setInterval(() => {
      const s = sessionRef.current;
      if (!s) return;
      const now = performance.now();
      const L = live.current;
      if (s.phase === 'wait' && now >= L.biteAt) {
        L.biteEnd = now + biteWindow(level()) * 1000;
        setSession({ ...s, phase: 'bite' });
        sfx('tap', { gain: 0.8 });
      } else if (s.phase === 'bite' && now >= L.biteEnd) {
        setSession({ ...s, phase: 'lost', last: undefined });
        L.nextCast = now + 1200;
      } else if ((s.phase === 'landed' || s.phase === 'lost' || s.phase === 'early') && L.nextCast && now >= L.nextCast) {
        setSession({ ...s, phase: 'wait' });
        cast(now, s.rod);
      }
      // walked off (or got moved): the line comes in
      const p = positionRef.current;
      if (Math.hypot(p.x - s.spot.at[0], p.z - s.spot.at[1]) > 6) setSession(null);
    }, 80);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!session]);

  // keys while fishing: Space strikes, Esc or E packs up
  const strikeRef = useRef(strike);
  strikeRef.current = strike;
  useEffect(() => {
    if (!session) return;
    const key = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'Space') {
        e.preventDefault();
        strikeRef.current();
      } else if (e.key === 'Escape' || e.key.toLowerCase() === 'e') setSession(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [!!session]);

  useEffect(() => {
    if (scene !== 'world') setSession(null);
  }, [scene]);

  // radiation fades by itself, and hurts while it is high
  const rad = player?.radiation ?? 0;
  useEffect(() => {
    if (rad <= 0) return;
    const id = window.setInterval(() => {
      const r = playerRef.current?.radiation ?? 0;
      if (r <= 0) return;
      const t = radiationTick(r);
      dispatch({ type: 'adjustStats', radiation: t.radiation - r, health: t.health, energy: t.energy });
    }, RAD_TICK * 1000);
    return () => window.clearInterval(id);
  }, [rad > 0, dispatch]);
  const wasSick = useRef(false);
  useEffect(() => {
    const sick = rad >= RAD_SICK;
    if (sick && !wasSick.current) setToast('☢️ Olo on huono ja iho kihelmöi. Säteily vie HP:ta, kunnes se laskee alle 50.');
    wasSick.current = sick;
  }, [rad >= RAD_SICK]);

  // debug handles (?debug=1)
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('debug')) return;
    (window as unknown as Record<string, unknown>).__keravaFishing = {
      spots: () => spots.map((s) => ({ name: s.name, toxic: s.toxic, at: s.at.map(Math.round) })),
      phase: () => sessionRef.current?.phase ?? null,
      /** The float goes down right now. */
      biteNow: () => void (live.current.biteAt = performance.now()),
    };
  });

  const list: Spot[] = scene === 'world' && !session
    ? spots.map((s) => ({ at: s.at, label: s.toxic ? `☢️ Kalapaikka: ${s.name}` : `🎣 Kalapaikka: ${s.name}`, info: s.toxic ? 'Putkesta valuu vihreää. Kalat ovat täällä outoja.' : 'Keravanjoen rantaa. Tarvitset vavan.', use: () => start(s) }))
    : [];

  const lastFish = session?.last ? FISH_BY_ID[session.last] : undefined;
  return { spots, session, spotsList: list, start, stop, strike, lastFish, level: level() };
}
