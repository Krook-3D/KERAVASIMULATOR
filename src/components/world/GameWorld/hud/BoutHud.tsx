import { ARROW_GLYPH, DRILLS } from '../../../../game/gym/drills';
import type { FightActive } from '../../interiors/FightGymInterior';

/** Timed wrestling / sparring round: the arrow to press, a shrinking ring for the time left, and the score. */
export function BoutHud({ f }: { f: FightActive }) {
  const d = DRILLS[f.drill];
  const p = f.prompt;
  const last = f.last;
  return (
    <div className="bout" role="status">
      <div className="bout__title">{d.name} · {f.done ?? 0}/{f.total ?? 0} · voitot {f.hits ?? 0}</div>
      {p ? (
        <div className="bout__prompt" key={p.start}>
          <span className="bout__ring" style={{ animationDuration: `${p.window}s` }} />
          <span className="bout__arrow">{ARROW_GLYPH[p.arrow]}</span>
        </div>
      ) : (
        <div className={`bout__result${last ? (last.ok ? ' is-ok' : ' is-bad') : ''}`}>
          {!last ? 'Valmiina…' : last.ok ? (f.drill === 'wrestle' ? 'Kaato!' : 'Osuma!') : f.drill === 'wrestle' ? 'Valmentaja kaatoi sinut!' : 'Sait osuman!'}
        </div>
      )}
      <div className="bout__hint">Paina oikeaa nuolinäppäintä ennen kuin rengas sulkeutuu</div>
    </div>
  );
}
