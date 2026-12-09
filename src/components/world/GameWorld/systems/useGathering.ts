import { useEffect, useMemo, useRef, useState } from 'react';
import { levelFromXp } from '../../../../game/xp/xp';
import { canAdd } from '../../../../game/store/gameReducer';
import { itemIcon, itemName } from '../../../../data/items';
import {
  bestTool, fallenTrees, minedRocks, NEST_CHANCE, ownedTool, pickAncientPines, rollGem, ROCKS, swing, swingChance, treeId, treeSource, TREES,
  type GatherSkill, type Rock, type SourceDef, type ToolDef,
} from '../../../../game/gathering/gathering';
import type { Tree } from '../../../../game/world/vegetation';
import type { WorldXZ } from '../../../../game/world/projection';
import { sfx } from '../../../../audio';
import type { GameCtx, Spot } from '../gameWorld.types';
import type { WorldSetup } from '../useWorldSetup';

export interface GatherSession {
  /** Tree (treeId) or rock id. */
  id: string;
  src: SourceDef;
  /** Where the trunk / rock is (you face it). */
  at: WorldXZ;
  tool: ToolDef;
  /** Successful swings so far. */
  got: number;
  /** Last swing: 'hit' got something, 'miss' did not. Bumps `n` so the HUD can flash. */
  last: 'hit' | 'miss' | null;
  n: number;
}

const SKILL_NAME: Record<GatherSkill, string> = { woodcutting: 'Puunhakkuu', mining: 'Louhinta' };
const TOOL_HINT: Record<GatherSkill, string> = {
  woodcutting: 'Tarvitset kirveen. Motonetin työkaluhyllystä saa (Kirves 29 €).',
  mining: 'Tarvitset hakun. Motonetin työkaluhyllystä saa (Hakku 32 €).',
};
const CELL = 12;
/** How close a tree must be to chop it. */
const TREE_REACH = 2.4;

/**
 * Puunhakkuu and Louhinta: walk up to a tree with an axe or a rock with a
 * pick and press E. Every swing may give a log or ore; trees fall and rocks
 * run dry after a few and grow back after a while (for everyone in this
 * session). Walking off, E or Esc stops.
 */
export function useGathering(ctx: GameCtx, w: WorldSetup) {
  const { player, dispatch, scene, positionRef, clockRef, setToast } = ctx;
  const [session, setSession] = useState<GatherSession | null>(null);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const playerRef = useRef(player);
  playerRef.current = player;
  const nextSwing = useRef(0);
  const [, setVersion] = useState(0);

  const ancient = useMemo(() => pickAncientPines(w.trees), [w.trees]);
  /** Trees by 12 m grid cell, for the nearest-tree lookup. */
  const grid = useMemo(() => {
    const g = new Map<string, number[]>();
    w.trees.forEach((t, i) => {
      const k = `${Math.floor(t.x / CELL)},${Math.floor(t.z / CELL)}`;
      const l = g.get(k);
      if (l) l.push(i);
      else g.set(k, [i]);
    });
    return g;
  }, [w.trees]);
  const rocks = useMemo(() => w.quarries.flatMap((q) => q.rocks), [w.quarries]);

  const level = (skill: GatherSkill) => levelFromXp(playerRef.current?.skills[skill]?.xp ?? 0);
  const has = (id: string) => {
    const p = playerRef.current;
    return !!p && (p.inventory.some((s) => s.itemId === id) || Object.values(p.equipment).includes(id));
  };

  /** The closest standing tree within reach of a point, or null. */
  const treeNear = (p: WorldXZ, reach = TREE_REACH): { i: number; t: Tree } | null => {
    const cx = Math.floor(p[0] / CELL), cz = Math.floor(p[1] / CELL);
    let best: { i: number; t: Tree } | null = null, bd = reach;
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++)
        for (const i of grid.get(`${cx + dx},${cz + dz}`) ?? []) {
          const t = w.trees[i]!;
          const d = Math.hypot(t.x - p[0], t.z - p[1]);
          if (d < bd && !fallenTrees.isDown(treeId(i), clockRef.current)) { best = { i, t }; bd = d; }
        }
    return best;
  };

  const begin = (id: string, src: SourceDef, at: WorldXZ) => {
    const lv = level(src.skill);
    if (lv < src.level) return setToast(`🔒 ${src.name} vaatii ${SKILL_NAME[src.skill]} ${src.level} (sinulla ${lv}).`);
    const tool = bestTool(src.skill, lv, has);
    if (!tool) {
      const owned = ownedTool(src.skill, has);
      return setToast(owned ? `🔒 ${itemName(owned.item)} vaatii ${SKILL_NAME[src.skill]} ${owned.level}.` : `${src.skill === 'mining' ? '⛏️' : '🪓'} ${TOOL_HINT[src.skill]}`);
    }
    nextSwing.current = clockRef.current + tool.swing;
    setSession({ id, src, at, tool, got: 0, last: null, n: 0 });
    setToast(`${src.skill === 'mining' ? '⛏️' : '🪓'} ${src.name}: ${itemName(tool.item)}, osumatodennäköisyys ${Math.round(swingChance(src, lv, tool) * 100)} %. E tai Esc lopettaa.`);
  };

  const chopTree = (i: number) => {
    const t = w.trees[i]!;
    const src = TREES[treeSource(t.kind, ancient.has(i))];
    begin(treeId(i), src, [t.x, t.z]);
  };
  const mineRock = (r: Rock) => {
    if (minedRocks.isDown(r.id, clockRef.current)) return setToast(`🪨 ${ROCKS[r.type].name} on louhittu tyhjäksi. Se palautuu hetken päästä.`);
    begin(r.id, ROCKS[r.type], r.at);
  };
  const stop = () => setSession(null);

  // the swing loop
  useEffect(() => {
    if (!session) return;
    const id = window.setInterval(() => {
      const s = sessionRef.current;
      const p = playerRef.current;
      if (!s || !p) return;
      const here = positionRef.current;
      if (Math.hypot(here.x - s.at[0], here.z - s.at[1]) > 4) return setSession(null);
      const now = clockRef.current;
      if (now < nextSwing.current) return;
      nextSwing.current = now + s.tool.swing;
      const lv = level(s.src.skill);
      const res = swing(s.src, lv, s.tool, Math.random);
      sfx(s.src.skill === 'mining' ? 'clank' : 'hammer', { gain: 0.55 });
      if (!res.got) return setSession({ ...s, last: 'miss', n: s.n + 1 });
      if (!canAdd(p, s.src.item)) {
        setToast('🎒 Reppu on täynnä. Myy tai pudota jotain ensin.');
        return setSession(null);
      }
      dispatch({ type: 'addItem', itemId: s.src.item });
      dispatch({ type: 'grantReward', reward: { skillXp: { [s.src.skill]: s.src.xp } } });
      sfx('pickup', { gain: 0.4 });
      // rare finds
      const extra = s.src.skill === 'mining' ? rollGem(lv, Math.random) : Math.random() < NEST_CHANCE ? 'linnunpesa' : null;
      if (extra && canAdd(p, extra)) {
        dispatch({ type: 'addItem', itemId: extra });
        setToast(`${itemIcon(extra)} Löysit: ${itemName(extra)}!`);
        sfx('ding');
      }
      if (res.depleted) {
        (s.src.skill === 'mining' ? minedRocks : fallenTrees).deplete(s.id, now, s.src.respawn);
        setVersion((v) => v + 1);
        if (s.src.skill === 'woodcutting') sfx('crash', { gain: 0.35 });
        if (!extra) setToast(s.src.skill === 'mining' ? `🪨 ${s.src.name} on louhittu tyhjäksi. +${s.got + 1} ${itemName(s.src.item).toLowerCase()}` : `🌲 Puu kaatui! Sait ${s.got + 1} × ${itemName(s.src.item).toLowerCase()}.`);
        return setSession(null);
      }
      setSession({ ...s, got: s.got + 1, last: 'hit', n: s.n + 1 });
    }, 100);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!session]);

  // E or Esc stops
  useEffect(() => {
    if (!session) return;
    const key = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key === 'Escape' || e.key.toLowerCase() === 'e') setSession(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [!!session]);

  useEffect(() => {
    if (scene !== 'world') setSession(null);
  }, [scene]);

  // trees and rocks grow back; the nearest tree to the player is the one you can chop
  const [nearTree, setNearTree] = useState<number | null>(null);
  const findNear = useRef(() => null as number | null);
  findNear.current = () => {
    const p = positionRef.current;
    return scene === 'world' ? treeNear([p.x, p.z])?.i ?? null : null;
  };
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = clockRef.current;
      if (fallenTrees.tick(now) || minedRocks.tick(now)) setVersion((v) => v + 1);
      setNearTree(findNear.current());
    }, 300);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // debug handles (?debug=1)
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('debug')) return;
    (window as unknown as Record<string, unknown>).__keravaGather = {
      quarries: () => w.quarries.map((q) => ({ name: q.name, at: q.at.map(Math.round), rocks: q.rocks.map((r) => r.type) })),
      ancient: () => [...ancient].map((i) => [Math.round(w.trees[i]!.x), Math.round(w.trees[i]!.z)]),
      session: () => sessionRef.current && { id: sessionRef.current.id, got: sessionRef.current.got },
      /** Next swing right now. */
      swingNow: () => void (nextSwing.current = 0),
      felled: () => fallenTrees.ids(),
      /** Fell the tree next to you right away (as if the last log came off). */
      fellNear: () => { const p = positionRef.current, n = treeNear([p.x, p.z]); if (n) { fallenTrees.deplete(treeId(n.i), clockRef.current, TREES.kuusi.respawn); setVersion((v) => v + 1); } return n?.i ?? null; },
      /** The closest tree to a point within 40 m: [x, z, kind]. */
      treeNear: (x: number, z: number) => { let b: Tree | null = null, bd = 40; for (const t of w.trees) { const d = Math.hypot(t.x - x, t.z - z); if (d < bd) { b = t; bd = d; } } return b ? [b.x, b.z, b.kind] : null; },
    };
  });

  const spots: Spot[] = [];
  if (scene === 'world' && !session) {
    if (nearTree !== null) {
      const t = w.trees[nearTree]!;
      const src = TREES[treeSource(t.kind, ancient.has(nearTree))];
      spots.push({ at: [t.x, t.z], label: `🪓 ${src.name}`, info: `${src.name}: Puunhakkuu ${src.level}, antaa ${itemName(src.item).toLowerCase()}a. Tarvitset kirveen.`, use: () => chopTree(nearTree) });
    }
    for (const r of rocks) {
      const def = ROCKS[r.type];
      const down = minedRocks.isDown(r.id, clockRef.current);
      spots.push({ at: r.at, label: down ? `🪨 ${def.name} (tyhjä)` : `⛏️ ${def.name}`, info: `${def.name}: Louhinta ${def.level}, antaa: ${itemName(def.item)}. Tarvitset hakun.${down ? ' Louhittu tyhjäksi, palautuu pian.' : ''}`, use: () => mineRock(r) });
    }
  }

  const minedIds = minedRocks.ids();
  return { session, spots, stop, rocks, minedIds, level: session ? level(session.src.skill) : 0 };
}
