/**
 * Käsityö (crafting): turn logs, stone and ore into planks, slabs and metal
 * bars at a workbench, and those into tools, jewellery and furniture for your
 * own home. Pure rules; useCrafting shows the menus and runs the timed work,
 * useHome places the furniture.
 */

export type RecipeGroup = 'puu' | 'kivi' | 'metalli' | 'tyokalut' | 'korut' | 'kalusteet';

export const GROUP_NAMES: Record<RecipeGroup, string> = {
  puu: '🪵 Puutyöt',
  kivi: '🪨 Kivityöt',
  metalli: '🔥 Sulatus',
  tyokalut: '🪓 Työkalut',
  korut: '💍 Korut',
  kalusteet: '🛋️ Kalusteet',
};

export interface Recipe {
  id: string;
  group: RecipeGroup;
  /** What comes out and how many. */
  out: string;
  count: number;
  needs: Record<string, number>;
  /** Käsityö level needed. */
  level: number;
  xp: number;
  /** Seconds of work. */
  time: number;
}

const r = (id: string, group: RecipeGroup, out: string, count: number, needs: Record<string, number>, level: number, xp: number, time = 3): Recipe => ({ id, group, out, count, needs, level, xp, time });

export const RECIPES: Recipe[] = [
  // logs → planks (kuusi makes the same boards the house is built from)
  r('lauta', 'puu', 'lauta', 3, { kuusitukki: 1 }, 1, 12),
  r('koivulankku', 'puu', 'koivulankku', 2, { koivutukki: 1 }, 12, 28),
  r('mantylankku', 'puu', 'mantylankku', 2, { mantytukki: 1 }, 25, 50),
  r('ikihonkalankku', 'puu', 'ikihonkalankku', 2, { ikihonkatukki: 1 }, 55, 140, 4),
  // stone
  r('kivilaatta', 'kivi', 'kivilaatta', 1, { kivi: 3 }, 5, 20),
  r('graniittilaatta', 'kivi', 'graniittilaatta', 1, { graniitti: 2 }, 22, 55),
  // smelting: ore plus a log for the fire
  r('kupariharkko', 'metalli', 'kupariharkko', 1, { kuparimalmi: 2, kuusitukki: 1 }, 10, 35),
  r('rautaharkko', 'metalli', 'rautaharkko', 1, { rautamalmi: 2, kuusitukki: 1 }, 28, 70),
  r('hopeaharkko', 'metalli', 'hopeaharkko', 1, { hopeamalmi: 2, koivutukki: 1 }, 48, 120),
  r('kultavalanne', 'metalli', 'kultavalanne', 1, { kultamalmi: 2, mantytukki: 1 }, 62, 190, 4),
  // tools: the better axe and pick can be made as well as bought
  r('metsurinkirves', 'tyokalut', 'metsurinkirves', 1, { rautaharkko: 2, koivulankku: 1 }, 32, 160, 5),
  r('terashakku', 'tyokalut', 'terashakku', 1, { rautaharkko: 3, koivulankku: 1 }, 34, 180, 5),
  // jewellery
  r('kuparisormus', 'korut', 'kuparisormus', 1, { kupariharkko: 1 }, 15, 45),
  r('hopeasormus', 'korut', 'hopeasormus', 1, { hopeaharkko: 1, ametisti: 1 }, 52, 160, 4),
  r('kultaketju', 'korut', 'kultaketju', 1, { kultavalanne: 2 }, 66, 260, 5),
  r('kultaranneke', 'korut', 'kultaranneke', 1, { kultavalanne: 3, safiiri: 1 }, 72, 380, 5),
  // furniture for the home
  r('jakkara', 'kalusteet', 'jakkara', 1, { lauta: 4 }, 1, 30, 4),
  r('puupoyta', 'kalusteet', 'puupoyta', 1, { lauta: 8 }, 6, 60, 5),
  r('puusanky', 'kalusteet', 'puusanky', 1, { lauta: 10 }, 10, 80, 5),
  r('kivitakka', 'kalusteet', 'kivitakka', 1, { kivilaatta: 6, kivi: 6 }, 14, 120, 6),
  r('kirjahylly', 'kalusteet', 'kirjahylly', 1, { koivulankku: 6 }, 18, 140, 5),
  r('kuparilamppu', 'kalusteet', 'kuparilamppu', 1, { kupariharkko: 3 }, 20, 130, 5),
  r('koivupoyta', 'kalusteet', 'koivupoyta', 1, { koivulankku: 8 }, 24, 200, 6),
  r('keinutuoli', 'kalusteet', 'keinutuoli', 1, { koivulankku: 6, rautaharkko: 1 }, 30, 260, 6),
  r('graniittikeittio', 'kalusteet', 'graniittikeittio', 1, { graniittilaatta: 6, mantylankku: 4, rautaharkko: 2 }, 38, 420, 7),
  r('mantysanky', 'kalusteet', 'mantysanky', 1, { mantylankku: 10 }, 42, 400, 7),
  r('graniittitakka', 'kalusteet', 'graniittitakka', 1, { graniittilaatta: 8, rautaharkko: 2 }, 46, 520, 7),
  r('kristallikruunu', 'kalusteet', 'kristallikruunu', 1, { hopeaharkko: 3, kvartsi: 6 }, 58, 800, 8),
  r('ikihonkasanky', 'kalusteet', 'ikihonkasanky', 1, { ikihonkalankku: 8, kultavalanne: 2 }, 80, 1600, 9),
  r('kristallivitriini', 'kalusteet', 'kristallivitriini', 1, { ikihonkalankku: 4, kvartsi: 4, keravankristalli: 1 }, 90, 2500, 9),
];

export const recipeById = (id: string) => RECIPES.find((x) => x.id === id);

// ------------------------------------------------------------------ furniture

/** Places in the home where one piece of furniture goes. */
export type FurnitureSlot = 'sanky' | 'poyta' | 'istuin' | 'takka' | 'hylly' | 'valo' | 'keittio';

export const SLOT_NAMES: Record<FurnitureSlot, string> = {
  sanky: 'Sängyn paikka',
  poyta: 'Pöydän paikka',
  istuin: 'Tuolin paikka',
  takka: 'Takan paikka',
  hylly: 'Hyllyn paikka',
  valo: 'Kattovalaisin',
  keittio: 'Keittiö',
};

export interface FurnitureDef {
  item: string;
  slot: FurnitureSlot;
  /** Mukavuus (comfort) points it adds to the home. */
  comfort: number;
}

export const FURNITURE: Record<string, FurnitureDef> = {
  jakkara: { item: 'jakkara', slot: 'istuin', comfort: 2 },
  keinutuoli: { item: 'keinutuoli', slot: 'istuin', comfort: 8 },
  puupoyta: { item: 'puupoyta', slot: 'poyta', comfort: 3 },
  koivupoyta: { item: 'koivupoyta', slot: 'poyta', comfort: 7 },
  puusanky: { item: 'puusanky', slot: 'sanky', comfort: 5 },
  mantysanky: { item: 'mantysanky', slot: 'sanky', comfort: 12 },
  ikihonkasanky: { item: 'ikihonkasanky', slot: 'sanky', comfort: 25 },
  kivitakka: { item: 'kivitakka', slot: 'takka', comfort: 6 },
  graniittitakka: { item: 'graniittitakka', slot: 'takka', comfort: 14 },
  kirjahylly: { item: 'kirjahylly', slot: 'hylly', comfort: 5 },
  kristallivitriini: { item: 'kristallivitriini', slot: 'hylly', comfort: 22 },
  kuparilamppu: { item: 'kuparilamppu', slot: 'valo', comfort: 4 },
  kristallikruunu: { item: 'kristallikruunu', slot: 'valo', comfort: 15 },
  graniittikeittio: { item: 'graniittikeittio', slot: 'keittio', comfort: 12 },
};

export const isFurniture = (id: string) => id in FURNITURE;

/** Home comfort: the sum over the placed furniture. */
export function comfort(furniture: Partial<Record<FurnitureSlot, string>> | undefined): number {
  return Object.values(furniture ?? {}).reduce((a, id) => a + (id ? FURNITURE[id]?.comfort ?? 0 : 0), 0);
}

/** Extra energy from resting at home: one per two comfort points, at most +40. */
export const comfortRest = (c: number) => Math.min(40, Math.floor(c / 2));
/** Extra rent per hour: one euro per five comfort points. */
export const comfortRent = (c: number) => Math.floor(c / 5);

/** Can this recipe be made now? The first reason it can't, or null. */
export function craftProblem(rec: Recipe, level: number, count: (id: string) => number): 'level' | 'materials' | null {
  if (level < rec.level) return 'level';
  if (Object.entries(rec.needs).some(([id, n]) => count(id) < n)) return 'materials';
  return null;
}

/** How many times in a row the recipe can be made with what you carry. */
export function craftableTimes(rec: Recipe, count: (id: string) => number): number {
  return Math.min(...Object.entries(rec.needs).map(([id, n]) => Math.floor(count(id) / n)));
}
