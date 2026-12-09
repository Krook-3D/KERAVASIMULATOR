import type { FishingSession } from '../systems/useFishing';
import { FISH_BY_ID } from '../../../../game/fishing/fish';

const TEXT: Record<FishingSession['phase'], string> = {
  wait: 'Koho kelluu… odota',
  bite: 'NYKII! Paina Space!',
  landed: '',
  lost: 'Myöhästyit, kala vei syötin.',
  early: 'Liian aikaisin, kala säikähti.',
};

/** The fishing panel: what the float is doing, what you caught, and how to stop. */
export function FishingHud({ session, level, onStop, onStrike }: { session: FishingSession; level: number; onStop: () => void; onStrike: () => void }) {
  const f = session.last ? FISH_BY_ID[session.last] : undefined;
  const state = session.phase === 'landed' && f ? `${f.icon} ${f.name}!` : session.phase === 'lost' && session.last ? `${session.last} pääsi irti!` : TEXT[session.phase];
  return (
    <div className="fishing" role="status">
      <div className="fishing__title">{session.spot.toxic ? '☢️' : '🎣'} {session.spot.name} · Kalastus {level}</div>
      <div className={`fishing__state${session.phase === 'bite' ? ' is-bite' : ''}`}>{state}</div>
      <div className="fishing__hint">Space iskee · E tai Esc lopettaa · {session.rod === 'heittovapa' ? 'Heittovapa' : 'Onkivapa'}</div>
      <button type="button" className="btn btn--small" onClick={onStrike}>Iske</button>{' '}
      <button type="button" className="btn btn--small" onClick={onStop}>Lopeta</button>
    </div>
  );
}
