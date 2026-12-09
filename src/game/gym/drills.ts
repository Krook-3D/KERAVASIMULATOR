/**
 * Kamppailu (martial) drills at Ahjo Training Center. Bag work is the safe
 * start, wrestling with the coach gives more and a bit of Voima, sparring in
 * the ring gives the most but needs some skill and can hurt.
 */
export type DrillId = 'bag' | 'wrestle' | 'spar';

export interface DrillDef {
  id: DrillId;
  name: string;
  blurb: string;
  energy: number;
  /** Kamppailu level needed. */
  level: number;
  /** Base Kamppailu XP per round (±15 %). */
  xp: number;
  strengthXp?: number;
  /** Chance to take a hit, and how much it hurts. */
  hurtChance?: number;
  hurt?: number;
}

export const DRILLS: Record<DrillId, DrillDef> = {
  bag: { id: 'bag', name: 'Säkkitreeni', blurb: 'Kolme erää säkkiä. Tekniikka ja iskuvoima.', energy: 8, level: 1, xp: 34 },
  wrestle: { id: 'wrestle', name: 'Paini valmentajan kanssa', blurb: 'Clinchiä ja kaatoja matolla. Paina nuolinäppäintä oikeaan aikaan, tai valmentaja niputtaa sinut. Kehittää myös Voimaa.', energy: 12, level: 3, xp: 50, strengthXp: 15 },
  spar: { id: 'spar', name: 'Thaiboxing-sparri kehässä', blurb: 'Kevyt ottelu toisen treenaajan kanssa. Eniten oppia, mutta voi sattua.', energy: 15, level: 6, xp: 80, hurtChance: 0.45, hurt: 10 },
};

/** XP for one round: a bit more as you level, `roll` 0–1 adds ±15 %. */
export const drillXp = (d: DrillDef, martial: number, roll: number) => Math.round(d.xp * (1 + Math.min(1, martial / 40)) * (0.85 + roll * 0.3));

// ---------------------------------------------------------------- timing rounds

/** Wrestling and sparring are played: an arrow shows up and you press it in time. */
export const TIMED_DRILLS: DrillId[] = ['wrestle', 'spar'];
export const ARROWS = ['up', 'down', 'left', 'right'] as const;
export type Arrow = (typeof ARROWS)[number];
export const ARROW_GLYPH: Record<Arrow, string> = { up: '↑', down: '↓', left: '←', right: '→' };
/** Keyboard key → arrow (WASD works too). */
export function arrowOf(key: string): Arrow | null {
  switch (key.toLowerCase()) {
    case 'arrowup': case 'w': return 'up';
    case 'arrowdown': case 's': return 'down';
    case 'arrowleft': case 'a': return 'left';
    case 'arrowright': case 'd': return 'right';
    default: return null;
  }
}
/** Prompts per round, the pause between them and the wait before the first (seconds). */
export const ROUND = { prompts: 6, gap: 1.15, lead: 1 };
/** Seconds you have to press the arrow: more with Kamppailu. */
export const promptWindow = (martial: number) => Math.min(1.4, 0.8 + martial * 0.012);

export interface RoundResult {
  xp: number;
  strengthXp: number;
  hurt: number;
  /** Wrestling: you lost more exchanges than you won and got pinned. */
  pinned: boolean;
}

/**
 * The end of a timed round. Hits are the arrows you got in time; the XP
 * shrinks with every miss (a third of it if you missed them all), getting
 * pinned costs a further quarter, and sparring misses are hits to the face.
 */
export function roundResult(d: DrillDef, martial: number, hits: number, total: number, roll: number): RoundResult {
  const share = total ? hits / total : 0;
  const misses = total - hits;
  const pinned = d.id === 'wrestle' && misses > total / 2;
  const k = (0.33 + 0.67 * share) * (pinned ? 0.75 : 1);
  return {
    xp: Math.round(drillXp(d, martial, roll) * k),
    strengthXp: d.strengthXp ? Math.round(d.strengthXp * k) : 0,
    hurt: d.hurt ? Math.round(((d.hurt * 1.6) * misses) / Math.max(1, total)) : 0,
    pinned,
  };
}
