/**
 * Fishing in Keravanjoki: what bites at which Kalastus level, the comic
 * "Tšernobyl" mutant fish (from the old factory pipe upstream), junk, and the
 * radiation you get from eating the wrong thing. Pure rules; useFishing runs
 * the cast → wait → bite → strike loop.
 */
import type { WorldXZ } from '../world/projection';

export interface FishDef {
  id: string;
  name: string;
  /** Kalastus level needed before it bites. */
  level: number;
  /** Relative chance among the fish you can catch. */
  weight: number;
  xp: number;
  value: number;
  icon: string;
  description: string;
  rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
  kind: 'fish' | 'mutant' | 'junk';
  /** Eating it raw (junk cannot be eaten). Mutants hurt and raise radiation. */
  effects?: { energy?: number; health?: number; radiation?: number };
}

const fish = (id: string, name: string, level: number, weight: number, xp: number, value: number, energy: number, health: number, rarity: FishDef['rarity'], description: string): FishDef => ({
  id, name, level, weight, xp, value, icon: '🐟', description, rarity, kind: 'fish', effects: { energy, ...(health ? { health } : {}) },
});
const mutant = (id: string, name: string, level: number, weight: number, xp: number, value: number, health: number, radiation: number, rarity: FishDef['rarity'], description: string): FishDef => ({
  id, name, level, weight, xp, value, icon: '☢️', description, rarity, kind: 'mutant', effects: { energy: 4, health: -health, radiation },
});
const junk = (id: string, name: string, weight: number, value: number, icon: string, description: string): FishDef => ({
  id, name, level: 1, weight, xp: 5, value, icon, description, rarity: 'common', kind: 'junk',
});

/** Everything that can come out of Keravanjoki. */
export const FISH: FishDef[] = [
  fish('salakka', 'Salakka', 1, 30, 12, 1, 4, 0, 'common', 'Pieni ja hopeinen. Melkein pelkkiä ruotoja.'),
  fish('sarki', 'Särki', 1, 34, 15, 1, 5, 0, 'common', 'Joen tavallisin kala. Kissa tykkää.'),
  fish('ahven', 'Ahven', 3, 26, 22, 3, 8, 0, 'common', 'Raidallinen ja piikikäs. Suomen kansalliskala.'),
  fish('kiiski', 'Kiiski', 5, 16, 25, 2, 6, 0, 'common', 'Limainen pikkupiikki. Keittoon kelpaa.'),
  fish('lahna', 'Lahna', 10, 18, 40, 5, 12, 0, 'uncommon', 'Leveä ja lättänä. Ruotoja riittää.'),
  fish('sayne', 'Säyne', 15, 14, 55, 6, 14, 0, 'uncommon', 'Punaevä, joka nousee keväällä jokeen kutemaan.'),
  fish('made', 'Made', 22, 10, 75, 9, 16, 4, 'uncommon', 'Liukas pohjakala, joka syö talvella parhaiten.'),
  fish('kuha', 'Kuha', 30, 8, 100, 14, 18, 5, 'rare', 'Lasisilmäinen herkku. Ravintolat maksaisivat tästä.'),
  fish('hauki', 'Hauki', 40, 7, 130, 18, 20, 6, 'rare', 'Hammashirviö kaislikosta.'),
  fish('taimen', 'Taimen', 55, 3, 180, 30, 22, 10, 'epic', 'Pilkullinen ja harvinainen. Joki on siis vielä elossa!'),
  fish('kuningashauki', 'Keravanjoen Kuningashauki', 75, 0.6, 600, 250, 40, 30, 'legendary', 'Legenda. Vanhat ukot sillalla puhuvat siitä vieläkin.'),
  mutant('hehkusarki', 'Hehkuva särki', 1, 30, 20, 4, 8, 12, 'uncommon', 'Hohtaa vihreää pimeässä. Ei kannata syödä.'),
  mutant('kolmisilma', 'Kolmisilmäinen ahven', 5, 22, 30, 8, 10, 15, 'uncommon', 'Katsoo sinua kolmella silmällä. Kaikilla kolmella syyttävästi.'),
  mutant('atomikiiski', 'Atomikiiski', 8, 18, 35, 9, 9, 18, 'uncommon', 'Rätisee kuin geigerlaskuri.'),
  mutant('kaksipaa', 'Kaksipäinen lahna', 12, 14, 50, 14, 14, 20, 'rare', 'Päät riitelevät keskenään siitä, kumpi ui.'),
  mutant('ydinmade', 'Ydinmade', 25, 9, 80, 22, 18, 25, 'rare', 'Lämmin kosketukselle. Liian lämmin.'),
  mutant('ismo', 'Isotooppi-Ismo, mutanttihauki', 45, 4, 220, 120, 25, 40, 'epic', 'Kahden metrin hehkuva hauki, jolla on jalat. Keräilijät maksavat tästä.'),
  junk('kumisaapas', 'Vanha kumisaapas', 30, 0, '🥾', 'Vasen. Oikea on vielä joessa.'),
  junk('karrynpyora', 'Ostoskärryn pyörä', 18, 1, '🛞', 'Prisman kärrystä. Se loppu on vielä joessa.'),
  junk('potkulauta', 'Upotettu sähköpotkulauta', 8, 15, '🛴', 'Joku jätti tämän sillalle. Ja joku toinen potkaisi sen jokeen.'),
];

export const FISH_BY_ID: Record<string, FishDef> = Object.fromEntries(FISH.map((f) => [f.id, f]));

/** Fishing rods: shorter waits and a firmer hook on the better one. */
export const RODS = {
  onkivapa: { wait: 1, hold: 0, levels: 0 },
  heittovapa: { wait: 0.7, hold: 0.1, levels: 5 },
} as const;
export type RodId = keyof typeof RODS;

/** The better rod you own, if any. */
export function bestRod(has: (id: string) => boolean): RodId | null {
  return has('heittovapa') ? 'heittovapa' : has('onkivapa') ? 'onkivapa' : null;
}

/** Seconds before a bite (rng 0–1). */
export function biteWait(rod: RodId, rng: () => number): number {
  return (3 + rng() * 6) * RODS[rod].wait;
}

/** How long the float stays down: you must strike inside this window. */
export function biteWindow(level: number): number {
  return Math.min(1.6, 1.1 + level * 0.008);
}

/** Share of mutants at a spot: the old factory pipe is full of them. */
export const MUTANT_SHARE = { normal: 0.07, toxic: 0.45 };
export const JUNK_SHARE = 0.07;

/**
 * What took the bait. `rng` is 0–1. Mutants and junk come by their share,
 * otherwise a fish weighted among those your level reaches.
 */
export function rollCatch(level: number, toxic: boolean, rod: RodId, rng: () => number): FishDef {
  const lv = level + RODS[rod].levels;
  const r = rng();
  const mutantShare = toxic ? MUTANT_SHARE.toxic : MUTANT_SHARE.normal;
  const kind: FishDef['kind'] = r < JUNK_SHARE ? 'junk' : r < JUNK_SHARE + mutantShare ? 'mutant' : 'fish';
  const pool = FISH.filter((f) => f.kind === kind && f.level <= lv);
  const total = pool.reduce((a, f) => a + f.weight, 0);
  let x = rng() * total;
  for (const f of pool) {
    x -= f.weight;
    if (x <= 0) return f;
  }
  return pool[pool.length - 1] ?? FISH[0]!;
}

/** Chance the hooked fish slips off before you land it. */
export function escapeChance(f: FishDef, level: number, rod: RodId): number {
  if (f.kind === 'junk') return 0;
  return Math.max(0.05, Math.min(0.6, 0.3 + (f.level - level) * 0.03 - level * 0.002 - RODS[rod].hold));
}

// ---------------------------------------------------------------- radiation

export const MAX_RADIATION = 100;
/** Every tick (seconds) radiation fades by one; above SICK it also costs health, above VERY_SICK energy too. */
export const RAD_TICK = 6;
export const RAD_SICK = 50;
export const RAD_VERY_SICK = 80;

/** One radiation tick: the new level and what it cost you this tick. */
export function radiationTick(rad: number): { radiation: number; health: number; energy: number } {
  if (rad <= 0) return { radiation: 0, health: 0, energy: 0 };
  return { radiation: Math.max(0, rad - 1), health: rad >= RAD_SICK ? -1 : 0, energy: rad >= RAD_VERY_SICK ? -1 : 0 };
}

/** A label for the HUD chip. */
export function radiationLabel(rad: number): string {
  return rad >= RAD_VERY_SICK ? 'Hehkut pimeässä' : rad >= RAD_SICK ? 'Säteilysairas' : rad >= 20 ? 'Kihelmöi' : 'Lievä';
}

// ---------------------------------------------------------------- spots

export interface FishingSpot {
  id: string;
  /** Where you stand on the bank. */
  at: WorldXZ;
  /** Where the float lands. */
  water: WorldXZ;
  name: string;
  toxic: boolean;
}

const SPOT_NAMES = ['Kaislikon reuna', 'Vanha laituri', 'Sillan alus', 'Pajukko', 'Koskenniska', 'Hiekkapoukama', 'Ukkojen paikka', 'Suvanto', 'Mutka', 'Kivikko'];

/**
 * Spots on the river bank, about every `step` metres along the river,
 * where `ok` says you can stand. The one nearest the middle of the river's
 * length is the old factory pipe (toxic).
 */
export function placeFishingSpots(river: WorldXZ[], halfWidth: number, ok: (p: WorldXZ) => boolean, step = 160): FishingSpot[] {
  const out: FishingSpot[] = [];
  let walked = 0, next = step / 2;
  for (let i = 0; i < river.length - 1; i++) {
    const a = river[i]!, b = river[i + 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const fx = (b[0] - a[0]) / len, fz = (b[1] - a[1]) / len;
    while (next <= walked + len) {
      const d = next - walked;
      next += step;
      const c: WorldXZ = [a[0] + fx * d, a[1] + fz * d];
      for (const side of [1, -1]) {
        const at: WorldXZ = [c[0] - fz * side * (halfWidth + 2), c[1] + fx * side * (halfWidth + 2)];
        if (!ok(at)) continue;
        const water: WorldXZ = [c[0] - fz * side * halfWidth * 0.45, c[1] + fx * side * halfWidth * 0.45];
        out.push({ id: `fish${out.length}`, at, water, name: SPOT_NAMES[out.length % SPOT_NAMES.length]!, toxic: false });
        break;
      }
    }
    walked += len;
  }
  if (out.length) {
    const mid = out[Math.floor(out.length / 2)]!;
    mid.toxic = true;
    mid.name = 'Vanhan tehtaan putki';
  }
  return out;
}
