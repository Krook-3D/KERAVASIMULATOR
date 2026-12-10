import { describe, expect, it } from 'vitest';
import { bestTool, Depletion, GEMS, pickAncientPines, placeQuarries, ROCKS, rollGem, swing, swingChance, TOOLS, TREES, treeSource } from './gathering';
import { comfort, craftableTimes, craftProblem, FURNITURE, RECIPES, recipeById } from '../crafting/crafting';
import { gameReducer, type GameState } from '../store/gameReducer';
import { createPlayer } from '../player/createPlayer';
import { xpForLevel } from '../xp/xp';
import { ITEMS } from '../../data/items';
import { plotResale, rentPerHour, restEnergy, type Plot } from '../world/plots';
import type { Tree } from '../world/vegetation';

const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]!; };

describe('gathering (Puunhakkuu and Louhinta)', () => {
  it('every tree, rock, gem, tool, recipe and piece of furniture is a real item', () => {
    for (const s of [...Object.values(TREES), ...Object.values(ROCKS)]) expect(ITEMS[s.item], s.item).toBeDefined();
    for (const g of GEMS) expect(ITEMS[g.item]).toBeDefined();
    for (const t of TOOLS) expect(ITEMS[t.item]?.price, t.item).toBeGreaterThan(0);
    for (const r of RECIPES) {
      expect(ITEMS[r.out], r.out).toBeDefined();
      for (const id of Object.keys(r.needs)) expect(ITEMS[id], `${r.id} needs ${id}`).toBeDefined();
    }
    for (const f of Object.values(FURNITURE)) {
      expect(ITEMS[f.item]?.category).toBe('furniture');
      expect(RECIPES.some((r) => r.out === f.item), `${f.item} has a recipe`).toBe(true);
    }
  });

  it('trees by kind, the biggest pines are ikihongat', () => {
    expect(treeSource('spruce', false)).toBe('kuusi');
    expect(treeSource('birch', false)).toBe('koivu');
    expect(treeSource('pine', false)).toBe('manty');
    expect(treeSource('pine', true)).toBe('ikihonka');
    const trees: Tree[] = [0.8, 1.6, 1.2, 2.0].map((scale, i) => ({ x: i, z: 0, kind: i === 3 ? 'spruce' : 'pine', scale, rotation: 0, tint: 0 }));
    expect([...pickAncientPines(trees, 1)]).toEqual([1]); // biggest pine, not the bigger spruce
  });

  it('the best usable tool wins; levels and better tools raise the hit chance', () => {
    const has = (id: string) => ['kirves', 'metsurinkirves', 'hakku'].includes(id);
    expect(bestTool('woodcutting', 1, has)?.item).toBe('kirves');
    expect(bestTool('woodcutting', 25, has)?.item).toBe('metsurinkirves');
    expect(bestTool('mining', 50, has)?.item).toBe('hakku');
    expect(bestTool('mining', 50, () => false)).toBeNull();
    const axe = TOOLS[0]!, saw = TOOLS[2]!;
    expect(swingChance(TREES.kuusi, 30, axe)).toBeGreaterThan(swingChance(TREES.kuusi, 1, axe));
    expect(swingChance(TREES.manty, 45, saw)).toBeGreaterThan(swingChance(TREES.manty, 45, axe));
    expect(swingChance(TREES.ikihonka, 99, saw)).toBeLessThanOrEqual(0.92);
  });

  it('a miss never uses the source up; metal ore runs dry on every hit', () => {
    const axe = TOOLS[0]!;
    expect(swing(TREES.kuusi, 1, axe, seq(0.99, 0))).toEqual({ got: false, depleted: false });
    expect(swing(TREES.kuusi, 1, axe, seq(0.01, 0.99))).toEqual({ got: true, depleted: false });
    expect(swing(ROCKS.rauta, 30, TOOLS[3]!, seq(0.01, 0.99))).toEqual({ got: true, depleted: true });
  });

  it('gems only from their level', () => {
    expect(rollGem(1, () => 0)).toBe('ametisti');
    expect(rollGem(1, seq(0.5, 0))).toBeNull(); // amethyst missed, sapphire needs 20
    expect(rollGem(25, seq(0.5, 0))).toBe('safiiri');
    expect(rollGem(99, () => 0.9)).toBeNull();
  });

  it('used-up trees and rocks come back on time', () => {
    const d = new Depletion();
    d.deplete('t5', 100, 30);
    expect(d.isDown('t5', 120)).toBe(true);
    expect(d.tick(120)).toBe(false);
    expect(d.tick(131)).toBe(true);
    expect(d.isDown('t5', 131)).toBe(false);
    expect(d.ids()).toEqual([]);
  });

  it('rock fields: easy ones near town, gold far out, all on free land', () => {
    const qs = placeQuarries({ free: ([x]) => x > -5000, road: () => false, bounds: { minX: -1800, maxX: 1800, minZ: -1800, maxZ: 1800 } });
    expect(qs.length).toBe(8);
    const d = (i: number) => Math.hypot(qs[i]!.at[0], qs[i]!.at[1]);
    expect(d(0)).toBeLessThan(d(7));
    expect(qs[0]!.rocks.every((r) => ROCKS[r.type].level <= 10)).toBe(true);
    expect(qs[7]!.rocks.some((r) => r.type === 'kulta')).toBe(true);
    expect(placeQuarries({ free: () => false, road: () => false, bounds: { minX: -1800, maxX: 1800, minZ: -1800, maxZ: 1800 } })).toEqual([]);
  });
});

describe('crafting (Käsityö) and furniture', () => {
  const withItems = (items: Record<string, number>, craftingLv = 1): GameState => {
    const p = createPlayer('Testi');
    p.inventory = Object.entries(items).map(([itemId, quantity]) => ({ itemId, quantity }));
    p.skills.crafting = { xp: xpForLevel(craftingLv) };
    return { player: p };
  };
  const count = (s: GameState, id: string) => s.player!.inventory.find((x) => x.itemId === id)?.quantity ?? 0;

  it('a spruce log makes three boards the house can use', () => {
    const s = gameReducer(withItems({ kuusitukki: 2 }), { type: 'craft', recipeId: 'lauta' });
    expect(count(s, 'kuusitukki')).toBe(1);
    expect(count(s, 'lauta')).toBe(3);
    expect(s.player!.skills.crafting.xp).toBe(recipeById('lauta')!.xp);
  });

  it('no level, no materials, no craft', () => {
    const low = withItems({ ikihonkatukki: 5 });
    expect(gameReducer(low, { type: 'craft', recipeId: 'ikihonkalankku' })).toBe(low);
    const empty = withItems({}, 99);
    expect(gameReducer(empty, { type: 'craft', recipeId: 'lauta' })).toBe(empty);
    const r = recipeById('rautaharkko')!;
    expect(craftProblem(r, 10, () => 99)).toBe('level');
    expect(craftProblem(r, 30, () => 0)).toBe('materials');
    expect(craftableTimes(r, (id) => (id === 'rautamalmi' ? 7 : 2))).toBe(2);
  });

  it('furniture goes in its own slot, swaps send the old piece back, and comfort counts', () => {
    let s = withItems({ puusanky: 1, mantysanky: 1, jakkara: 1 });
    s = { player: { ...s.player!, plots: { p1: { stage: 4 } } } };
    // wrong slot: nothing happens
    expect(gameReducer(s, { type: 'placeFurniture', plotId: 'p1', slot: 'takka', itemId: 'puusanky' })).toBe(s);
    s = gameReducer(s, { type: 'placeFurniture', plotId: 'p1', slot: 'sanky', itemId: 'puusanky' });
    expect(s.player!.plots!.p1!.furniture).toEqual({ sanky: 'puusanky' });
    expect(count(s, 'puusanky')).toBe(0);
    s = gameReducer(s, { type: 'placeFurniture', plotId: 'p1', slot: 'sanky', itemId: 'mantysanky' });
    expect(s.player!.plots!.p1!.furniture?.sanky).toBe('mantysanky');
    expect(count(s, 'puusanky')).toBe(1);
    s = gameReducer(s, { type: 'placeFurniture', plotId: 'p1', slot: 'istuin', itemId: 'jakkara' });
    expect(comfort(s.player!.plots!.p1!.furniture)).toBe(FURNITURE.mantysanky!.comfort + FURNITURE.jakkara!.comfort);
    s = gameReducer(s, { type: 'placeFurniture', plotId: 'p1', slot: 'istuin', itemId: null });
    expect(count(s, 'jakkara')).toBe(1);
  });

  it('a furnished home rests better, rents for more and sells for more', () => {
    const plot = { id: 'p', at: [0, 0], size: 20, front: [0, 1], sign: [0, 9], price: 1000, zone: 'Kantakaupunki' } as Plot;
    const bare = { stage: 4 };
    const furnished = { stage: 4, furniture: { sanky: 'ikihonkasanky', takka: 'graniittitakka', valo: 'kristallikruunu' } };
    expect(restEnergy(furnished)).toBeGreaterThan(restEnergy(bare));
    expect(restEnergy({ ...furnished, upgrades: ['sauna'] })).toBe(100);
    expect(rentPerHour(plot, furnished)).toBeGreaterThan(rentPerHour(plot, bare));
    expect(plotResale(plot, furnished, () => 10)).toBeGreaterThan(plotResale(plot, bare, () => 10));
  });
});
