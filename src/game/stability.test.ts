import { describe, expect, it } from 'vitest';
import { gameReducer, INVENTORY_SIZE, type GameState } from './store/gameReducer';
import { createPlayer } from './player/createPlayer';
import { RECIPES } from './cooking/recipes';
import { WaterIndex, waterBlocks } from './world/water';
import { needsRescue } from './world/spawn';
import type { Player } from '../types/game';
import type { WorldXZ } from './world/projection';

/** Regression tests for the Sprint 6 stability fixes. */
const fresh = (): GameState => ({ player: createPlayer('Testi') });
const qty = (p: Player | null, id: string) => p?.inventory.find((s) => s.itemId === id)?.quantity ?? 0;

describe('cooking with a full backpack', () => {
  it('keeps the ingredients instead of losing the dish', () => {
    const munakas = RECIPES.find((r) => r.id === 'munakas')!;
    let s = fresh();
    // eggs x2 and milk x2 stay in the pack after cooking, so no slot frees up
    s = gameReducer(s, { type: 'addItem', itemId: 'kananmunat', quantity: 2 });
    s = gameReducer(s, { type: 'addItem', itemId: 'maito', quantity: 2 });
    for (let i = 0; s.player!.inventory.length < INVENTORY_SIZE; i++) s = gameReducer(s, { type: 'addItem', itemId: `fake_${i}` });
    const before = s;
    s = gameReducer(s, { type: 'cook', ingredients: munakas.ingredients, out: munakas.out, xp: munakas.xp });
    expect(s).toBe(before);
    expect(qty(s.player, 'kananmunat')).toBe(2);
    expect(qty(s.player, munakas.out)).toBe(0);
  });
});

describe('items used up from the hands', () => {
  it('frees both hands for a two-handed item', () => {
    let s = gameReducer(fresh(), { type: 'addItem', itemId: 'pesapallomaila' });
    s = gameReducer(s, { type: 'equipItem', itemId: 'pesapallomaila' });
    expect(s.player!.equipment.handL).toBe('pesapallomaila');
    expect(s.player!.equipment.handR).toBe('pesapallomaila');
    s = gameReducer(s, { type: 'useUp', itemId: 'pesapallomaila' });
    expect(s.player!.equipment.handL).toBeUndefined();
    expect(s.player!.equipment.handR).toBeUndefined();
  });
});

describe('rewards', () => {
  it('keep money to the cent', () => {
    let s = fresh();
    for (let i = 0; i < 3; i++) s = gameReducer(s, { type: 'grantReward', reward: { money: 0.1 } });
    expect(s.player!.money).toBe(Math.round((createPlayer('x').money + 0.3) * 100) / 100);
  });
});

describe('water', () => {
  const square = (x: number, z: number, r: number): WorldXZ[] => [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]];
  const water = new WaterIndex({
    water: [{ outline: square(0, 0, 20) }],
    roads: [
      { kind: 'river', points: [[100, -50], [100, 50]] },
      // a street bridge over the river
      { kind: 'street', points: [[80, 0], [120, 0]] },
    ],
  } as never);

  it('finds ponds and river channels', () => {
    expect(water.isWater([0, 0])).toBe(true);
    expect(water.isWater([25, 0])).toBe(false);
    expect(water.isWater([100, 30])).toBe(true);
    expect(water.isWater([110, 30])).toBe(false);
  });

  it('treats a road over the river as a bridge', () => {
    expect(water.isWater([100, 0])).toBe(false);
    expect(water.isWater([100, 3])).toBe(false);
  });

  it('blocks stepping in but never stepping out', () => {
    expect(waterBlocks(water, [0, 0], [25, 0])).toBe(true);
    expect(waterBlocks(water, [1, 0], [0, 0])).toBe(false);
    expect(waterBlocks(water, [25, 0], [0, 0])).toBe(false);
    // cars ask without a previous point: water is always blocked
    expect(waterBlocks(water, [0, 0])).toBe(true);
  });
});

describe('start position from a save', () => {
  const check = {
    blocked: (p: WorldXZ) => Math.abs(p[0]) < 5 && Math.abs(p[1]) < 5,
    inBounds: (p: WorldXZ) => Math.abs(p[0]) < 700 && Math.abs(p[1]) < 700,
    offLimits: (p: WorldXZ) => p[1] > 2000,
  };
  it('keeps a good spot', () => expect(needsRescue([50, 50], check)).toBe(false));
  it('moves a player out of a building or the water', () => expect(needsRescue([0, 0], check)).toBe(true));
  it('moves a player left in Savio or off the map', () => {
    expect(needsRescue([0, 2400], { ...check, inBounds: () => true })).toBe(true);
    expect(needsRescue([900, 0], check)).toBe(true);
    expect(needsRescue([NaN, 0], check)).toBe(true);
  });
});
