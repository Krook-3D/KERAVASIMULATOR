import type { CrewMood } from '../street/provoke';
import { fatBurn, fatFromEating, START_BODY } from '../player/body';
import type { EquipmentSlot, LngLat, Player, Reward } from '../../types/game';
import { ITEMS } from '../../data/items';
import { MAX_RADIATION } from '../fishing/fish';
import { KARMA_MAX, KARMA_MIN, STEAL_KARMA } from '../shop/shop';
import { ROINA, STRAIN_DECAY_PER_MIN, strainEffect, type RoinaId } from '../gym/roina';
import { createPlayer, MAX_ENERGY } from '../player/createPlayer';
import { FURNITURE, recipeById } from '../crafting/crafting';
import { levelFromXp } from '../xp/xp';
import { defaultAppearance, type Appearance } from '../player/appearance';

export interface GameState {
  player: Player | null;
}

export type GameAction =
  | { type: 'createCharacter'; name: string; color: string; appearance?: Appearance }
  | { type: 'setAppearance'; appearance: Partial<Appearance>; cost?: number }
  | { type: 'movePlayer'; position: LngLat }
  | { type: 'finishIntro'; position: LngLat }
  | { type: 'setQuestStep'; questId: string; step: number; completed?: boolean }
  | { type: 'grantReward'; reward: Reward }
  | { type: 'addItem'; itemId: string; quantity?: number }
  | { type: 'removeItem'; itemId: string; quantity?: number }
  | { type: 'equipItem'; itemId: string; hand?: 'handL' | 'handR' }
  | { type: 'unequip'; slot: EquipmentSlot }
  | { type: 'pickupLoot'; lootId: string; itemId: string }
  | { type: 'buyBasket'; basket: Record<string, number>; total: number }
  | { type: 'stealItem'; itemId: string }
  | { type: 'caughtStealing'; karma: number }
  | { type: 'adjustKarma'; amount: number }
  | { type: 'setCrewMood'; crewId: string; mood: CrewMood }
  | { type: 'buyPlot'; plotId: string; price: number }
  | { type: 'sellPlot'; plotId: string; value: number }
  | { type: 'buildStage'; plotId: string; needs: Record<string, number>; energy: number; xp: number; advance: boolean; upgrade?: string; color?: string }
  | { type: 'setPlot'; plotId: string; patch: Partial<import('../world/plots').PlotState>; money?: number; energy?: number }
  | { type: 'recordLift'; lift: string; kg: number }
  | { type: 'eatItem'; itemId: string }
  | { type: 'useUp'; itemId: string }
  | { type: 'useRoina'; id: RoinaId }
  | { type: 'tickBuffs'; dt: number }
  | { type: 'confiscateDrugs' }
  | { type: 'cook'; ingredients: Record<string, number>; out: string; xp: number }
  | { type: 'adjustStats'; energy?: number; money?: number; health?: number; radiation?: number }
  | { type: 'buyCar'; model: import('../vehicle/cars').CarModelId; color: string; price: number; at: { x: number; z: number; yaw: number } }
  | { type: 'sellCar'; value: number }
  | { type: 'parkCar'; x: number; z: number; yaw: number }
  | { type: 'craft'; recipeId: string }
  | { type: 'placeFurniture'; plotId: string; slot: import('../crafting/crafting').FurnitureSlot; itemId: string | null }
  | { type: 'resetGame' };

export const initialGameState: GameState = { player: null };

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'createCharacter':
      return { player: createPlayer(action.name, action.color, action.appearance) };
    case 'setAppearance': {
      const p = state.player;
      if (!p) return state;
      const cost = action.cost ?? 0;
      if (p.money < cost) return state;
      return { player: { ...p, money: p.money - cost, appearance: { ...defaultAppearance(p.color), ...p.appearance, ...action.appearance } } };
    }
    case 'movePlayer':
      return state.player ? { player: { ...state.player, position: action.position } } : state;
    case 'finishIntro':
      return state.player ? { player: { ...state.player, introDone: true, position: action.position } } : state;
    case 'setQuestStep': {
      if (!state.player) return state;
      const quests = { ...state.player.quests, [action.questId]: { status: action.completed ? ('completed' as const) : ('active' as const), objectiveIndex: action.step } };
      return { player: { ...state.player, quests } };
    }
    case 'grantReward':
      return state.player ? { player: applyReward(state.player, action.reward) } : state;
    case 'addItem':
      return state.player ? { player: obtain(state.player, action.itemId, action.quantity ?? 1) } : state;
    case 'removeItem':
      return state.player ? { player: removeItem(state.player, action.itemId, action.quantity ?? Infinity) } : state;
    case 'equipItem':
      return state.player ? { player: equipItem(state.player, action.itemId, action.hand) } : state;
    case 'unequip':
      return state.player ? { player: unequip(state.player, action.slot) } : state;
    case 'pickupLoot': {
      const p = state.player;
      if (!p || p.lootTaken?.includes(action.lootId) || !canAdd(p, action.itemId)) return state;
      return { player: { ...obtain(p, action.itemId, 1), lootTaken: [...(p.lootTaken ?? []), action.lootId] } };
    }
    case 'buyBasket': {
      const p = state.player;
      if (!p || p.money < action.total) return state;
      const ids = Object.keys(action.basket);
      const newSlots = ids.filter((id) => !p.inventory.some((s) => s.itemId === id)).length;
      if (p.inventory.length + newSlots > INVENTORY_SIZE) return state;
      let next: Player = { ...p, money: Math.round((p.money - action.total) * 100) / 100 };
      for (const id of ids) next = obtain(next, id, action.basket[id]!);
      return { player: next };
    }
    case 'stealItem': {
      const p = state.player;
      if (!p || !canAdd(p, action.itemId)) return state;
      const stolen = { ...p.stolen, [action.itemId]: (p.stolen?.[action.itemId] ?? 0) + 1 };
      const got = obtain(p, action.itemId, 1);
      return { player: { ...got, stolen, karma: clampKarma((got.karma ?? 0) + STEAL_KARMA), sinceCaught: (p.sinceCaught ?? 0) + 1 } };
    }
    case 'caughtStealing': {
      const p = state.player;
      if (!p) return state;
      // the guard takes back everything still hot
      let next: Player = p;
      for (const [id, n] of Object.entries(p.stolen ?? {})) next = removeItem(next, id, n);
      return { player: { ...next, stolen: {}, sinceCaught: 0, karma: clampKarma((p.karma ?? 0) + action.karma) } };
    }
    case 'buyCar': {
      const p = state.player;
      if (!p || p.car || p.money < action.price) return state;
      return { player: { ...p, money: Math.round((p.money - action.price) * 100) / 100, car: { model: action.model, color: action.color, ...action.at } } };
    }
    case 'sellCar': {
      const p = state.player;
      if (!p?.car) return state;
      const { car: _sold, ...rest } = p;
      return { player: { ...rest, money: Math.round((p.money + action.value) * 100) / 100 } };
    }
    case 'parkCar': {
      const p = state.player;
      if (!p?.car) return state;
      return { player: { ...p, car: { ...p.car, x: action.x, z: action.z, yaw: action.yaw } } };
    }
    case 'buyPlot': {
      const p = state.player;
      if (!p || p.plots?.[action.plotId] || p.money < action.price) return state;
      return { player: { ...p, money: Math.round((p.money - action.price) * 100) / 100, plots: { ...p.plots, [action.plotId]: { stage: 0 } } } };
    }
    case 'sellPlot': {
      const p = state.player;
      if (!p?.plots?.[action.plotId]) return state;
      const plots = { ...p.plots };
      delete plots[action.plotId];
      return { player: { ...p, money: Math.round((p.money + action.value) * 100) / 100, plots } };
    }
    case 'buildStage': {
      // uses the materials and energy, gives Rakentaminen XP and (for a house stage) moves the house on
      const p = state.player;
      const plot = p?.plots?.[action.plotId];
      if (!p || !plot) return state;
      const have = (id: string) => p.inventory.reduce((a, s) => a + (s.itemId === id ? s.quantity : 0), 0);
      if (Object.entries(action.needs).some(([id, n]) => have(id) < n)) return state;
      let next = p;
      for (const [id, n] of Object.entries(action.needs)) next = removeItem(next, id, n);
      const skills = { ...next.skills, construction: { xp: (next.skills.construction?.xp ?? 0) + action.xp } };
      const energy = Math.max(0, next.energy - action.energy);
      const nextPlot = {
        ...plot,
        stage: plot.stage + (action.advance ? 1 : 0),
        ...(action.upgrade && !plot.upgrades?.includes(action.upgrade) ? { upgrades: [...(plot.upgrades ?? []), action.upgrade] } : {}),
        ...(action.color ? { color: action.color } : {}),
      };
      const body = { ...(next.body ?? START_BODY), fat: Math.max(0, (next.body ?? START_BODY).fat - fatBurn(action.energy)) };
      return { player: { ...next, skills, energy, body, plots: { ...next.plots, [action.plotId]: nextPlot } } };
    }
    case 'setPlot': {
      const p = state.player;
      const plot = p?.plots?.[action.plotId];
      if (!p || !plot) return state;
      const patched = { ...plot, ...action.patch };
      for (const k of Object.keys(action.patch) as (keyof typeof patched)[]) if (action.patch[k] === undefined) delete patched[k];
      return {
        player: {
          ...p,
          money: Math.round((p.money + (action.money ?? 0)) * 100) / 100,
          energy: Math.min(MAX_ENERGY, Math.max(0, p.energy + (action.energy ?? 0))),
          plots: { ...p.plots, [action.plotId]: patched },
        },
      };
    }
    case 'recordLift': {
      const p = state.player;
      if (!p || action.lift !== 'deadlift') return state;
      const body = p.body ?? START_BODY;
      return action.kg > body.deadlift ? { player: { ...p, body: { ...body, deadlift: action.kg } } } : state;
    }
    case 'setCrewMood':
      return state.player ? { player: { ...state.player, crewMood: { ...state.player.crewMood, [action.crewId]: action.mood } } } : state;
    case 'adjustKarma':
      return state.player ? { player: { ...state.player, karma: clampKarma((state.player.karma ?? 0) + action.amount) } } : state;
    case 'cook': {
      const p = state.player;
      if (!p) return state;
      if (!Object.entries(action.ingredients).every(([id, n]) => (p.inventory.find((s) => s.itemId === id)?.quantity ?? 0) >= n)) return state;
      let next = p;
      for (const [id, n] of Object.entries(action.ingredients)) next = removeItem(next, id, n);
      // a full pack keeps its ingredients rather than losing the dish
      if (!canAdd(next, action.out)) return state;
      next = addItem(next, action.out, 1);
      return { player: applyReward(next, { skillXp: { cooking: action.xp } }) };
    }
    case 'useRoina': {
      const p = state.player;
      const d = ROINA[action.id];
      if (!p || !d || !p.inventory.some((s) => s.itemId === action.id)) return state;
      const next = removeItem(p, action.id, 1);
      const buffs = (p.buffs ?? []).filter((b) => b.id !== action.id && b.left > 0);
      if (d.duration > 0) buffs.push({ id: action.id, left: d.duration });
      const body = p.body ?? START_BODY;
      return { player: { ...next, buffs, strain: Math.max(0, Math.min(100, (p.strain ?? 0) + d.strain)), body: d.strain > 0 ? { ...body, roina: body.roina + d.strain / 100 } : body } };
    }
    case 'tickBuffs': {
      const p = state.player;
      if (!p || (!p.buffs?.length && !p.strain)) return state;
      const mins = action.dt / 60;
      const buffs = (p.buffs ?? []).map((b) => ({ ...b, left: b.left - action.dt })).filter((b) => b.left > 0);
      const strain = Math.max(0, (p.strain ?? 0) - STRAIN_DECAY_PER_MIN * mins);
      const drain = strainEffect(p.strain ?? 0).healthPerMin * mins;
      return { player: { ...p, buffs, strain, health: Math.max(1, Math.min(100, p.health + drain)) } };
    }
    case 'confiscateDrugs': {
      const p = state.player;
      if (!p) return state;
      let next = p;
      for (const s of p.inventory) if (ITEMS[s.itemId]?.category === 'drug') next = removeItem(next, s.itemId, s.quantity);
      return { player: next };
    }
    case 'useUp': {
      // one of the item is used up: from the backpack if there's a spare, else from the hand
      const p = state.player;
      if (!p) return state;
      if (p.inventory.some((s) => s.itemId === action.itemId)) return { player: removeItem(p, action.itemId, 1) };
      const equipment = { ...p.equipment };
      // a two-handed item is held in both hands: both are freed
      const both = ITEMS[action.itemId]?.hands === 2;
      for (const [k, v] of Object.entries(equipment))
        if (v === action.itemId) {
          delete equipment[k as EquipmentSlot];
          if (!both) break;
        }
      return { player: { ...p, equipment } };
    }
    case 'eatItem': {
      const p = state.player;
      const def = ITEMS[action.itemId];
      if (!p || !def?.effects || !p.inventory.some((s) => s.itemId === action.itemId)) return state;
      const next = removeItem(p, action.itemId, 1);
      const body = p.body ?? START_BODY;
      return {
        player: {
          ...next,
          body: { ...body, fat: Math.min(1, body.fat + fatFromEating(p.energy, def.effects.energy ?? 0)) },
          energy: Math.min(MAX_ENERGY, next.energy + (def.effects.energy ?? 0)),
          health: Math.max(0, Math.min(100, next.health + (def.effects.health ?? 0))),
          ...(def.effects.radiation ? { radiation: Math.min(MAX_RADIATION, (p.radiation ?? 0) + def.effects.radiation) } : {}),
        },
      };
    }
    case 'adjustStats': {
      const p = state.player;
      if (!p) return state;
      const clamp = (v: number, max: number) => Math.max(0, Math.min(max, Math.round(v)));
      return {
        player: {
          ...p,
          energy: clamp(p.energy + (action.energy ?? 0), MAX_ENERGY),
          health: clamp(p.health + (action.health ?? 0), 100),
          money: Math.max(0, Math.round((p.money + (action.money ?? 0)) * 100) / 100),
          ...(action.radiation ? { radiation: Math.max(0, Math.min(MAX_RADIATION, (p.radiation ?? 0) + action.radiation)) } : {}),
          ...((action.energy ?? 0) < 0 ? { body: { ...(p.body ?? START_BODY), fat: Math.max(0, (p.body ?? START_BODY).fat - fatBurn(-(action.energy ?? 0))) } } : {}),
        },
      };
    }
    case 'craft': {
      // Käsityö at the workbench: uses the materials, gives the product and XP
      const p = state.player;
      const rec = recipeById(action.recipeId);
      if (!p || !rec || levelFromXp(p.skills.crafting?.xp ?? 0) < rec.level) return state;
      const have = (id: string) => p.inventory.reduce((a, s) => a + (s.itemId === id ? s.quantity : 0), 0);
      if (Object.entries(rec.needs).some(([id, n]) => have(id) < n)) return state;
      let next = p;
      for (const [id, n] of Object.entries(rec.needs)) next = removeItem(next, id, n);
      if (!canAdd(next, rec.out)) return state;
      next = obtain(next, rec.out, rec.count);
      return { player: { ...next, skills: { ...next.skills, crafting: { xp: (next.skills.crafting?.xp ?? 0) + rec.xp } } } };
    }
    case 'placeFurniture': {
      // put a piece in its place at home (the old one goes back in the pack), or take it out
      const p = state.player;
      const plot = p?.plots?.[action.plotId];
      if (!p || !plot) return state;
      const furniture = { ...plot.furniture };
      let next = p;
      const old = furniture[action.slot];
      if (action.itemId) {
        const def = FURNITURE[action.itemId];
        if (!def || def.slot !== action.slot || !p.inventory.some((s) => s.itemId === action.itemId)) return state;
        next = removeItem(next, action.itemId, 1);
        furniture[action.slot] = action.itemId;
      } else delete furniture[action.slot];
      if (old) {
        if (!canAdd(next, old)) return state;
        next = addItem(next, old, 1);
      }
      return { player: { ...next, plots: { ...next.plots, [action.plotId]: { ...plot, furniture } } } };
    }
    case 'resetGame':
      return initialGameState;
  }
}

/** Backpack size: distinct item stacks. */
export const INVENTORY_SIZE = 30;

/** Is there room in the backpack for one more of `itemId`? */
export function canAdd(p: Player, itemId: string): boolean {
  return p.inventory.some((s) => s.itemId === itemId) || p.inventory.length < INVENTORY_SIZE;
}

function addItem(p: Player, itemId: string, quantity: number): Player {
  if (!canAdd(p, itemId) && ITEMS[itemId]?.category !== 'quest') return p; // full: the item is lost (callers check canAdd first); quest items always fit
  const inv = p.inventory.map((s) => ({ ...s }));
  const slot = inv.find((s) => s.itemId === itemId);
  if (slot) slot.quantity += quantity;
  else inv.push({ itemId, quantity });
  return { ...p, inventory: inv };
}

/** Karma change for obtaining `quantity` of an item (harmful goods cost karma). */
export function harmKarma(itemId: string, quantity = 1): number {
  return -(ITEMS[itemId]?.harm ?? 0) * quantity;
}

/** A new item enters the backpack (bought, stolen, found, given): harmful goods cost karma. */
function obtain(p: Player, itemId: string, quantity: number): Player {
  // quest items always fit, so a full pack can't block a quest (the jail file)
  if (!canAdd(p, itemId) && ITEMS[itemId]?.category !== 'quest') return p;
  const next = addItem(p, itemId, quantity);
  const k = harmKarma(itemId, quantity);
  return k ? { ...next, karma: clampKarma((p.karma ?? 0) + k) } : next;
}

function removeItem(p: Player, itemId: string, quantity: number): Player {
  const inv = p.inventory
    .map((s) => (s.itemId === itemId ? { ...s, quantity: s.quantity - quantity } : s))
    .filter((s) => s.quantity > 0);
  // hot goods leave with the item (sold, eaten, dropped)
  let stolen = p.stolen;
  const hot = stolen?.[itemId];
  if (hot) {
    const left = inv.find((s) => s.itemId === itemId)?.quantity ?? 0;
    stolen = { ...stolen };
    if (left > 0) stolen[itemId] = Math.min(hot, left);
    else delete stolen[itemId];
  }
  return { ...p, inventory: inv, stolen };
}

const clampKarma = (k: number) => Math.max(KARMA_MIN, Math.min(KARMA_MAX, Math.round(k)));

const HANDS = ['handL', 'handR'] as const;

/** Hold an item: 1-handed goes to the requested (or a free) hand, 2-handed takes both. */
function equipItem(p: Player, itemId: string, hand?: 'handL' | 'handR'): Player {
  const def = ITEMS[itemId];
  if (!def?.hands || !p.inventory.some((s) => s.itemId === itemId)) return p;
  let next = removeItem(p, itemId, 1);
  const eq = next.equipment;
  const twoHandedHeld = eq.handL && eq.handL === eq.handR && ITEMS[eq.handL]?.hands === 2;
  let targets: EquipmentSlot[];
  if (def.hands === 2 || twoHandedHeld) {
    targets = def.hands === 2 ? [...HANDS] : [hand ?? 'handR'];
    // a two-handed item leaves both hands either way
    if (twoHandedHeld) next = unequip(next, 'handR');
    for (const h of HANDS) if (def.hands === 2) next = unequip(next, h);
  } else {
    const free = HANDS.find((h) => !eq[h]);
    targets = [hand ?? free ?? 'handR'];
    next = unequip(next, targets[0]!);
  }
  if (next.inventory.length > INVENTORY_SIZE) return p; // no room to swap out what was held
  const equipment = { ...next.equipment };
  for (const t of targets) equipment[t] = itemId;
  return { ...next, equipment };
}

/** Put a held item back in the backpack (a 2-handed item frees both hands). */
function unequip(p: Player, slot: EquipmentSlot): Player {
  const id = p.equipment[slot];
  if (!id) return p;
  if (!canAdd(p, id)) return p;
  const equipment = { ...p.equipment };
  for (const [k, v] of Object.entries(equipment)) if (v === id && (k === slot || ITEMS[id]?.hands === 2)) delete equipment[k as EquipmentSlot];
  return addItem({ ...p, equipment }, id, 1);
}

function applyReward(p: Player, r: Reward): Player {
  let next: Player = { ...p, xp: p.xp + (r.xp ?? 0), money: Math.round((p.money + (r.money ?? 0)) * 100) / 100 };
  if (r.skillXp) {
    const skills = { ...next.skills };
    for (const [id, xp] of Object.entries(r.skillXp)) {
      const k = id as keyof typeof skills;
      skills[k] = { xp: (skills[k]?.xp ?? 0) + (xp ?? 0) };
    }
    next = { ...next, skills };
  }
  for (const it of r.items ?? []) next = obtain(next, it.itemId, it.quantity);
  return next;
}
