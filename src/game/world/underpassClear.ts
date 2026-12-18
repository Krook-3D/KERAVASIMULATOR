import { crossingLocal, wallOffset, type Crossing } from './crossings';
import type { WorldXZ } from './projection';
import type { Building } from './worldData';

/**
 * Underpass cuts and the buildings next to the railway.
 *
 * An underpass road is dug into the ground between two retaining walls. OSM
 * footprints beside the tracks (platform roofs, sheds, long blocks) often
 * reach over that corridor, and a building standing in the cut fills it from
 * the cut floor up: the path is walled off, and the building's floor level
 * (its lowest ground point) drops into the cut. The cut wins: every footprint
 * loses the part inside the corridor, keeping what lies to either side.
 */

/** Extra clearance past the retaining walls (m). */
const MARGIN = 0.5;
/** Pieces smaller than this (m²) are dropped. */
const MIN_AREA = 4;

/** The corridor of an underpass in its own frame: along-road range and half width. */
function corridor(c: Crossing): { s0: number; s1: number; w: number } {
  const s1 = c.span + c.ramp;
  return { s0: c.back !== undefined ? -c.back : -s1, s1, w: wallOffset(c) + MARGIN };
}

const underpasses = (crossings: readonly Crossing[]) => crossings.filter((c) => c.kind === 'under');

/** Is p on an underpass road, between its walls (the cut floor and ramps)? */
export function inUnderpass(crossings: readonly Crossing[], p: WorldXZ): boolean {
  for (const c of underpasses(crossings)) {
    const [s, d] = crossingLocal(c, p);
    const k = corridor(c);
    if (s >= k.s0 && s <= k.s1 && Math.abs(d) <= k.w - MARGIN) return true;
  }
  return false;
}

/** Sutherland–Hodgman: the part of poly where f(p) <= 0 (f linear). */
function clipHalf(poly: WorldXZ[], f: (p: WorldXZ) => number): WorldXZ[] {
  const out: WorldXZ[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    const fa = f(a), fb = f(b);
    if (fa <= 0) out.push(a);
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) {
      const t = fa / (fa - fb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

export function polyArea(poly: readonly WorldXZ[]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j]![0] * poly[i]![1] - poly[i]![0] * poly[j]![1];
  return Math.abs(a) / 2;
}

/** The footprint minus one underpass corridor, as up to four pieces (or the footprint itself if it misses). */
function subtract(poly: WorldXZ[], c: Crossing): WorldXZ[][] {
  const k = corridor(c);
  const S = (p: WorldXZ) => crossingLocal(c, p)[0], D = (p: WorldXZ) => crossingLocal(c, p)[1];
  // quick reject: does the footprint reach into the corridor rectangle at all?
  let inside = clipHalf(poly, (p) => D(p) - k.w);
  inside = clipHalf(inside, (p) => -k.w - D(p));
  inside = clipHalf(inside, (p) => S(p) - k.s1);
  inside = clipHalf(inside, (p) => k.s0 - S(p));
  if (inside.length < 3 || polyArea(inside) < 0.05) return [poly];
  // the rest: both sides of the road, then the ends of the strip beyond the corridor
  const left = clipHalf(poly, (p) => D(p) + k.w);
  const right = clipHalf(poly, (p) => k.w - D(p));
  const mid = clipHalf(clipHalf(poly, (p) => D(p) - k.w), (p) => -k.w - D(p));
  const before = clipHalf(mid, (p) => S(p) - k.s0);
  const after = clipHalf(mid, (p) => k.s1 - S(p));
  return [left, right, before, after].filter((q) => q.length >= 3 && polyArea(q) >= MIN_AREA);
}

/** The buildings with every underpass corridor cut out of their footprints. */
export function clearUnderpasses(buildings: readonly Building[], crossings: readonly Crossing[]): { buildings: Building[]; cut: number } {
  const unders = underpasses(crossings);
  let cut = 0;
  const out: Building[] = [];
  for (const b of buildings) {
    let pieces: WorldXZ[][] = [b.footprint];
    for (const c of unders) {
      const next: WorldXZ[][] = [];
      for (const p of pieces) {
        const r = subtract(p, c);
        if (r.length !== 1 || r[0] !== p) cut++;
        next.push(...r);
      }
      pieces = next;
    }
    if (pieces.length === 1 && pieces[0] === b.footprint) out.push(b);
    else for (const p of pieces) out.push({ ...b, footprint: p });
  }
  return { buildings: out, cut };
}
