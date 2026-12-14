import type { WorldXZ } from './projection';

/**
 * Light-weight walking navigation for NPCs: A* on a small grid laid over
 * just the area between two points, then string-pulled into a few straight
 * legs. No navmesh to build or keep in sync: the world's own "can I stand
 * here / step there" test is the only input, so new obstacles (buildings,
 * walls, water, rails) are respected automatically.
 */

/** Can a walker step from `from` to `to`? (`from` lets walls and climbs count.) */
export type Passable = (to: WorldXZ, from?: WorldXZ) => boolean;

export interface PathOptions {
  /** Grid cell size (m). */
  cell?: number;
  /** Extra room around the start–goal box the search may use (m). */
  margin?: number;
  /** Give up after expanding this many cells. */
  maxNodes?: number;
}

const SQRT2 = Math.SQRT2;
const NEIGHBOURS: [number, number, number][] = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, SQRT2], [1, -1, SQRT2], [-1, 1, SQRT2], [-1, -1, SQRT2],
];

/** Is the straight line a→b walkable, tested every `step` metres? */
export function lineClear(a: WorldXZ, b: WorldXZ, passable: Passable, step = 0.5): boolean {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(l / step));
  let prev = a;
  for (let i = 1; i <= n; i++) {
    const p: WorldXZ = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
    if (!passable(p, prev)) return false;
    prev = p;
  }
  return true;
}

/**
 * A walkable path from `from` to `to` (both included), or null when there is
 * none inside the search box. A start or goal that is itself blocked is
 * moved to the nearest free cell.
 */
export function findPath(from: WorldXZ, to: WorldXZ, passable: Passable, opts: PathOptions = {}): WorldXZ[] | null {
  if (lineClear(from, to, passable)) return [from, to];
  const cell = opts.cell ?? 1.5;
  const margin = opts.margin ?? 30;
  const maxNodes = opts.maxNodes ?? 8000;
  const minX = Math.min(from[0], to[0]) - margin, minZ = Math.min(from[1], to[1]) - margin;
  const cols = Math.ceil((Math.max(from[0], to[0]) + margin - minX) / cell) + 1;
  const rows = Math.ceil((Math.max(from[1], to[1]) + margin - minZ) / cell) + 1;
  const at = (c: number, r: number): WorldXZ => [minX + c * cell, minZ + r * cell];
  const idx = (c: number, r: number) => r * cols + c;

  // cell walkability, worked out lazily: 0 unknown, 1 free, 2 blocked
  const state = new Uint8Array(cols * rows);
  const free = (c: number, r: number) => {
    const k = idx(c, r);
    if (!state[k]) state[k] = passable(at(c, r)) ? 1 : 2;
    return state[k] === 1;
  };
  const nearestFree = (p: WorldXZ): number | null => {
    const c0 = Math.round((p[0] - minX) / cell), r0 = Math.round((p[1] - minZ) / cell);
    for (let rad = 0; rad <= 4; rad++)
      for (let dc = -rad; dc <= rad; dc++)
        for (let dr = -rad; dr <= rad; dr++) {
          if (Math.max(Math.abs(dc), Math.abs(dr)) !== rad) continue;
          const c = c0 + dc, r = r0 + dr;
          if (c >= 0 && r >= 0 && c < cols && r < rows && free(c, r)) return idx(c, r);
        }
    return null;
  };
  const start = nearestFree(from), goal = nearestFree(to);
  if (start === null || goal === null) return null;
  const gc = goal % cols, gr = Math.floor(goal / cols);
  const h = (k: number) => {
    const dc = Math.abs((k % cols) - gc), dr = Math.abs(Math.floor(k / cols) - gr);
    return Math.max(dc, dr) + (SQRT2 - 1) * Math.min(dc, dr);
  };

  const g = new Float32Array(cols * rows).fill(Infinity);
  const parent = new Int32Array(cols * rows).fill(-1);
  const closed = new Uint8Array(cols * rows);
  const heap = new MinHeap();
  g[start] = 0;
  heap.push(start, h(start));
  let expanded = 0;
  while (heap.size) {
    const k = heap.pop();
    if (closed[k]) continue;
    if (k === goal) break;
    closed[k] = 1;
    if (++expanded > maxNodes) return null;
    const c = k % cols, r = Math.floor(k / cols);
    const here = at(c, r);
    for (const [dc, dr, cost] of NEIGHBOURS) {
      const nc = c + dc, nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const nk = idx(nc, nr);
      if (closed[nk] || !free(nc, nr)) continue;
      // no cutting corners past a blocked cell
      if (dc && dr && (!free(c + dc, r) || !free(c, r + dr))) continue;
      if (!passable(at(nc, nr), here)) continue; // walls and climbs between cells
      const ng = g[k]! + cost;
      if (ng < g[nk]!) {
        g[nk] = ng;
        parent[nk] = k;
        heap.push(nk, ng + h(nk));
      }
    }
  }
  if (parent[goal] === -1 && goal !== start) return null;

  const cells: WorldXZ[] = [];
  for (let k = goal; k !== -1; k = parent[k]!) cells.push(at(k % cols, Math.floor(k / cols)));
  cells.reverse();
  return smooth([from, ...cells, to], passable);
}

/** String pulling: drop every corner the walker can see past. */
export function smooth(path: WorldXZ[], passable: Passable): WorldXZ[] {
  if (path.length <= 2) return path;
  const out: WorldXZ[] = [path[0]!];
  let i = 0;
  while (i < path.length - 1) {
    let j = path.length - 1;
    while (j > i + 1 && !lineClear(path[i]!, path[j]!, passable)) j--;
    out.push(path[j]!);
    i = j;
  }
  return out;
}

/**
 * Make a fixed walking route walkable: where a leg cuts through something,
 * walk around it if a short detour exists; otherwise the route is cut there
 * and the longest walkable piece is kept. Returns null if nothing of at
 * least `minLen` metres is left.
 */
export function repairRoute(route: WorldXZ[], passable: Passable, minLen = 25): WorldXZ[] | null {
  if (route.length < 2) return null;
  const pieces: WorldXZ[][] = [];
  let cur: WorldXZ[] = passable(route[0]!) ? [route[0]!] : [];
  for (let i = 1; i < route.length; i++) {
    const b = route[i]!;
    const a = cur[cur.length - 1];
    if (!a) {
      if (passable(b)) cur = [b];
      continue;
    }
    if (lineClear(a, b, passable)) {
      cur.push(b);
      continue;
    }
    const detour = passable(b) ? findPath(a, b, passable, { margin: 12, maxNodes: 2500 }) : null;
    if (detour && lineClear(detour[detour.length - 2]!, b, passable)) {
      cur.push(...detour.slice(1));
      continue;
    }
    pieces.push(cur);
    cur = passable(b) ? [b] : [];
  }
  pieces.push(cur);
  let best: WorldXZ[] | null = null, bestLen = minLen;
  for (const p of pieces) {
    const l = pathLength(p);
    if (p.length >= 2 && l >= bestLen) (best = p), (bestLen = l);
  }
  return best;
}

export function pathLength(p: WorldXZ[]): number {
  let l = 0;
  for (let i = 1; i < p.length; i++) l += Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]);
  return l;
}

/** Point at distance `s` along a path (clamped to its ends) and the heading there. */
export function alongPath(p: WorldXZ[], s: number): { p: WorldXZ; yaw: number; done: boolean } {
  let d = Math.max(0, s);
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1]!, b = p[i]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d <= l) {
      const t = l > 0 ? d / l : 0;
      return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], yaw: Math.atan2(b[0] - a[0], b[1] - a[1]), done: false };
    }
    d -= l;
  }
  const a = p[p.length - 2] ?? p[0]!, b = p[p.length - 1]!;
  return { p: b, yaw: Math.atan2(b[0] - a[0], b[1] - a[1]), done: true };
}

/** Binary min-heap of grid indices keyed by priority. */
class MinHeap {
  private k: number[] = [];
  private v: number[] = [];
  get size() {
    return this.k.length;
  }
  push(key: number, pri: number) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key);
    v.push(pri);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (v[p]! <= pri) break;
      k[i] = k[p]!;
      v[i] = v[p]!;
      i = p;
    }
    k[i] = key;
    v[i] = pri;
  }
  pop(): number {
    const k = this.k, v = this.v;
    const top = k[0]!;
    const lastK = k.pop()!, lastV = v.pop()!;
    if (k.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i, mv = lastV;
        if (l < k.length && v[l]! < mv) (m = l), (mv = v[l]!);
        if (r < k.length && v[r]! < mv) (m = r), (mv = v[r]!);
        if (m === i) break;
        k[i] = k[m]!;
        v[i] = v[m]!;
        i = m;
      }
      k[i] = lastK;
      v[i] = lastV;
    }
    return top;
  }
}
