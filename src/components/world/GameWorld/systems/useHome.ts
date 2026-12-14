import { useRef, useState } from 'react';
import { itemIcon, itemName } from '../../../../data/items';
import { canAdd } from '../../../../game/store/gameReducer';
import { comfort, comfortRent, comfortRest, FURNITURE, SLOT_NAMES, type FurnitureSlot } from '../../../../game/crafting/crafting';
import { HOME_SLOTS, HOME_WORKBENCH, INTERIORS, type Rect } from '../../../../game/interiors/interiors';
import { canRest, houseDone, houseHalf, REST_GAP_MS, restEnergy, type Plot } from '../../../../game/world/plots';
import type { WorldXZ } from '../../../../game/world/projection';
import type { DialogueView } from '../../quest/DialogueBox';
import type { GameCtx, Spot } from '../gameWorld.types';
import type { WorldSetup } from '../useWorldSetup';

type Option = DialogueView['options'][number];

/** The front door of the house on a plot (street side, by the steps). */
export function houseDoor(plot: Plot): WorldXZ {
  const [, hd] = houseHalf(plot.size);
  return [plot.at[0] + plot.front[0] * (hd + 1.1), plot.at[1] + plot.front[1] * (hd + 1.1)];
}

/**
 * Inside your own house: one room per house with places for furniture you
 * make with Käsityö, a workbench and a bed to rest in. Comfort from the
 * furniture adds to resting and to the rent.
 */
export function useHome(ctx: GameCtx, w: WorldSetup, openBench: () => void) {
  const { player, dispatch, scene, say, close, setToast, teleport } = ctx;
  const [plotId, setPlotId] = useState<string | null>(null);
  const plotRef = useRef<Plot | null>(null);
  const owned = player?.plots ?? {};
  const plot = plotId ? w.plots.find((p) => p.id === plotId) ?? null : null;
  const state = plotId ? owned[plotId] : undefined;
  const furniture = state?.furniture ?? {};
  const bye: Option = { text: 'Selvä.', onPick: close };

  /** Front doors of your finished houses (in the town). */
  const doorSpots: Spot[] = scene === 'world'
    ? w.plots.filter((p) => houseDone(owned[p.id])).map((p) => ({
        at: houseDoor(p),
        label: owned[p.id]!.rentFrom != null ? '🔑 Koti (vuokralla)' : '🚪 Koti',
        info: 'Oma talosi. Sisällä työpenkki ja paikat huonekaluille.',
        use: () => enter(p),
      }))
    : [];

  const enter = (p: Plot) => {
    const s = owned[p.id];
    if (!houseDone(s)) return;
    if (s!.rentFrom != null) return setToast('🔑 Talo on vuokralla. Lopeta vuokraus kyltiltä, jos haluat takaisin sisään.');
    setPlotId(p.id);
    plotRef.current = p;
    teleport('home', INTERIORS.home.exits[0]!.spawn);
  };

  /** Where you come out: in front of the door of the house you went into. */
  const exitPoint = (): WorldXZ | null => {
    const p = plotRef.current;
    if (!p) return null;
    const d = houseDoor(p);
    return [d[0] + p.front[0] * 1.2, d[1] + p.front[1] * 1.2];
  };

  const slotMenu = (slot: FurnitureSlot) => {
    if (!plotId || !state) return;
    const cur = furniture[slot];
    const fits = (player?.inventory ?? []).filter((s) => FURNITURE[s.itemId]?.slot === slot && s.itemId !== cur);
    const opts: Option[] = fits.map((s) => ({
      text: `${itemIcon(s.itemId)} Aseta: ${itemName(s.itemId)} (mukavuus +${FURNITURE[s.itemId]!.comfort})`,
      onPick: () => {
        dispatch({ type: 'placeFurniture', plotId, slot, itemId: s.itemId });
        close();
        setToast(`${itemIcon(s.itemId)} ${itemName(s.itemId)} paikallaan.${cur ? ` ${itemName(cur)} meni reppuun.` : ''}`);
      },
    }));
    if (cur) {
      opts.push(
        player && canAdd(player, cur)
          ? { text: `📦 Ota pois: ${itemName(cur)}`, onPick: () => { dispatch({ type: 'placeFurniture', plotId, slot, itemId: null }); close(); setToast(`📦 ${itemName(cur)} reppuun.`); } }
          : { text: '🎒 Reppu on täynnä, et voi ottaa pois', onPick: close },
      );
    }
    if (slot === 'sanky' && cur) {
      const now = Date.now();
      const wait = state.restAt ? Math.ceil((REST_GAP_MS - (now - state.restAt)) / 60_000) : 0;
      opts.unshift(
        canRest(state, now)
          ? { text: `😴 Nuku (+${restEnergy(state)} ⚡)`, onPick: () => { dispatch({ type: 'setPlot', plotId, patch: { restAt: now }, energy: restEnergy(state) }); close(); setToast(`😴 Nukuit omassa sängyssä. +${restEnergy(state)} ⚡`); } }
          : { text: `😴 Nuku (vielä ${wait} min)`, onPick: close },
      );
    }
    opts.push({ text: `ℹ️ Kodin mukavuus (${comfort(furniture)})`, onPick: homeInfo });
    opts.push(bye);
    const hint = fits.length || cur ? '' : ' Tee tähän sopiva huonekalu työpenkillä (Käsityö → Kalusteet).';
    say(`🏠 ${SLOT_NAMES[slot]}`, `${cur ? `Nyt: ${itemIcon(cur)} ${itemName(cur)}.` : 'Tyhjä paikka.'}${hint}`, opts, `Kodin mukavuus ${comfort(furniture)}`);
  };

  const homeInfo = () => {
    const c = comfort(furniture);
    say('🏠 Koti', `Mukavuus ${c}: lepo antaa +${comfortRest(c)} ⚡ lisää ja vuokra nousee ${comfortRent(c)} €/h. Huonekalut kuuluvat taloon myös myydessä.`, [bye]);
  };

  /** Hotspots inside the home. */
  const roomSpots: Spot[] = scene === 'home' && plotId
    ? [
        { at: HOME_WORKBENCH, label: '🛠️ Työpenkki', info: 'Käsityö: lankut, laatat, harkot, työkalut, korut ja huonekalut.', use: openBench },
        ...(Object.keys(HOME_SLOTS) as FurnitureSlot[]).map((slot): Spot => {
          const cur = furniture[slot];
          return { at: HOME_SLOTS[slot].use, label: cur ? `${itemIcon(cur)} ${itemName(cur)}` : `➕ ${SLOT_NAMES[slot]}`, info: cur ? `${itemName(cur)} (mukavuus +${FURNITURE[cur]?.comfort ?? 0}).` : `${SLOT_NAMES[slot]}: tyhjä.`, use: () => slotMenu(slot) };
        }),
      ]
    : [];

  /** Placed furniture you can't walk through (the lamp hangs from the ceiling). */
  const solids: Rect[] = (Object.keys(HOME_SLOTS) as FurnitureSlot[]).filter((s) => furniture[s] && s !== 'valo').map((s) => HOME_SLOTS[s].rect);

  return { plotId, plot, state, furniture, doorSpots, roomSpots, solids, exitPoint, enter, homeInfo };
}
