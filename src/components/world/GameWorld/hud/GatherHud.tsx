import type { GatherSession } from '../systems/useGathering';
import { itemIcon, itemName } from '../../../../data/items';

/** The chopping / mining panel: what you are working, the haul so far and how to stop. */
export function GatherHud({ session, level, onStop }: { session: GatherSession; level: number; onStop: () => void }) {
  const mining = session.src.skill === 'mining';
  const state = session.last === 'hit' ? `${itemIcon(session.src.item)} +1 ${itemName(session.src.item).toLowerCase()}` : session.last === 'miss' ? (mining ? 'Kipinät lentää…' : 'Lastuja lentää…') : mining ? 'Isket hakulla…' : 'Isket kirveellä…';
  return (
    <div className="fishing gather" role="status">
      <div className="fishing__title">{mining ? '⛏️' : '🪓'} {session.src.name} · {mining ? 'Louhinta' : 'Puunhakkuu'} {level}</div>
      <div key={session.n} className={`fishing__state gather__state${session.last === 'hit' ? ' is-hit' : ''}`}>{state}</div>
      <div className="fishing__hint">Saalis: {session.got} · {itemName(session.tool.item)} · E tai Esc lopettaa</div>
      <button type="button" className="btn btn--small" onClick={onStop}>Lopeta</button>
    </div>
  );
}
