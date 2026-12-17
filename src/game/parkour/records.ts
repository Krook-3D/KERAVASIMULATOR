import type { Medal } from './challenges';

/**
 * Best times and style scores per course, kept in their own localStorage
 * key next to the game save (which they don't touch, so the save format and
 * its version stay as they are). Versioned, and anything unreadable is
 * treated as no records.
 */
export const RECORDS_KEY = 'kerava-parkour:records';

export interface CourseRecord {
  time: number;
  style: number;
  medal: Medal | null;
}
export interface Records {
  version: 1;
  courses: Record<string, CourseRecord>;
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

export function loadRecords(storage: Storage | null): Records {
  try {
    const raw = storage?.getItem(RECORDS_KEY);
    const r = raw ? (JSON.parse(raw) as Partial<Records>) : null;
    if (r && r.version === 1 && r.courses && typeof r.courses === 'object') return { version: 1, courses: r.courses };
  } catch {
    // unreadable: start over
  }
  return { version: 1, courses: {} };
}

const MEDAL_RANK: Record<Medal, number> = { kulta: 3, hopea: 2, pronssi: 1 };
const rank = (m: Medal | null) => (m ? MEDAL_RANK[m] : 0);

/** Records a finished run. Returns what it beat (time and/or style) and the updated records. */
export function recordRun(storage: Storage | null, id: string, time: number, style: number, medal: Medal | null) {
  const recs = loadRecords(storage);
  const old = recs.courses[id];
  const bestTime = !old || time < old.time;
  const bestStyle = !old || style > old.style;
  recs.courses[id] = {
    time: old ? Math.min(old.time, time) : time,
    style: old ? Math.max(old.style, style) : style,
    medal: rank(medal) >= rank(old?.medal ?? null) ? medal : old!.medal,
  };
  try {
    storage?.setItem(RECORDS_KEY, JSON.stringify(recs));
  } catch {
    // full or blocked storage: the run still counts for this session
  }
  return { bestTime, bestStyle, first: !old, records: recs };
}
