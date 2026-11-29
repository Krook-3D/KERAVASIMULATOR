import { describe, expect, it } from 'vitest';
import { biteWindow, escapeChance, FISH, FISH_BY_ID, placeFishingSpots, radiationTick, rollCatch, RAD_SICK } from './fish';
import { gameReducer, type GameState } from '../store/gameReducer';
import { createPlayer } from '../player/createPlayer';
import { ITEMS } from '../../data/items';

const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]!; };

describe('fishing', () => {
  it('every catch is an item; fish feed you, mutants hurt and add radiation', () => {
    for (const f of FISH) expect(ITEMS[f.id]).toBeDefined();
    expect(ITEMS.sarki!.effects!.energy).toBeGreaterThan(0);
    const m = ITEMS.kolmisilma!.effects!;
    expect(m.health).toBeLessThan(0);
    expect(m.radiation).toBeGreaterThan(0);
    expect(ITEMS.kumisaapas!.effects).toBeUndefined();
  });

  it('a beginner only catches the small stuff; the factory pipe is full of mutants', () => {
    for (let i = 0; i < 200; i++) {
      const f = rollCatch(1, false, 'onkivapa', Math.random);
      expect(f.level).toBe(1);
    }
    const r = (toxic: boolean) => Array.from({ length: 2000 }, () => rollCatch(30, toxic, 'onkivapa', Math.random)).filter((f) => f.kind === 'mutant').length;
    expect(r(true)).toBeGreaterThan(r(false) * 3);
    // the first roll picks the kind: below the junk share is junk, then mutants, then fish
    expect(rollCatch(10, false, 'onkivapa', seq(0.01, 0.5)).kind).toBe('junk');
    expect(rollCatch(10, false, 'onkivapa', seq(0.1, 0.5)).kind).toBe('mutant');
    expect(rollCatch(10, false, 'onkivapa', seq(0.9, 0.5)).kind).toBe('fish');
  });

  it('skill and a better rod help', () => {
    const hauki = FISH_BY_ID.hauki!;
    expect(escapeChance(hauki, 60, 'onkivapa')).toBeLessThan(escapeChance(hauki, 40, 'onkivapa'));
    expect(escapeChance(hauki, 40, 'heittovapa')).toBeLessThan(escapeChance(hauki, 40, 'onkivapa'));
    expect(biteWindow(90)).toBeGreaterThan(biteWindow(1));
    expect(Array.from({ length: 500 }, () => rollCatch(70, false, 'heittovapa', Math.random)).some((f) => f.id === 'taimen')).toBe(true);
  });

  it('eating a mutant: −HP, +radiation, which fades and makes you ill above 50', () => {
    let st: GameState = { player: { ...createPlayer('T', '#fff'), inventory: [{ itemId: 'ismo', quantity: 2 }] } };
    st = gameReducer(st, { type: 'eatItem', itemId: 'ismo' });
    expect(st.player!.health).toBe(75);
    expect(st.player!.radiation).toBe(40);
    st = gameReducer(st, { type: 'eatItem', itemId: 'ismo' });
    expect(st.player!.radiation).toBe(80);
    expect(radiationTick(80)).toEqual({ radiation: 79, health: -1, energy: -1 });
    expect(radiationTick(RAD_SICK - 1)).toEqual({ radiation: RAD_SICK - 2, health: 0, energy: 0 });
    expect(radiationTick(0).radiation).toBe(0);
    st = gameReducer(st, { type: 'adjustStats', radiation: -500 });
    expect(st.player!.radiation).toBe(0);
  });

  it('spots sit on the bank along the river, one of them the toxic pipe', () => {
    const river: [number, number][] = [[0, 0], [0, 1000]];
    const spots = placeFishingSpots(river, 12, (p) => p[0] > 0);
    expect(spots.length).toBe(6);
    for (const s of spots) {
      expect(s.at[0]).toBeCloseTo(14);
      expect(s.water[0]).toBeGreaterThan(0);
      expect(s.water[0]).toBeLessThan(12);
    }
    expect(spots.filter((s) => s.toxic)).toHaveLength(1);
  });
});
