import { MEDAL_NAMES, type Medal } from '../../../../game/parkour/challenges';
import type { ChallengeHudState } from '../systems/useParkourChallenges';

const MEDAL_ICON: Record<Medal, string> = { kulta: '🥇', hopea: '🥈', pronssi: '🥉' };

/** Seconds as 0:00.0. */
export const clockText = (s: number) => {
  const t = Math.max(0, s);
  const m = Math.floor(t / 60);
  const r = t - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
};

/** Course offer at a start, the run's clock and gates, the result card, and the style chain. */
export function ChallengeHud({ s }: { s: ChallengeHudState }) {
  const { offer, run, result, chain, lastChain } = s;
  return (
    <>
      {offer && (
        <div className="pk-card pk-offer">
          <div className="pk-card__title">{offer.course.name}</div>
          <div className="pk-card__desc">{offer.course.desc}</div>
          <div className="pk-medals">
            {(['kulta', 'hopea', 'pronssi'] as const).map((m, i) => (
              <span key={m}>{MEDAL_ICON[m]} {clockText(offer.course.medals[i]!)}</span>
            ))}
          </div>
          {offer.record && (
            <div className="pk-card__rec">
              Ennätys {clockText(offer.record.time)}{offer.record.medal ? ` ${MEDAL_ICON[offer.record.medal]}` : ''} · tyyli {offer.record.style}
            </div>
          )}
          <div className="pk-card__keys"><kbd>E</kbd> aloita · R palaa portille · Askelpalautin keskeyttää</div>
        </div>
      )}
      {run && run.state === 'countdown' && <div className="pk-count">{Math.max(1, Math.ceil(run.countdown))}</div>}
      {run && run.state === 'running' && (
        <div className="pk-run">
          <div className="pk-run__name">{run.name}</div>
          <div className="pk-run__time">{clockText(run.time)}</div>
          <div className="pk-run__gate">
            Portti {Math.min(run.gate + 1, run.gates)}/{run.gates} · {Math.round(run.dist)} m{run.hint ? ` · ${run.hint}` : ''}
          </div>
          <div className="pk-run__sub">Tyyli {run.style}{run.falls ? ` · kaatumisia ${run.falls}` : ''}</div>
        </div>
      )}
      {result && (
        <div className="pk-card pk-result">
          <div className="pk-card__title">{result.name}: maali!</div>
          <div className="pk-result__time">{clockText(result.time)}</div>
          <div className="pk-result__medal">{result.medal ? `${MEDAL_ICON[result.medal]} ${MEDAL_NAMES[result.medal]}` : `Ei mitalia (pronssi ${clockText(result.medals[2])})`}</div>
          <div className="pk-card__desc">Tyylipisteet {result.style}</div>
          <div className="pk-card__rec">
            {result.first ? 'Ensimmäinen suoritus!' : result.bestTime ? 'Uusi aikaennätys!' : `Ennätys ${clockText(result.record.time)}`}
            {!result.first && result.bestStyle ? ' · uusi tyyliennätys!' : ''}
          </div>
        </div>
      )}
      {chain && (
        <div className="pk-chain">
          <span className="pk-chain__moves">{chain.moves.join(' → ')}</span>
          <b>{chain.points}</b>
          {chain.mult > 1 && <span className="pk-chain__mult">×{chain.mult.toFixed(2).replace(/\.?0+$/, '')}</span>}
        </div>
      )}
      {!chain && lastChain && (
        <div className={`pk-chain pk-chain--end${lastChain.lost ? ' is-lost' : ''}`}>{lastChain.lost ? `Sarja katkesi (−${lastChain.points})` : `+${lastChain.points} tyylipistettä`}</div>
      )}
    </>
  );
}
