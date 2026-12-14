/**
 * Gathering: Puunhakkuu (trees with an axe) and Louhinta (rocks with a pick).
 * Pure rules: what each tree and rock gives at which level, how good each tool
 * is, the swing → success roll, when a tree falls or a rock runs dry and when
 * it grows back. useGathering runs the swing loop; the outdoor rock fields are
 * placed here too (deterministic per world).
 */
import type { WorldXZ } from '../world/projection';
import type { Tree, TreeKind } from '../world/vegetation';
import { createRng } from '../world/random';

export type GatherSkill = 'woodcutting' | 'mining';

/** A tree or rock type: what it gives and how hard it is. */
export interface SourceDef {
  id: string;
  name: string;
  skill: GatherSkill;
  /** Level needed to work it. */
  level: number;
  /** What one success gives. */
  item: string;
  xp: number;
  /** Base chance for a swing to succeed at exactly the required level. */
  base: number;
  /** Chance per success that it runs out (falls / is mined dry). */
  deplete: number;
  /** Seconds until it is back. */
  respawn: number;
}

// ------------------------------------------------------------------ trees

export type TreeSourceId = 'kuusi' | 'koivu' | 'manty' | 'ikihonka';

export const TREES: Record<TreeSourceId, SourceDef> = {
  kuusi: { id: 'kuusi', name: 'Kuusi', skill: 'woodcutting', level: 1, item: 'kuusitukki', xp: 25, base: 0.45, deplete: 0.3, respawn: 45 },
  koivu: { id: 'koivu', name: 'Koivu', skill: 'woodcutting', level: 15, item: 'koivutukki', xp: 45, base: 0.4, deplete: 0.22, respawn: 60 },
  manty: { id: 'manty', name: 'Mänty', skill: 'woodcutting', level: 30, item: 'mantytukki', xp: 80, base: 0.35, deplete: 0.15, respawn: 80 },
  ikihonka: { id: 'ikihonka', name: 'Ikihonka', skill: 'woodcutting', level: 60, item: 'ikihonkatukki', xp: 220, base: 0.28, deplete: 0.06, respawn: 240 },
};

/** Biggest pines of the town are ikihongat: how many of them. */
export const IKIHONKA_COUNT = 24;

/** Which tree type a placed tree is. `ancient` = one of the biggest pines. */
export function treeSource(kind: TreeKind, ancient: boolean): TreeSourceId {
  if (kind === 'pine') return ancient ? 'ikihonka' : 'manty';
  return kind === 'birch' ? 'koivu' : 'kuusi';
}

/** The N biggest pines (by scale) are ancient: returns their indexes in `trees`. */
export function pickAncientPines(trees: Tree[], n = IKIHONKA_COUNT): Set<number> {
  return new Set(
    trees
      .map((t, i) => [t, i] as const)
      .filter(([t]) => t.kind === 'pine')
      .sort((a, b) => b[0].scale - a[0].scale)
      .slice(0, n)
      .map(([, i]) => i),
  );
}

/** Rare find while chopping: a bird's nest (1 in this many logs). */
export const NEST_CHANCE = 1 / 120;

// ------------------------------------------------------------------ rocks

export type RockId = 'kivi' | 'kupari' | 'graniitti' | 'rauta' | 'kvartsi' | 'hopea' | 'kulta';

export const ROCKS: Record<RockId, SourceDef & { color: string; fleck: string }> = {
  kivi: { id: 'kivi', name: 'Harmaakivi', skill: 'mining', level: 1, item: 'kivi', xp: 18, base: 0.5, deplete: 0.35, respawn: 15, color: '#8b8d8f', fleck: '#a9abad' },
  kupari: { id: 'kupari', name: 'Kuparimalmi', skill: 'mining', level: 10, item: 'kuparimalmi', xp: 35, base: 0.42, deplete: 1, respawn: 25, color: '#7a6f66', fleck: '#c8743a' },
  graniitti: { id: 'graniitti', name: 'Punagraniitti', skill: 'mining', level: 20, item: 'graniitti', xp: 50, base: 0.4, deplete: 0.5, respawn: 30, color: '#9a6a5c', fleck: '#e0b0a0' },
  rauta: { id: 'rauta', name: 'Rautamalmi', skill: 'mining', level: 30, item: 'rautamalmi', xp: 70, base: 0.36, deplete: 1, respawn: 40, color: '#5a5048', fleck: '#8a4a32' },
  kvartsi: { id: 'kvartsi', name: 'Kvartsi', skill: 'mining', level: 40, item: 'kvartsi', xp: 95, base: 0.32, deplete: 1, respawn: 60, color: '#b8b6c4', fleck: '#f4f2ff' },
  hopea: { id: 'hopea', name: 'Hopeamalmi', skill: 'mining', level: 50, item: 'hopeamalmi', xp: 130, base: 0.28, deplete: 1, respawn: 90, color: '#6a6e74', fleck: '#e8ecf2' },
  kulta: { id: 'kulta', name: 'Kultamalmi', skill: 'mining', level: 65, item: 'kultamalmi', xp: 200, base: 0.24, deplete: 1, respawn: 150, color: '#6e6450', fleck: '#ffd04a' },
};

/** Gems that sometimes come loose while mining (chance per ore, from the given level). */
export const GEMS: { item: string; chance: number; level: number }[] = [
  { item: 'ametisti', chance: 1 / 90, level: 1 },
  { item: 'safiiri', chance: 1 / 200, level: 20 },
  { item: 'keravankristalli', chance: 1 / 2500, level: 40 },
];

/** Roll for a gem: the first one that hits, or null. */
export function rollGem(level: number, rng: () => number): string | null {
  for (const g of GEMS) if (level >= g.level && rng() < g.chance) return g.item;
  return null;
}

// ------------------------------------------------------------------ tools

export interface ToolDef {
  item: string;
  skill: GatherSkill;
  /** Level needed to use it. */
  level: number;
  /** Seconds per swing. */
  swing: number;
  /** Added to the success chance. */
  bonus: number;
}

/** Best last: the loop picks the best one you can use. */
export const TOOLS: ToolDef[] = [
  { item: 'kirves', skill: 'woodcutting', level: 1, swing: 2.2, bonus: 0 },
  { item: 'metsurinkirves', skill: 'woodcutting', level: 20, swing: 1.8, bonus: 0.08 },
  { item: 'moottorisaha', skill: 'woodcutting', level: 45, swing: 1.3, bonus: 0.15 },
  { item: 'hakku', skill: 'mining', level: 1, swing: 2.4, bonus: 0 },
  { item: 'terashakku', skill: 'mining', level: 20, swing: 2.0, bonus: 0.08 },
  { item: 'piikkausvasara', skill: 'mining', level: 45, swing: 1.4, bonus: 0.15 },
];

/** The best tool for a skill that you have and can use, or null. */
export function bestTool(skill: GatherSkill, level: number, has: (id: string) => boolean): ToolDef | null {
  let best: ToolDef | null = null;
  for (const t of TOOLS) if (t.skill === skill && t.level <= level && has(t.item)) best = t;
  return best;
}

/** The weakest tool for a skill you own at all (to explain a level lock). */
export const ownedTool = (skill: GatherSkill, has: (id: string) => boolean) => TOOLS.find((t) => t.skill === skill && has(t.item)) ?? null;

/** Chance for one swing to succeed: better with levels over the requirement and a better tool. */
export function swingChance(src: SourceDef, level: number, tool: ToolDef): number {
  return Math.max(0.08, Math.min(0.92, src.base + (level - src.level) * 0.012 + tool.bonus));
}

export interface SwingResult {
  /** Got one item. */
  got: boolean;
  /** The tree fell / the rock ran dry with this swing. */
  depleted: boolean;
}

/** One swing (rng 0–1). Only a success can use the source up. */
export function swing(src: SourceDef, level: number, tool: ToolDef, rng: () => number): SwingResult {
  const got = rng() < swingChance(src, level, tool);
  return { got, depleted: got && rng() < src.deplete };
}

// ------------------------------------------------------------------ rock fields

export interface Rock {
  id: string;
  type: RockId;
  at: WorldXZ;
  /** Rock size and look (0–1). */
  size: number;
  rot: number;
}

export interface Quarry {
  id: string;
  name: string;
  at: WorldXZ;
  rocks: Rock[];
}

/**
 * The rock fields: what types each one has. The first is near town and easy,
 * the further ones have the better ore (picked by distance from the centre).
 */
const QUARRY_KINDS: { name: string; types: RockId[] }[] = [
  { name: 'Kivikko', types: ['kivi', 'kivi', 'kivi', 'kupari'] },
  { name: 'Sorakuoppa', types: ['kivi', 'kivi', 'kupari', 'kupari'] },
  { name: 'Kalliopaljastuma', types: ['kivi', 'graniitti', 'graniitti', 'kupari'] },
  { name: 'Vanha louhos', types: ['graniitti', 'rauta', 'rauta', 'kivi'] },
  { name: 'Rautakallio', types: ['rauta', 'rauta', 'kvartsi', 'graniitti'] },
  { name: 'Kvartsisuoni', types: ['kvartsi', 'kvartsi', 'hopea', 'rauta'] },
  { name: 'Hopeakaivos', types: ['hopea', 'hopea', 'kvartsi', 'kulta'] },
  { name: 'Kultasuoni', types: ['kulta', 'kulta', 'hopea', 'kvartsi'] },
];

export interface QuarryChecks {
  /** The point is free land (no building, water, track, plot or square). */
  free: (p: WorldXZ) => boolean;
  /** The point is on or next to a road. */
  road: (p: WorldXZ, margin: number) => boolean;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

/**
 * Places the rock fields: candidates on a jittered grid, one field per
 * distance band so easy rocks are near the centre and gold far out. Each field
 * has its rocks in a loose ring with room to walk between them.
 */
export function placeQuarries(c: QuarryChecks, seed = 4242): Quarry[] {
  const rng = createRng(seed);
  const n = QUARRY_KINDS.length;
  const near = 250, far = 1650;
  const out: Quarry[] = [];
  const cands: WorldXZ[] = [];
  const step = 45;
  for (let x = Math.ceil(c.bounds.minX / step) * step; x < c.bounds.maxX; x += step)
    for (let z = Math.ceil(c.bounds.minZ / step) * step; z < c.bounds.maxZ; z += step) cands.push([x + (rng() - 0.5) * 20, z + (rng() - 0.5) * 20]);
  // shuffle (seeded) so the pick in each band is spread round the town
  for (let i = cands.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cands[i], cands[j]] = [cands[j]!, cands[i]!];
  }
  const ok = (p: WorldXZ) => c.free(p) && !c.road(p, 3);
  for (let k = 0; k < n; k++) {
    const lo = near + ((far - near) * k) / n, hi = near + ((far - near) * (k + 1)) / n;
    for (const at of cands) {
      const d = Math.hypot(at[0], at[1]);
      if (d < lo || d >= hi) continue;
      if (out.some((q) => Math.hypot(q.at[0] - at[0], q.at[1] - at[1]) < 220)) continue;
      // the whole field must be free: centre plus a ring at 7 m
      const ring = Array.from({ length: 8 }, (_, i): WorldXZ => [at[0] + Math.cos((i / 8) * Math.PI * 2) * 7, at[1] + Math.sin((i / 8) * Math.PI * 2) * 7]);
      if (!ok(at) || !ring.every(ok)) continue;
      const kind = QUARRY_KINDS[k]!;
      const rocks = kind.types.map((type, i): Rock => {
        const a = (i / kind.types.length) * Math.PI * 2 + rng() * 0.6;
        const r = 3.2 + rng() * 1.6;
        return { id: `q${k}r${i}`, type, at: [at[0] + Math.cos(a) * r, at[1] + Math.sin(a) * r], size: 0.8 + rng() * 0.5, rot: rng() * Math.PI * 2 };
      });
      out.push({ id: `q${k}`, name: kind.name, at, rocks });
      break;
    }
  }
  return out;
}

/** A respawn clock for used-up trees and rocks (seconds on the game clock). */
export class Depletion {
  private until = new Map<string, number>();
  /** Bumped on every change, for renderers that poll. */
  version = 0;
  deplete(id: string, now: number, seconds: number) {
    this.until.set(id, now + seconds);
    this.version++;
  }
  isDown(id: string, now: number): boolean {
    const t = this.until.get(id);
    return t !== undefined && t > now;
  }
  /** Drops entries whose time is up; true when something grew back. */
  tick(now: number): boolean {
    let changed = false;
    for (const [id, t] of this.until) if (t <= now) { this.until.delete(id); changed = true; }
    if (changed) this.version++;
    return changed;
  }
  ids(): string[] {
    return [...this.until.keys()];
  }
}

/** Felled trees and mined-out rocks (session only, like a RuneScape world). Ids: treeId(index), Rock.id. */
export const fallenTrees = new Depletion();
export const minedRocks = new Depletion();
/** Id of the tree at this index of the world's tree list. */
export const treeId = (i: number) => `t${i}`;
