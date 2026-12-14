import { useEffect, useRef, useState } from 'react';
import { levelFromXp } from '../../../../game/xp/xp';
import { itemIcon, itemName } from '../../../../data/items';
import { canAdd } from '../../../../game/store/gameReducer';
import { craftableTimes, craftProblem, GROUP_NAMES, RECIPES, type Recipe, type RecipeGroup } from '../../../../game/crafting/crafting';
import { sfx } from '../../../../audio';
import type { DialogueView } from '../../quest/DialogueBox';
import type { GameCtx } from '../gameWorld.types';

type Option = DialogueView['options'][number];

/** A timed job at the workbench: `left` more after the one in progress. */
export interface CraftJob {
  recipe: Recipe;
  t0: number;
  left: number;
  made: number;
}

const list = (needs: Record<string, number>) => Object.entries(needs).map(([id, n]) => `${itemIcon(id)} ${itemName(id)} ×${n}`).join(', ');

/**
 * Käsityö at the workbench (on your own plot and in your home): pick a
 * group, then a recipe; it takes a few seconds per piece and can repeat
 * while you have the materials.
 */
export function useCrafting(ctx: GameCtx) {
  const { player, dispatch, clockRef, say, close, setToast } = ctx;
  const [job, setJob] = useState<CraftJob | null>(null);
  const [progress, setProgress] = useState(0);
  const playerRef = useRef(player);
  playerRef.current = player;
  const level = levelFromXp(player?.skills.crafting?.xp ?? 0);
  const count = (id: string) => player?.inventory.reduce((a, s) => a + (s.itemId === id ? s.quantity : 0), 0) ?? 0;

  const openBench = () => {
    const opts: Option[] = (Object.keys(GROUP_NAMES) as RecipeGroup[]).map((g) => {
      const recs = RECIPES.filter((r) => r.group === g);
      const ready = recs.filter((r) => !craftProblem(r, level, count)).length;
      return { text: `${GROUP_NAMES[g]}${ready ? ` (${ready} valmiina tehtäväksi)` : ''}`, onPick: () => groupMenu(g) };
    });
    opts.push({ text: 'Valmis.', onPick: close });
    say('🛠️ Työpenkki', 'Tukit lankuiksi, kivet laatoiksi, malmi harkoiksi ja niistä työkaluja, koruja ja huonekaluja kotiin. Sulatus vie polttopuuksi yhden tukin.', opts, `Käsityö ${level}`);
  };

  const groupMenu = (g: RecipeGroup) => {
    const recs = RECIPES.filter((r) => r.group === g);
    const opts: Option[] = [];
    let lockedShown = 0;
    for (const r of recs) {
      const problem = craftProblem(r, level, count);
      const name = `${itemIcon(r.out)} ${itemName(r.out)}${r.count > 1 ? ` ×${r.count}` : ''}`;
      if (problem === 'level') {
        // only the next couple of locked ones, so the list stays short
        if (lockedShown++ < 2) opts.push({ text: `🔒 ${name}: Käsityö ${r.level}`, onPick: () => recipeInfo(r) });
      } else if (problem === 'materials') opts.push({ text: `🧱 ${name}: ${list(r.needs)}`, onPick: () => recipeInfo(r) });
      else opts.push({ text: `🔨 ${name} (${list(r.needs)})`, onPick: () => howMany(r) });
    }
    opts.push({ text: '⬅️ Takaisin', onPick: openBench });
    say(GROUP_NAMES[g], `Käsityö ${level}. Valitse mitä teet.`, opts);
  };

  const recipeInfo = (r: Recipe) => {
    const missing = Object.entries(r.needs).filter(([id, n]) => count(id) < n).map(([id, n]) => `${itemName(id)} ${count(id)}/${n}`);
    say(`${itemIcon(r.out)} ${itemName(r.out)}`, `Vaatii Käsityö ${r.level} ja ${list(r.needs)}. Antaa ${r.xp} XP.${missing.length ? ` Puuttuu: ${missing.join(', ')}.` : ''}`, [{ text: '⬅️ Takaisin', onPick: () => groupMenu(r.group) }]);
  };

  const howMany = (r: Recipe) => {
    const n = craftableTimes(r, count);
    if (n <= 1) return start(r, 1);
    say(`${itemIcon(r.out)} ${itemName(r.out)}`, `Tarvikkeet riittävät ${n} kertaan. ${r.time} s / kpl, ${r.xp} XP / kpl.`, [
      { text: 'Tee yksi', onPick: () => start(r, 1) },
      ...(n > 5 ? [{ text: 'Tee 5', onPick: () => start(r, 5) }] : []),
      { text: `Tee kaikki (${n})`, onPick: () => start(r, n) },
      { text: '⬅️ Takaisin', onPick: () => groupMenu(r.group) },
    ]);
  };

  const start = (r: Recipe, times: number) => {
    close();
    setJob({ recipe: r, t0: clockRef.current, left: times - 1, made: 0 });
    setProgress(0);
    sfx(r.group === 'metalli' ? 'clank' : r.group === 'kivi' ? 'hammer' : 'saw', { gain: 0.5 });
  };
  const stop = () => setJob(null);

  useEffect(() => {
    if (!job) return;
    const id = window.setInterval(() => {
      const k = (clockRef.current - job.t0) / job.recipe.time;
      setProgress(Math.min(1, k));
      if (k < 1) return;
      window.clearInterval(id);
      const p = playerRef.current;
      const r = job.recipe;
      const have = (iid: string) => p?.inventory.reduce((a, s) => a + (s.itemId === iid ? s.quantity : 0), 0) ?? 0;
      if (!p || craftProblem(r, levelFromXp(p.skills.crafting?.xp ?? 0), have)) {
        setJob(null);
        return setToast(job.made ? `🛠️ Tarvikkeet loppuivat. Teit ${job.made} × ${itemName(r.out).toLowerCase()}.` : '🛠️ Tarvikkeet eivät riitä.');
      }
      // the materials leave the pack, so the product fits unless it's a new stack in a full pack
      const after = { ...p, inventory: p.inventory.filter((s) => !(s.itemId in r.needs) || s.quantity > r.needs[s.itemId]!) };
      if (!canAdd(after, r.out)) {
        setJob(null);
        return setToast('🎒 Reppu on täynnä.');
      }
      dispatch({ type: 'craft', recipeId: r.id });
      sfx('build', { gain: 0.5 });
      const made = job.made + 1;
      if (job.left > 0) {
        setJob({ ...job, t0: clockRef.current, left: job.left - 1, made });
        setProgress(0);
      } else {
        setJob(null);
        setToast(`🛠️ ${made > 1 ? `${made} × ` : ''}${itemName(r.out)} valmis! +${r.xp * made} Käsityö XP`);
      }
    }, 150);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job]);

  // Esc stops a long batch
  useEffect(() => {
    if (!job) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setJob(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [!!job]);

  return { job, progress, openBench, stop, level };
}
