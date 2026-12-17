import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WorldXZ } from './projection';
import { hash2 } from './random';
import { ROAD_WIDTH, type Area, type Building, type Road, type RoadKind } from './worldData';
import { densify, type Terrain } from './terrain';
import { inEndGap, inWallGap, WIDE_FADE, WIDE_FULL } from './crossings';
import { findJunctions, JunctionIndex } from './junctions';

/**
 * Builds merged meshes from world data. Everything of one kind becomes a
 * single geometry so the whole town renders in a handful of draw calls.
 */

/** Shape in the XY plane that becomes the ground after rotateX(-90°). */
function toShape(points: WorldXZ[]): THREE.Shape {
  return new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
}

// Finnish small-town palette: ochre and falu-red wooden houses, white and
// beige concrete blocks, brick.
const WOOD_COLORS = ['#d9a441', '#b5432f', '#e9dfc8', '#c9a27a', '#8fa3b0', '#e0c27a', '#a8503c'];
const BLOCK_COLORS = ['#ece6da', '#d8cfbf', '#c9bfae', '#e6dccb', '#b7785c', '#a9a49b', '#f1ede4', '#cdb79a'];
const ROOF_COLORS = ['#5a2e25', '#3d3f44', '#6e3a2a', '#2f3a33', '#4a4f57', '#7a4a32'];
const STATION_COLOR = '#c75b39';

/** Store and hall blocks from sites.ts: cladding instead of flat windows, in their own colours. */
const BIG_BOX: Record<string, string> = { motonet: '#e4e5e7', krauta: '#c9ccd1', gym: '#d6d4cf', fightgym: '#43464d', pool: '#e2ebef' };

const LOW_KINDS = new Set(['house', 'detached', 'semidetached_house', 'garage', 'garages', 'shed', 'cabin', 'hut', 'barn']);

function addColor(geo: THREE.BufferGeometry, hex: string, facade: number, top: number, base = 0) {
  geo.deleteAttribute('uv');
  const count = geo.getAttribute('position').count;
  const c = new THREE.Color(hex);
  const colors = new Float32Array(count * 3);
  const facadeArr = new Float32Array(count).fill(facade);
  const topArr = new Float32Array(count).fill(top);
  for (let v = 0; v < count; v++) c.toArray(colors, v * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aBase', new THREE.BufferAttribute(new Float32Array(count).fill(base), 1));
  geo.setAttribute('aFacade', new THREE.BufferAttribute(facadeArr, 1));
  geo.setAttribute('aTop', new THREE.BufferAttribute(topArr, 1));
  const n = new Float32Array(count);
  geo.setAttribute('aU', new THREE.BufferAttribute(n, 1));
  geo.setAttribute('aLen', new THREE.BufferAttribute(n.slice(), 1));
}

/**
 * Per-vertex wall coordinates for the window shader: `aU` metres along the
 * wall from its start corner and `aLen` the wall's length, so windows sit in
 * whole bays on every wall whatever its direction. (Roofs keep 0.)
 */
function addWallCoords(geo: THREE.BufferGeometry, footprint: WorldXZ[]) {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const u = geo.getAttribute('aU') as THREE.BufferAttribute, len = geo.getAttribute('aLen') as THREE.BufferAttribute;
  const edges = footprint.map((a, i) => {
    const b = footprint[(i + 1) % footprint.length]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { a, dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l, l };
  });
  for (let t = 0; t + 2 < pos.count; t += 3) {
    const ys = [pos.getY(t), pos.getY(t + 1), pos.getY(t + 2)];
    if (Math.max(...ys) - Math.min(...ys) < 0.05) continue; // a roof or floor triangle
    const cx = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3, cz = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
    let best = edges[0]!, bd = Infinity;
    for (const e of edges) {
      const k = Math.max(0, Math.min(e.l, (cx - e.a[0]) * e.dx + (cz - e.a[1]) * e.dz));
      const d = Math.hypot(e.a[0] + e.dx * k - cx, e.a[1] + e.dz * k - cz);
      if (d < bd) (bd = d), (best = e);
    }
    for (let v = t; v < t + 3; v++) {
      u.setX(v, (pos.getX(v) - best.a[0]) * best.dx + (pos.getZ(v) - best.a[1]) * best.dz);
      len.setX(v, best.l);
    }
  }
}

/** Signed area (shoelace) of a footprint in x/z: tells which way its outline runs. */
function signedArea(p: WorldXZ[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[i]!, r = p[(i + 1) % p.length]!;
    a += q[0] * r[1] - r[0] * q[1];
  }
  return a / 2;
}

/** A box (w along `dir`, h, d across) centred at (x, y, z), non-indexed. */
function orientedBoxGeo(x: number, y: number, z: number, w: number, h: number, d: number, dir: WorldXZ): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.rotateY(Math.atan2(-dir[1], dir[0]));
  g.translate(x, y, z);
  const n = g.toNonIndexed();
  g.dispose();
  return n;
}

const FLOOR_H = 3.1;
/**
 * Balconies on apartment blocks: a stack of solid-fronted balconies on the
 * longest wall (and sometimes the one opposite), floor by floor, like the
 * Finnish blocks of the 60s–80s.
 */
function balconies(b: Building, base: number, color: string, out: THREE.BufferGeometry[]) {
  const fp = b.footprint;
  if (b.height < 8.5 || b.height > 45 || fp.length < 4 || fp.length > 12) return;
  const ccw = signedArea(fp) > 0;
  const walls = fp.map((a, i) => {
    const c = fp[(i + 1) % fp.length]!;
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
    return { a, l, dir: [(c[0] - a[0]) / l, (c[1] - a[1]) / l] as WorldXZ };
  }).filter((w) => w.l >= 14).sort((p, q) => q.l - p.l);
  if (!walls.length) return;
  const h = hash2(fp[0]![1], fp[0]![0]);
  const picks = h < 0.55 ? walls.slice(0, 2) : walls.slice(0, 1);
  const slab = new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.25).getStyle();
  const front = h < 0.3 ? '#7f97a8' : h < 0.6 ? new THREE.Color(color).multiplyScalar(0.72).getStyle() : '#e9e4d8';
  const floors = Math.floor((b.height - 1) / FLOOR_H);
  for (const w of picks) {
    // outward normal: to the right of travel for a clockwise outline (x east, z south)
    const out1: WorldXZ = ccw ? [w.dir[1], -w.dir[0]] : [-w.dir[1], w.dir[0]];
    const bays = Math.max(1, Math.floor(w.l / 7.5));
    const step = w.l / bays;
    for (let i = 0; i < bays; i++) {
      if ((i + Math.floor(h * 10)) % 3 === 2) continue; // a stairwell bay without balconies
      const along = step * (i + 0.5);
      const cx = w.a[0] + w.dir[0] * along + out1[0] * 0.7, cz = w.a[1] + w.dir[1] * along + out1[1] * 0.7;
      for (let f = 1; f < floors; f++) {
        const y = base + 0.3 + f * FLOOR_H;
        const g = orientedBoxGeo(cx, y + 0.55, cz, Math.min(4.6, step - 1.2), 1.1, 1.4, w.dir);
        addColor(g, front, 4, b.height, base);
        out.push(g);
        const s2 = orientedBoxGeo(cx, y - 0.06, cz, Math.min(4.6, step - 1.2) + 0.1, 0.16, 1.5, w.dir);
        addColor(s2, slab, 4, b.height, base);
        out.push(s2);
      }
    }
  }
}

/** A lift machine room / stair hood and a vent or two on a big flat roof. */
function roofUnits(b: Building, base: number, color: string, out: THREE.BufferGeometry[]) {
  const fp = b.footprint;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, cx = 0, cz = 0;
  for (const [x, z] of fp) (minX = Math.min(minX, x)), (maxX = Math.max(maxX, x)), (minZ = Math.min(minZ, z)), (maxZ = Math.max(maxZ, z)), (cx += x), (cz += z);
  cx /= fp.length;
  cz /= fp.length;
  if (maxX - minX < 10 || maxZ - minZ < 10 || b.height < 8) return;
  const top = base + b.height;
  const h = hash2(cx, cz);
  const room = orientedBoxGeo(cx, top + 1.3, cz, 3.4 + h * 2, 2.6, 3.0, [1, 0]);
  addColor(room, new THREE.Color(color).multiplyScalar(0.85).getStyle(), 2, b.height + 2.6, base);
  out.push(room);
  for (let k = 0; k < 2; k++) {
    const vx = cx + (hash2(cx + k, cz) - 0.5) * (maxX - minX) * 0.5, vz = cz + (hash2(cz, cx + k) - 0.5) * (maxZ - minZ) * 0.5;
    const vent = orientedBoxGeo(vx, top + 0.55, vz, 0.8, 1.1, 0.8, [1, 0]);
    addColor(vent, '#8d9197', 2, b.height + 1, base);
    out.push(vent);
  }
}

/** Oriented bounding box from the longest edge, used for gable roofs. */
function orientedBox(points: WorldXZ[]) {
  let best = 0;
  let dir: WorldXZ = [1, 0];
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > best) {
      best = len;
      dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    }
  }
  const perp: WorldXZ = [-dir[1], dir[0]];
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const [x, z] of points) {
    const u = x * dir[0] + z * dir[1];
    const v = x * perp[0] + z * perp[1];
    minU = Math.min(minU, u); maxU = Math.max(maxU, u);
    minV = Math.min(minV, v); maxV = Math.max(maxV, v);
  }
  return { dir, perp, minU, maxU, minV, maxV };
}

/** Gable roof prism over a small building, ridge along its long axis. */
function gableRoof(points: WorldXZ[], wallTop: number): THREE.BufferGeometry | null {
  const { dir, perp, minU, maxU, minV, maxV } = orientedBox(points);
  const len = maxU - minU;
  const wid = maxV - minV;
  if (len < 3 || wid < 3 || len * wid > 600) return null;
  const o = 0.35; // eaves overhang
  const rise = THREE.MathUtils.clamp(wid * 0.32, 1.2, 3.5);
  const P = (u: number, v: number, y: number) => [u * dir[0] + v * perp[0], y, u * dir[1] + v * perp[1]];
  const midV = (minV + maxV) / 2;
  const a = P(minU - o, minV - o, wallTop), b = P(maxU + o, minV - o, wallTop);
  const c = P(maxU + o, maxV + o, wallTop), d = P(minU - o, maxV + o, wallTop);
  const r1 = P(minU - o, midV, wallTop + rise), r2 = P(maxU + o, midV, wallTop + rise);
  // Gable ends sit at the wall line (no overhang) so they close the attic.
  const ga = P(minU, minV, wallTop), gd = P(minU, maxV, wallTop), gr1 = P(minU, midV, wallTop + rise);
  const gb = P(maxU, minV, wallTop), gc = P(maxU, maxV, wallTop), gr2 = P(maxU, midV, wallTop + rise);
  const tris = [
    a, r1, b, b, r1, r2, // slope 1
    c, r2, d, d, r2, r1, // slope 2
    ga, gd, gr1, // gable ends
    gb, gr2, gc,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  geo.computeVertexNormals();
  return geo;
}

export function isSmallHouse(b: Building): boolean {
  return b.height <= 7.5 && b.footprint.length <= 6 && (LOW_KINDS.has(b.kind ?? '') || b.height <= 6);
}

/** Lowest ground point under a footprint: the building's ground floor level. */
export function buildingBase(b: Building, terrain: Terrain | null): number {
  if (!terrain) return 0;
  let min = Infinity;
  for (const [x, z] of b.footprint) min = Math.min(min, terrain.surfaceAt(x, z));
  return Number.isFinite(min) ? min : 0;
}

/** Walls reach this far below the ground floor so they never float on slopes. */
const FOUNDATION = 4;

export function buildBuildingsGeometry(buildings: Building[], terrain: Terrain | null = null): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];
  for (const b of buildings) {
    if (b.footprint.length < 3) continue;
    const [cx, cz] = b.footprint[0]!;
    const h = hash2(cx, cz);
    const small = isSmallHouse(b);
    const color =
      b.kind === 'train_station'
        ? STATION_COLOR
        : small
          ? WOOD_COLORS[Math.floor(h * WOOD_COLORS.length)]!
          : BLOCK_COLORS[Math.floor(h * BLOCK_COLORS.length)]!;

    const base = buildingBase(b, terrain);
    const sink = terrain ? FOUNDATION : 0;
    const walls = new THREE.ExtrudeGeometry(toShape(b.footprint), { depth: b.height + sink, bevelEnabled: false });
    walls.rotateX(-Math.PI / 2);
    walls.translate(0, base - sink, 0);
    const flat = walls.index ? walls.toNonIndexed() : walls;
    if (flat !== walls) walls.dispose();
    const box = BIG_BOX[b.kind ?? ''];
    addColor(flat, box ?? color, box ? 3 : 1, b.height, base);
    addWallCoords(flat, b.footprint);
    parts.push(flat);
    if (!small && !box && b.kind !== 'train_station') {
      balconies(b, base, color, parts);
      roofUnits(b, base, color, parts);
    }

    if (small) {
      const roof = gableRoof(b.footprint, b.height);
      if (roof) {
        roof.translate(0, base, 0);
        addColor(roof, ROOF_COLORS[Math.floor(hash2(cz, cx) * ROOF_COLORS.length)]!, 0, b.height, base);
        parts.push(roof);
      }
    } else if (b.footprint.length >= 3) {
      // Parapet cap: a slightly darker rim on flat roofs.
      const cap = new THREE.ExtrudeGeometry(toShape(b.footprint), { depth: 0.5, bevelEnabled: false });
      cap.rotateX(-Math.PI / 2);
      cap.translate(0, base + b.height, 0);
      const capFlat = cap.index ? cap.toNonIndexed() : cap;
      if (capFlat !== cap) cap.dispose();
      addColor(capFlat, new THREE.Color(color).multiplyScalar(0.78).getStyle(), 2, b.height + 0.5, base);
      parts.push(capFlat);
    }
  }
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

// ---------------------------------------------------------------- roads

interface Ribbons {
  positions: number[];
  indices: number[];
  /** Optional (u along, v across) in metres, for patterned surfaces like paving. */
  uv?: number[];
  /** Vertex ranges [from, to) draped on the ground under a bridge deck instead of the walking surface. */
  low?: [number, number][];
}

const newRibbons = (withUv = false): Ribbons => ({ positions: [], indices: [], ...(withUv ? { uv: [] } : {}) });

/** Adds a flat ribbon along a polyline, optionally shifted sideways. */
function addRibbon(out: Ribbons, points: WorldXZ[], half: number, y: number, offset = 0, extend = 0.9) {
  let along = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i]!;
    const [bx, bz] = points[i + 1]!;
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const ux = dx / len, uz = dz / len;
    const px = -uz, pz = ux;
    const ox = px * offset, oz = pz * offset;
    const nx = px * half, nz = pz * half;
    // same overlap for every ribbon width, so layered ribbons (sidewalk under asphalt) follow the ground alike on slopes
    const ext = Math.min(half * extend, 2.6);
    const ex = ux * ext, ez = uz * ext;
    const base = out.positions.length / 3;
    out.positions.push(
      ax - ex + ox + nx, y, az - ez + oz + nz,
      ax - ex + ox - nx, y, az - ez + oz - nz,
      bx + ex + ox - nx, y, bz + ez + oz - nz,
      bx + ex + ox + nx, y, bz + ez + oz + nz,
    );
    out.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    if (out.uv) out.uv.push(along - ext, half, along - ext, -half, along + len + ext, -half, along + len + ext, half);
    along += len;
  }
}

/** Vertical face along a polyline at a sideways offset, from y0 to y1 (the road-facing side of a curb). */
function addFace(out: Ribbons, points: WorldXZ[], offset: number, y0: number, y1: number) {
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i]!, [bx, bz] = points[i + 1]!;
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const px = (-dz / len) * offset, pz = (dx / len) * offset;
    const base = out.positions.length / 3;
    out.positions.push(ax + px, y0, az + pz, bx + px, y0, bz + pz, bx + px, y1, bz + pz, ax + px, y1, az + pz);
    out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    if (out.uv) out.uv.push(0, 0, len, 0, len, y1 - y0, 0, y1 - y0);
  }
}

/** Splits a polyline into the pieces outside `cut` (gaps where cut(p, i) is true). */
function splitWhere(points: WorldXZ[], cut: (p: WorldXZ, i: number) => boolean): WorldXZ[][] {
  const pieces: WorldXZ[][] = [[]];
  points.forEach((p, i) => {
    if (cut(p, i)) {
      if (pieces[pieces.length - 1]!.length) pieces.push([]);
    } else pieces[pieces.length - 1]!.push(p);
  });
  return pieces.filter((q) => q.length >= 2);
}

/** Unit left normal of a polyline at vertex i (averaged over the two segments meeting there). */
function normalAt(points: WorldXZ[], i: number): WorldXZ {
  const a = points[Math.max(0, i - 1)]!, b = points[Math.min(points.length - 1, i + 1)]!;
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const l = Math.hypot(dx, dz) || 1;
  return [-dz / l, dx / l];
}

const ASPHALT_CELL = 40;

/**
 * Where the car roads' asphalt is, by road. OSM ways that meet without a
 * shared node, merge at a shallow angle or run as dual carriageways overlap:
 * one road's raised sidewalk and curbs then ran straight across the other's
 * asphalt. Sidewalks stop wherever they would lie on another road.
 */
class AsphaltIndex {
  private cells = new Map<string, { a: WorldXZ; b: WorldXZ; half: number; road: Road }[]>();
  constructor(roads: Road[]) {
    for (const r of roads) {
      if (r.kind !== 'major' && r.kind !== 'street') continue;
      const half = ROAD_WIDTH[r.kind] / 2;
      for (let i = 0; i < r.points.length - 1; i++) {
        const a = r.points[i]!, b = r.points[i + 1]!;
        const seg = { a, b, half, road: r };
        for (let cx = Math.floor((Math.min(a[0], b[0]) - half) / ASPHALT_CELL); cx <= Math.floor((Math.max(a[0], b[0]) + half) / ASPHALT_CELL); cx++)
          for (let cz = Math.floor((Math.min(a[1], b[1]) - half) / ASPHALT_CELL); cz <= Math.floor((Math.max(a[1], b[1]) + half) / ASPHALT_CELL); cz++) {
            const k = `${cx},${cz}`;
            const l = this.cells.get(k);
            if (l) l.push(seg);
            else this.cells.set(k, [seg]);
          }
      }
    }
  }
  /** Is p within `margin` of the asphalt of a car road other than `self`? */
  near(p: WorldXZ, self: Road, margin: number): boolean {
    return this.onOther(p, self, margin);
  }
  /** Is p on the asphalt (plus `margin`) of any car road other than `self`? */
  onOther(p: WorldXZ, self: Road, margin: number): boolean {
    const l = this.cells.get(`${Math.floor(p[0] / ASPHALT_CELL)},${Math.floor(p[1] / ASPHALT_CELL)}`);
    if (!l) return false;
    for (const { a, b, half, road } of l) {
      if (road === self) continue;
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const l2 = dx * dx + dz * dz;
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
      if (Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t) < half + margin) return true;
    }
    return false;
  }
}

/** Short quads placed at regular intervals along a polyline (dashes, sleepers). */
function addDashes(out: Ribbons, points: WorldXZ[], y: number, spacing: number, length: number, half: number, skip?: (p: WorldXZ) => boolean) {
  let carry = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i]!;
    const [bx, bz] = points[i + 1]!;
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const ux = dx / len, uz = dz / len;
    for (let t = carry; t < len; t += spacing) {
      const sx = ax + ux * t, sz = az + uz * t;
      if (skip?.([sx, sz]) || skip?.([sx + ux * length, sz + uz * length])) continue;
      addRibbon(out, [[sx, sz], [sx + ux * length, sz + uz * length]], half, y, 0, 0);
    }
    carry = (carry - len) % spacing;
    if (carry < 0) carry += spacing;
  }
}

/** Moves ribbon vertices onto the ground: y += height(x, z). */
type Drape = ((x: number, z: number) => number) | null;

function toGeometry(r: Ribbons, drape: Drape = null, low: Drape = null): THREE.BufferGeometry | null {
  if (r.positions.length === 0) return null;
  if (drape) {
    let lr = 0;
    for (let i = 0; i < r.positions.length; i += 3) {
      const v = i / 3;
      while (r.low && lr < r.low.length && r.low[lr]![1] <= v) lr++;
      const under = low && r.low && lr < r.low.length && r.low[lr]![0] <= v;
      r.positions[i + 1] = r.positions[i + 1]! + (under ? low : drape)(r.positions[i]!, r.positions[i + 2]!);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(r.positions, 3));
  if (r.uv) geo.setAttribute('aPave', new THREE.Float32BufferAttribute(r.uv, 2));
  geo.setIndex(r.indices);
  geo.computeVertexNormals();
  // Ribbons are built with mixed winding; force upward normals.
  const n = geo.getAttribute('normal');
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return geo;
}

export interface RoadLayers {
  sidewalk: THREE.BufferGeometry | null;
  asphalt: THREE.BufferGeometry | null;
  markings: THREE.BufferGeometry | null;
  path: THREE.BufferGeometry | null;
  ballast: THREE.BufferGeometry | null;
  sleepers: THREE.BufferGeometry | null;
  rails: THREE.BufferGeometry | null;
  river: THREE.BufferGeometry | null;
  /** Paved sidewalk strips (with uv in metres) and the granite curbs beside the road. */
  paving: THREE.BufferGeometry | null;
  curb: THREE.BufferGeometry | null;
}

const SIDEWALK = 2.4;
/** Curb stone width. */
const CURB = 0.22;

export function buildRoadLayers(roads: Road[], terrain: Terrain | null = null): RoadLayers {
  const sidewalk = newRibbons(), asphalt = newRibbons(), markings = newRibbons();
  const path = newRibbons(), ballast = newRibbons(), sleepers = newRibbons();
  const rails = newRibbons(), river = newRibbons();
  const paving = newRibbons(true), curb = newRibbons();
  const half = (k: RoadKind) => ROAD_WIDTH[k] / 2;
  const junctions = new JunctionIndex(findJunctions(roads), SIDEWALK + 0.6);
  /** Inside a junction box: no curbs or sidewalk strips (the base pavement fills the corners). */
  const inJunction = (p: WorldXZ) => !!junctions.at(p);

  const asphaltIndex = new AsphaltIndex(roads);
  const ramps = (terrain?.crossings ?? []).filter((c) => c.kind !== 'end');
  const nearRamp = (p: WorldXZ) => ramps.some((c) => {
    const r = c.span + c.ramp + c.halfWidth + 6;
    return Math.abs(p[0] - c.at[0]) < r && Math.abs(p[1] - c.at[1]) < r;
  });
  const refine = (pts: WorldXZ[]): WorldXZ[] => {
    const out: WorldXZ[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!, b = pts[i + 1]!;
      out.push(a);
      const mid: WorldXZ = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 3 && (nearRamp(mid) || junctions.at(mid, 12) || asphaltIndex.near(mid, raw0!, 8))) out.push(mid);
    }
    if (pts.length) out.push(pts[pts.length - 1]!);
    return out;
  };
  let raw0: Road | null = null;
  /** The OSM way each (densified, split) road piece came from. */
  let source: Road | null = null;
  const ends = terrain?.crossings.filter((c) => c.kind === 'end') ?? [];
  const layers = [sidewalk, asphalt, markings, path, paving, curb];
  /**
   * Draws a road, and the parts of it that pass under a road bridge (a path
   * along the tracks) on the ground beneath the deck: the walking surface
   * there is the deck itself, which would lift them on top of it.
   */
  const addRoadLayered = (r: Road) => {
    if (!terrain || r.level === 'bridge' || r.kind === 'rail' || r.kind === 'river') return addRoad(r);
    const flags = r.points.map((p, i) => {
      const c = terrain.deckOver(p[0], p[1]);
      if (!c) return false;
      const q = r.points[Math.min(r.points.length - 1, i + 1)]!, o = r.points[Math.max(0, i - 1)]!;
      const dx = q[0] - o[0], dz = q[1] - o[1];
      return Math.abs(dx * c.dir[0] + dz * c.dir[1]) < 0.5 * (Math.hypot(dx, dz) || 1);
    });
    if (!flags.some(Boolean)) return addRoad(r);
    let i = 0;
    while (i < r.points.length) {
      let j = i;
      while (j + 1 < r.points.length && flags[j + 1] === flags[i]) j++;
      // overlap one point so the pieces join
      const piece = r.points.slice(Math.max(0, i - 1), Math.min(r.points.length, j + 2));
      if (piece.length >= 2) {
        const marks = layers.map((l) => l.positions.length / 3);
        addRoad({ ...r, points: piece });
        if (flags[i]) layers.forEach((l, k) => (l.low ??= []).push([marks[k]!, l.positions.length / 3]));
      }
      i = j + 1;
    }
  };
  for (const raw of roads) {
    source = raw;
    raw0 = raw;
    // Short segments so the ribbons follow the ground: 5 m in general, 2.5 m on bridge approaches (the ramps
    // curve) and near junctions (where sidewalks stop at the other road's edge)
    const r = { ...raw, points: refine(densify(raw.points, 5)) };
    // roads stop short of the tracks at the station yard: draw each remaining piece
    if (ends.length && r.kind !== 'rail' && r.kind !== 'river') {
      const pieces: WorldXZ[][] = [[]];
      for (const p of r.points) {
        if (ends.some((c) => inEndGap(c, p))) {
          if (pieces[pieces.length - 1]!.length) pieces.push([]);
        } else pieces[pieces.length - 1]!.push(p);
      }
      const kept = pieces.filter((q) => q.length >= 2);
      if (kept.length !== 1 || kept[0]!.length !== r.points.length) {
        for (const q of kept) addRoadLayered({ ...r, points: q });
        continue;
      }
    }
    addRoadLayered(r);
  }
  function addRoad(r: Road) {
    switch (r.kind) {
      case 'major':
      case 'street': {
        const h = half(r.kind);
        // base pavement (shows at junction corners) and asphalt, in lateral strips so they follow uneven ground alike
        const W = h + SIDEWALK;
        const self0 = source!;
        for (const o of [-0.75, -0.25, 0.25, 0.75]) {
          // a strip that would lie on another road's asphalt is covered by it anyway: leave it out so the two never fight
          const off = o * W;
          const strips = splitWhere(r.points, (p, i) => {
            const [nx, nz] = normalAt(r.points, i);
            return asphaltIndex.onOther([p[0] + nx * off, p[1] + nz * off], self0, -(W / 4));
          });
          for (const piece of strips) addRibbon(sidewalk, piece, W / 4 + 0.05, 0.0, off, 0.25);
        }
        for (const o of [-0.5, 0.5]) addRibbon(asphalt, r.points, h / 2 + 0.05, 0.07, o * h, 0.4);
        // raised sidewalks with a curb on both sides, broken at junctions and wherever they would cross another road's asphalt
        const self = source!;
        const pts = r.points;
        for (const side of [-1, 1]) {
          const lies = (i: number, o: number): WorldXZ => {
            const [nx, nz] = normalAt(pts, i);
            return [pts[i]![0] + nx * o * side, pts[i]![1] + nz * o * side];
          };
          const cut = (p: WorldXZ, i: number) =>
            inJunction(p) || asphaltIndex.onOther(lies(i, h + SIDEWALK * 0.5), self, 0.3) || asphaltIndex.onOther(lies(i, h + CURB * 0.5), self, 0.1);
          for (const piece of splitWhere(pts, cut)) {
            addRibbon(paving, piece, (SIDEWALK - CURB) / 2, 0.15, side * (h + CURB + (SIDEWALK - CURB) / 2), 0.15);
            addRibbon(curb, piece, CURB / 2, 0.16, side * (h + CURB / 2), 0.15);
            addFace(curb, piece, side * h, 0.06, 0.16);
          }
          // solid edge line on main roads, but not across a road joining from the side
          if (r.kind === 'major')
            for (const piece of splitWhere(pts, (p, i) => !!junctions.at(p) || asphaltIndex.onOther(lies(i, h - 0.45), self, -0.2)))
              addRibbon(markings, piece, 0.07, 0.09, side * (h - 0.45), 0.2);
        }
        if (r.kind === 'major') addDashes(markings, r.points, 0.09, 7, 3, 0.12, (p) => !!junctions.at(p, 1) || asphaltIndex.onOther(p, self, -0.5));
        break;
      }
      case 'path':
        // a footway crossing a street is a zebra on the asphalt, not a strip of gravel fighting it
        for (const piece of splitWhere(r.points, (p) => asphaltIndex.onOther(p, source!, -0.4))) addRibbon(path, piece, half('path'), 0.06);
        break;
      case 'rail':
        addRibbon(ballast, r.points, half('rail'), 0.05);
        addDashes(sleepers, r.points, 0.1, 0.75, 0.25, 1.3);
        addRibbon(rails, r.points, 0.07, 0.16, 0.75, 0);
        addRibbon(rails, r.points, 0.07, 0.16, -0.75, 0);
        break;
      case 'river':
        // wider than the channel: the banks hide the edges
        addRibbon(river, r.points, half('river') + (terrain ? 5 : 0), terrain ? -0.4 : 0.03);
        break;
    }
  }
  // zebra crossings on every arm of junctions on main roads, and stop lines on the side streets joining them
  for (const j of junctions.list) {
    if (!j.hasMajor) continue;
    for (const arm of j.arms) {
      const [ux, uz] = arm.dir, px = -uz, pz = ux;
      const d0 = j.maxHalf + SIDEWALK + 0.8;
      const at = (s: number, o: number): WorldXZ => [j.at[0] + ux * s + px * o, j.at[1] + uz * s + pz * o];
      for (let o = -arm.half + 0.6; o <= arm.half - 0.6; o += 1.0) addRibbon(markings, [at(d0, o), at(d0 + 3, o)], 0.25, 0.09, 0, 0);
      if (arm.kind !== 'major') addRibbon(markings, [at(d0 + 4.2, -arm.half + 0.3), at(d0 + 4.2, arm.half - 0.3)], 0.2, 0.09, 0, 0);
    }
  }
  // roads ride on whatever is higher, the exact ramp or the coarse ground mesh, so grass never shows through
  const d: Drape = terrain ? (x, z) => terrain.groundAt(x, z) : null;
  const dr: Drape = terrain ? (x, z) => terrain.railAt(x, z) : null;
  return {
    sidewalk: toGeometry(sidewalk, d, dr),
    asphalt: toGeometry(asphalt, d, dr),
    markings: toGeometry(markings, d, dr),
    path: toGeometry(path, d, dr),
    ballast: toGeometry(ballast, dr),
    sleepers: toGeometry(sleepers, dr),
    rails: toGeometry(rails, dr),
    river: toGeometry(river, d),
    paving: toGeometry(paving, d, dr),
    curb: toGeometry(curb, d, dr),
  };
}

/** Flat polygons; `y` is one height for all or one per area (e.g. water levels). */
export function buildAreaGeometry(areas: Area[], y: number | number[]): THREE.BufferGeometry | null {
  const parts = areas
    .map((a, i) => ({ a, y: typeof y === 'number' ? y : (y[i] ?? 0) }))
    .filter(({ a }) => a.outline.length >= 3)
    .map(({ a, y }) => {
      const geo = new THREE.ShapeGeometry(toShape(a.outline));
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, y, 0);
      return geo.index ? geo.toNonIndexed() : geo;
    });
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

// ---------------------------------------------------------------- terrain

/**
 * Terrain mesh on the heightfield grid. Triangles use the 00 → 11 diagonal,
 * matching Terrain.heightAt(). Carries `aSlope` (0 flat … 1 vertical) for
 * rocky banks and hillsides in the ground shader.
 */
export function buildTerrainGeometry(t: Terrain): THREE.BufferGeometry {
  const { cols, rows, step, minX, minZ, h } = t;
  const pos = new Float32Array(cols * rows * 3);
  const nor = new Float32Array(cols * rows * 3);
  const slope = new Float32Array(cols * rows);
  const at = (c: number, r: number) => h[Math.max(0, Math.min(rows - 1, r)) * cols + Math.max(0, Math.min(cols - 1, c))]!;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      pos[k * 3] = minX + c * step;
      pos[k * 3 + 1] = h[k]!;
      pos[k * 3 + 2] = minZ + r * step;
      const dx = (at(c + 1, r) - at(c - 1, r)) / (2 * step);
      const dz = (at(c, r + 1) - at(c, r - 1)) / (2 * step);
      const len = Math.hypot(dx, 1, dz);
      nor[k * 3] = -dx / len;
      nor[k * 3 + 1] = 1 / len;
      nor[k * 3 + 2] = -dz / len;
      slope[k] = 1 - 1 / len;
    }
  const idx = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let i = 0;
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      // a=00 b=10 d=01 e=11 (x right, z down); counter-clockwise seen from above
      idx[i++] = a; idx[i++] = e; idx[i++] = b;
      idx[i++] = a; idx[i++] = d; idx[i++] = e;
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('aSlope', new THREE.BufferAttribute(slope, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  return geo;
}

// ---------------------------------------------------------------- road–rail crossings

/** Retaining walls are sampled this often along the road. */
const WALL_STEP = 1.5;

/** One cross-section of a wall: across the road from d0 to d1 (from the centre line), from lo up to hi. */
interface Section { s: number; d0: number; d1: number; lo: number; hi: number }

/**
 * A solid wall through a run of cross-sections (a prism strip, flat-shaded),
 * on one side (`side` ±1) of a crossing whose frame `at(s, d)` gives world x/z.
 */
function slab(secs: Section[], at: (s: number, d: number) => WorldXZ, side: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const corners = (q: Section) => {
    const [ax, az] = at(q.s, side * q.d0), [bx, bz] = at(q.s, side * q.d1);
    return [new THREE.Vector3(ax, q.lo, az), new THREE.Vector3(bx, q.lo, bz), new THREE.Vector3(bx, q.hi, bz), new THREE.Vector3(ax, q.hi, az)];
  };
  const centre = (vs: THREE.Vector3[]) => vs.reduce((m, v) => m.add(v), new THREE.Vector3()).multiplyScalar(1 / vs.length);
  const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  /** A quad a-b-c-d, wound so its front faces away from `inside`. */
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, inside: THREE.Vector3) => {
    n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
    const out = centre([a, b, c, d]).sub(inside);
    const pts = n.dot(out) >= 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    for (const p of pts) pos.push(p.x, p.y, p.z);
  };
  const rings = secs.map(corners);
  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i]!, r1 = rings[i + 1]!;
    const mid = centre([...r0, ...r1]);
    for (let k = 0; k < 4; k++) quad(r0[k]!, r0[(k + 1) % 4]!, r1[(k + 1) % 4]!, r1[k]!, mid);
  }
  const first = rings[0]!, last = rings[rings.length - 1]!;
  quad(first[0]!, first[1]!, first[2]!, first[3]!, centre(rings[1]!));
  quad(last[0]!, last[1]!, last[2]!, last[3]!, centre(rings[rings.length - 2]!));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const uv = new Float32Array((pos.length / 3) * 2);
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}


/**
 * Concrete for the road–rail crossings: bridge decks, parapets and abutments,
 * the rail bridge over each underpass, and retaining walls along the ramps.
 */
export function buildCrossingGeometry(terrain: Terrain): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];
  /** Box of size (w across, h, l along) centred at (x, y, z), turned so its length runs along dir. */
  const box = (x: number, y: number, z: number, w: number, h: number, l: number, dir: WorldXZ) => {
    if (h <= 0.05 || l <= 0.05) return;
    const g = new THREE.BoxGeometry(w, h, l);
    g.rotateY(Math.atan2(dir[0], dir[1]));
    g.translate(x, y, z);
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  for (const c of terrain.crossings) {
    if (c.kind === 'end') continue;
    const [ux, uz] = c.dir;
    const px = -uz, pz = ux;
    const at = (s: number, d: number): WorldXZ => [c.at[0] + ux * s + px * d, c.at[1] + uz * s + pz * d];
    const edge = c.halfWidth + 0.25;
    // a side street's ramp is an earth embankment (terrain), no concrete
    if (c.back !== undefined) continue;
    if (c.kind === 'over') {
      const deckTop = terrain.surfaceAt(c.at[0], c.at[1]);
      const len = c.span * 2 + 2;
      box(c.at[0], deckTop - 0.6, c.at[1], c.halfWidth * 2 + 0.8, 1.1, len, c.dir);
      for (const side of [-1, 1]) {
        const [x, z] = at(0, side * edge);
        box(x, deckTop + 0.55, z, 0.35, 1.1, len, c.dir);
      }
      // abutments at both ends, down to the ground under the bridge
      for (const end of [-1, 1]) {
        const [x, z] = at(end * (c.span + 0.5), 0);
        const ground = terrain.railAt(x, z) - 0.5;
        const top = terrain.surfaceAt(x, z) - 0.1;
        // as wide as the raised ramp, so the earth behind it never shows over the tracks
        box(x, (ground + top) / 2, z, (c.halfWidth + WIDE_FULL + WIDE_FADE) * 2 + 1, top - ground, 1.4, c.dir);
      }
    } else {
      // the rail bridge over the underpass
      const sin = Math.max(0.35, Math.abs(c.dir[0] * c.railDir[1] - c.dir[1] * c.railDir[0]));
      const top = terrain.railAt(c.at[0], c.at[1]) - 0.04;
      const across = (c.halfWidth * 2 + 3) / sin;
      box(c.at[0], top - 0.55, c.at[1], c.span * 2 * sin, 1.1, across, c.railDir);
      // parapets along both sides of the rail bridge
      const rpx = -c.railDir[1], rpz = c.railDir[0];
      for (const side of [-1, 1]) {
        const off = c.span * sin - 0.2;
        box(c.at[0] + rpx * off * side, top + 0.5, c.at[1] + rpz * off * side, 0.3, 1.0, across, c.railDir);
      }
    }
    // retaining walls along the ramps (and the cut), where the road is well off the old ground:
    // continuous slabs whose tops follow the ramp, not a staircase of blocks
    const T = WIDE_FULL + WIDE_FADE;
    for (const side of [-1, 1]) {
      const walls: Section[] = [], rails: Section[] = [];
      const flush = () => {
        for (const run of [walls, rails]) {
          if (run.length > 1) parts.push(slab(run, at, side));
          run.length = 0;
        }
      };
      for (let s = -(c.span + c.ramp); s <= c.span + c.ramp + 1e-6; s += WALL_STEP) {
        if (c.kind === 'over' && Math.abs(s) < c.span) {
          flush();
          continue;
        }
        const [x, z] = at(s, side * (edge - 0.3));
        const road = terrain.surfaceAt(x, z);
        const old = terrain.railAt(x, z);
        const diff = road - old;
        if (Math.abs(diff) < 0.3 || inWallGap(c, s, side, terrain.crossings)) {
          flush();
          continue;
        }
        if (c.kind === 'over') {
          walls.push({ s, d0: edge - 0.175, d1: edge + 0.175, lo: Math.min(road, old) - 0.4, hi: road + Math.min(1.0, diff * 2) });
        } else {
          const [ox, oz] = at(s, side * (edge + T));
          const under = Math.abs(s) < c.span + 1;
          const top = under ? old - 0.45 : Math.max(old, terrain.railAt(ox, oz)) + 0.05;
          walls.push({ s, d0: edge - 0.2, d1: edge + T - 0.2, lo: road - 0.4, hi: top });
          if (under) {
            if (rails.length > 1) parts.push(slab(rails, at, side));
            rails.length = 0;
          } else rails.push({ s, d0: edge - 0.2, d1: edge + 0.12, lo: top - 0.1, hi: top + Math.min(1.0, -diff * 2) });
        }
      }
      flush();
    }
  }
  if (!parts.length) return null;
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

// ---------------------------------------------------------------- overhead line

/**
 * Overhead line for the electrified railway: steel masts every ~55 m beside
 * the track with an arm over it, and the contact wire between them.
 * `skip` leaves out places that have their own structures (the station).
 */
export function buildCatenaryGeometry(roads: Road[], terrain: Terrain, skip: (p: WorldXZ) => boolean): { masts: THREE.BufferGeometry | null; wires: THREE.BufferGeometry | null } {
  const masts: THREE.BufferGeometry[] = [], wires: THREE.BufferGeometry[] = [];
  const placed: WorldXZ[] = [];
  const box = (out: THREE.BufferGeometry[], x: number, y: number, z: number, w: number, h: number, l: number, yaw: number, pitch = 0) => {
    const g = new THREE.BoxGeometry(w, h, l);
    if (pitch) g.rotateX(pitch);
    g.rotateY(yaw);
    g.translate(x, y, z);
    out.push(g.index ? g.toNonIndexed() : g);
  };
  const SPACING = 55, SIDE = 3.4, WIRE_H = 5.8;
  for (const r of roads) {
    if (r.kind !== 'rail') continue;
    const pts = densify(r.points, 5);
    // walk the line, dropping a mast every SPACING metres
    const stops: { p: WorldXZ; dir: WorldXZ }[] = [];
    let carry = SPACING / 2;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!, b = pts[i + 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.01) continue;
      const dir: WorldXZ = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      for (let t = carry; t < len; t += SPACING) stops.push({ p: [a[0] + dir[0] * t, a[1] + dir[1] * t], dir });
      carry = (carry - len) % SPACING;
      if (carry < 0) carry += SPACING;
    }
    let prev: { p: WorldXZ; y: number } | null = null;
    for (const s of stops) {
      if (skip(s.p)) {
        prev = null;
        continue;
      }
      const y = terrain.railAt(s.p[0], s.p[1]);
      const yaw = Math.atan2(s.dir[0], s.dir[1]);
      const side: WorldXZ = [s.dir[1], -s.dir[0]];
      const m: WorldXZ = [s.p[0] + side[0] * SIDE, s.p[1] + side[1] * SIDE];
      // parallel tracks share masts: skip one right next to another
      if (!placed.some((q) => Math.hypot(q[0] - m[0], q[1] - m[1]) < 7)) {
        placed.push(m);
        box(masts, m[0], y + 3.8, m[1], 0.28, 7.6, 0.28, yaw);
        box(masts, m[0], y + 0.15, m[1], 0.7, 0.3, 0.7, yaw); // footing
      }
      // arm from the mast over the track, and a thin hanger down to the wire
      box(masts, s.p[0] + side[0] * SIDE * 0.5, y + 6.9, s.p[1] + side[1] * SIDE * 0.5, SIDE + 0.2, 0.12, 0.12, yaw);
      box(masts, s.p[0], y + (WIRE_H + 6.9) / 2, s.p[1], 0.04, 6.9 - WIRE_H, 0.04, yaw);
      if (prev) {
        const dx = s.p[0] - prev.p[0], dz = s.p[1] - prev.p[1];
        const len = Math.hypot(dx, dz);
        if (len < SPACING * 1.6) {
          const dy = y - prev.y;
          // contact wire and the catenary (messenger) wire above it
          for (const hh of [WIRE_H, 6.85])
            box(wires, (s.p[0] + prev.p[0]) / 2, (y + prev.y) / 2 + hh, (s.p[1] + prev.p[1]) / 2, 0.035, 0.035, Math.hypot(len, dy), Math.atan2(dx, dz), -Math.atan2(dy, len));
        }
      }
      prev = { p: s.p, y };
    }
  }
  const merge = (list: THREE.BufferGeometry[]) => {
    if (!list.length) return null;
    const g = mergeGeometries(list);
    list.forEach((p) => p.dispose());
    return g;
  };
  return { masts: merge(masts), wires: merge(wires) };
}
