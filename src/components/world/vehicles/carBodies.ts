/**
 * Car bodies: rounded side silhouettes extruded across the car's width with
 * bevelled edges, wheel arches cut into the sills, glass that follows the
 * windscreen and rear window, chrome rims, bumpers and lights. One geometry
 * per material and body type, built once and shared (instancing included).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type CarBody = 'sedan' | 'hatch' | 'wagon' | 'van' | 'pickup';
export const CAR_BODIES: CarBody[] = ['sedan', 'hatch', 'wagon', 'van', 'pickup'];
export const CAR_BODY_NAMES: Record<CarBody, string> = { sedan: 'Sedan', hatch: 'Pikkuauto', wagon: 'Farmari', van: 'Pakettiauto', pickup: 'Lava-auto' };

type P = [number, number]; // [z along the car (front +), y up]

interface BodySpec {
  length: number;
  width: number;
  /** Wheel centres along the car (rear, front) and wheel radius. */
  axles: [number, number];
  wheelR: number;
  /** Sill height (bottom of the body between the wheels). */
  sill: number;
  /** The silhouette above the sill from the rear bumper round to the front bumper. */
  top: P[];
  /** Side window outline (rear → front along the top); the glass also covers screen and rear window. */
  glass: P[];
  /** Pillars between side windows, at these z. */
  pillars: number[];
  /** Height of lights (head and tail). */
  lightY: number;
  /** Pick-up: the open load bed (z from, z to, floor y). */
  bed?: [number, number, number];
}

const SPECS: Record<CarBody, BodySpec> = {
  sedan: {
    length: 4.5, width: 1.8, axles: [-1.38, 1.36], wheelR: 0.34, sill: 0.3,
    top: [[-2.25, 0.62], [-2.2, 0.95], [-1.95, 1.0], [-1.35, 1.02], [-0.85, 1.42], [0.3, 1.45], [0.95, 1.05], [2.05, 0.9], [2.25, 0.62]],
    glass: [[-1.26, 1.04], [-0.82, 1.36], [0.27, 1.39], [0.86, 1.06]],
    pillars: [-0.25], lightY: 0.78,
  },
  hatch: {
    length: 3.8, width: 1.7, axles: [-1.22, 1.22], wheelR: 0.31, sill: 0.3,
    top: [[-1.9, 0.6], [-1.88, 1.05], [-1.72, 1.45], [-1.45, 1.5], [0.15, 1.52], [0.75, 1.05], [1.75, 0.88], [1.9, 0.6]],
    glass: [[-1.74, 1.1], [-1.5, 1.44], [0.12, 1.46], [0.68, 1.08]],
    pillars: [-0.55], lightY: 0.8,
  },
  wagon: {
    length: 4.7, width: 1.82, axles: [-1.45, 1.42], wheelR: 0.34, sill: 0.3,
    top: [[-2.35, 0.62], [-2.33, 1.05], [-2.2, 1.46], [-1.95, 1.5], [0.35, 1.5], [1.0, 1.06], [2.15, 0.9], [2.35, 0.62]],
    glass: [[-2.2, 1.1], [-2.0, 1.44], [0.32, 1.44], [0.92, 1.08]],
    pillars: [-0.25, -1.3], lightY: 0.82,
  },
  van: {
    length: 5.0, width: 1.95, axles: [-1.6, 1.55], wheelR: 0.36, sill: 0.34,
    top: [[-2.5, 0.62], [-2.48, 1.95], [-2.3, 2.05], [1.15, 2.05], [1.85, 1.2], [2.35, 1.0], [2.5, 0.65]],
    glass: [[0.55, 1.2], [0.55, 1.88], [1.12, 1.9], [1.8, 1.22]],
    pillars: [], lightY: 0.95,
  },
  pickup: {
    length: 5.1, width: 1.88, axles: [-1.6, 1.6], wheelR: 0.38, sill: 0.4,
    top: [[-2.55, 0.68], [-2.53, 0.8], [-0.6, 0.8], [-0.55, 1.75], [0.65, 1.78], [1.2, 1.2], [2.35, 1.08], [2.55, 0.7]],
    glass: [[-0.42, 1.2], [-0.4, 1.68], [0.62, 1.7], [1.12, 1.22]],
    pillars: [], lightY: 0.9, bed: [-2.55, -0.58, 0.8],
  },
};

/**
 * The car as a few solid blocks you can stand on: one per stretch of the
 * silhouette (bonnet, windscreen, roof, boot), each as high as its highest
 * point. Local z along the car (front +), heights above the ground.
 */
export function carSolidSections(body: CarBody): { halfWidth: number; sections: [number, number, number][] } {
  const sp = SPECS[body];
  const pts = sp.top;
  const sections: [number, number, number][] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [z0, y0] = pts[i]!, [z1, y1] = pts[i + 1]!;
    if (z1 - z0 < 0.05) continue;
    sections.push([z0, z1, Math.max(y0, y1)]);
  }
  return { halfWidth: sp.width / 2, sections };
}

/** A closed outline with its corners rounded (radius r, clamped to half of each edge). */
function roundedShape(pts: P[], r: number): THREE.Shape {
  const s = new THREE.Shape();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n]!, cur = pts[i]!, next = pts[(i + 1) % n]!;
    const d1 = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]), d2 = Math.hypot(next[0] - cur[0], next[1] - cur[1]);
    const k1 = Math.min(r, d1 / 2) / (d1 || 1), k2 = Math.min(r, d2 / 2) / (d2 || 1);
    const a: P = [cur[0] + (prev[0] - cur[0]) * k1, cur[1] + (prev[1] - cur[1]) * k1];
    const b: P = [cur[0] + (next[0] - cur[0]) * k2, cur[1] + (next[1] - cur[1]) * k2];
    if (i === 0) s.moveTo(a[0], a[1]);
    else s.lineTo(a[0], a[1]);
    s.quadraticCurveTo(cur[0], cur[1], b[0], b[1]);
  }
  s.closePath();
  return s;
}

/** Side silhouette: up the rear, over the top line, down the front, then back along the sill with an arch over each wheel. */
function bodyShape(b: BodySpec): THREE.Shape {
  const s = new THREE.Shape();
  const front = b.top[b.top.length - 1]![0], rear = b.top[0]![0];
  const pts: P[] = [[rear, b.sill], ...b.top, [front, b.sill]];
  const r = 0.22;
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i - 1 + pts.length) % pts.length]!, cur = pts[i]!, next = pts[(i + 1) % pts.length]!;
    const d1 = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]), d2 = Math.hypot(next[0] - cur[0], next[1] - cur[1]);
    const k1 = Math.min(r, d1 / 2) / (d1 || 1), k2 = Math.min(r, d2 / 2) / (d2 || 1);
    if (i === 0) s.moveTo(cur[0] + (prev[0] - cur[0]) * k1, cur[1] + (prev[1] - cur[1]) * k1);
    else s.lineTo(cur[0] + (prev[0] - cur[0]) * k1, cur[1] + (prev[1] - cur[1]) * k1);
    s.quadraticCurveTo(cur[0], cur[1], cur[0] + (next[0] - cur[0]) * k2, cur[1] + (next[1] - cur[1]) * k2);
  }
  // along the sill from the front to the rear, over the front then the rear wheel
  const archR = b.wheelR + 0.07;
  for (const z of [b.axles[1], b.axles[0]]) {
    s.lineTo(z + archR, b.sill);
    s.absarc(z, b.sill, archR, 0, Math.PI, false);
  }
  s.closePath();
  return s;
}

/** Extrudes a side outline across the car (x), centred, with rounded edges. */
function extrude(shape: THREE.Shape, width: number, bevel: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 10 });
  // the shape's x is along the car: turn it so that x → z and the extrusion runs across
  g.rotateY(-Math.PI / 2);
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  g.translate(-(bb.min.x + bb.max.x) / 2, 0, 0);
  return g;
}

/** Glass outline: the side windows plus a sliver that pokes out of the screen and rear window. */
function glassShape(b: BodySpec): THREE.Shape {
  return roundedShape(b.glass, 0.08);
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Normals of degenerate triangles come out NaN; NaN pixels black out the frame through bloom. */
function clean(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  const n = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (n) for (let i = 0; i < n.count; i++) if (!Number.isFinite(n.getX(i) + n.getY(i) + n.getZ(i))) n.setXYZ(i, 0, 1, 0);
  return g;
}
const merge = (gs: THREE.BufferGeometry[]) => clean(mergeGeometries(gs.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => (g.deleteAttribute('uv'), g)))!);

export interface CarGeometry {
  paint: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  chrome: THREE.BufferGeometry;
  headlights: THREE.BufferGeometry;
  taillights: THREE.BufferGeometry;
  /** One wheel (tyre + rim) centred on its axle, for spinning; and all four merged for instancing. */
  tyre: THREE.BufferGeometry;
  rim: THREE.BufferGeometry;
  wheels: { tyres: THREE.BufferGeometry; rims: THREE.BufferGeometry };
  /** Wheel positions [x, y, z] (front pair first). */
  wheelAt: [number, number, number][];
  wheelR: number;
  length: number;
}

const cache = new Map<CarBody, CarGeometry>();

export function carGeometry(body: CarBody): CarGeometry {
  const hit = cache.get(body);
  if (hit) return hit;
  const b = SPECS[body];
  const W = b.width, L = b.length;
  const paint: THREE.BufferGeometry[] = [extrude(bodyShape(b), W, 0.09)];
  // pillars between the side windows, in the paint colour
  for (const z of b.pillars) paint.push(box(W + 0.03, 0.4, 0.09, 0, (b.glass[1]![1] + b.glass[0]![1]) / 2 + 0.08, z));
  const glass = extrude(glassShape(b), W + 0.02, 0.0);
  // windscreen and rear window: thin panes along the sloping glass edges, just proud of the paint
  const pane = (a: P, c: P, out: P) => {
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const ol = Math.hypot(out[0], out[1]) || 1;
    const g = new THREE.BoxGeometry(W - 0.26, 0.02, len);
    g.rotateX(-Math.atan2(c[1] - a[1], c[0] - a[0]));
    g.translate(0, (a[1] + c[1]) / 2 + (out[1] / ol) * 0.17, (a[0] + c[0]) / 2 + (out[0] / ol) * 0.17);
    return g;
  };
  const gl = b.glass, n = gl.length;
  const panes: THREE.BufferGeometry[] = [];
  { const a = gl[n - 1]!, c = gl[n - 2]!; panes.push(pane(a, c, [c[1] - a[1], -(c[0] - a[0])])); }
  if (body !== 'van') { const a = gl[0]!, c = gl[1]!; panes.push(pane(a, c, [-(c[1] - a[1]), c[0] - a[0]])); }
  const trim: THREE.BufferGeometry[] = [
    box(W + 0.04, 0.22, 0.22, 0, b.sill + 0.15, L / 2 - 0.04), // front bumper
    box(W + 0.04, 0.22, 0.22, 0, b.sill + 0.15, -L / 2 + 0.04), // rear bumper
    box(W * 0.5, 0.16, 0.04, 0, b.lightY - 0.02, L / 2 + 0.06), // grille
    box(0.035, 0.07, 0.2, W / 2 + 0.03, b.glass[0]![1] + 0.02, b.glass[b.glass.length - 1]![0] - 0.05), // mirrors
    box(0.035, 0.07, 0.2, -W / 2 - 0.03, b.glass[0]![1] + 0.02, b.glass[b.glass.length - 1]![0] - 0.05),
  ];
  if (b.bed) {
    const [z0, z1, fy] = b.bed;
    // the open load bed: low deck in the silhouette, side walls and tailgate in paint, a dark ribbed floor
    const len = z1 - z0, mid = (z0 + z1) / 2, wallH = 0.34;
    paint.push(box(0.08, wallH, len, W / 2 - 0.05, fy + wallH / 2, mid), box(0.08, wallH, len, -W / 2 + 0.05, fy + wallH / 2, mid));
    paint.push(box(W - 0.02, wallH, 0.08, 0, fy + wallH / 2, z0 + 0.05));
    trim.push(box(W - 0.2, 0.02, len - 0.12, 0, fy + 0.1, mid));
    for (let k = -2; k <= 2; k++) trim.push(box(0.04, 0.03, len - 0.14, k * (W - 0.3) / 5, fy + 0.12, mid));
  }
  const chrome: THREE.BufferGeometry[] = [
    box(0.03, 0.03, 0.14, W / 2 + 0.01, b.glass[0]![1] - 0.14, (b.glass[0]![0] + b.glass[b.glass.length - 1]![0]) / 2 + 0.3), // door handles
    box(0.03, 0.03, 0.14, -W / 2 - 0.01, b.glass[0]![1] - 0.14, (b.glass[0]![0] + b.glass[b.glass.length - 1]![0]) / 2 + 0.3),
    box(W * 0.52, 0.02, 0.05, 0, b.lightY + 0.07, L / 2 + 0.07), // grille trim
  ];
  const headlights = merge([box(0.36, 0.13, 0.06, W / 2 - 0.3, b.lightY, L / 2 + 0.02), box(0.36, 0.13, 0.06, -W / 2 + 0.3, b.lightY, L / 2 + 0.02)]);
  const taillights = merge([box(0.3, 0.14, 0.06, W / 2 - 0.25, b.lightY + 0.04, -L / 2 - 0.02), box(0.3, 0.14, 0.06, -W / 2 + 0.25, b.lightY + 0.04, -L / 2 - 0.02)]);
  const r = b.wheelR;
  const tyre = clean(new THREE.CylinderGeometry(r, r, 0.24, 18).rotateZ(Math.PI / 2));
  const rim = clean(
    mergeGeometries([
      new THREE.CylinderGeometry(r * 0.62, r * 0.62, 0.25, 14).rotateZ(Math.PI / 2),
      ...[0, 1, 2, 3, 4].map((k) => new THREE.BoxGeometry(0.255, r * 1.1, 0.05).rotateX((k * Math.PI * 2) / 5)),
    ].map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => (g.deleteAttribute('uv'), g)))!,
  );
  const wx = W / 2 - 0.12;
  const wheelAt: [number, number, number][] = [
    [wx, r, b.axles[1]], [-wx, r, b.axles[1]], [wx, r, b.axles[0]], [-wx, r, b.axles[0]],
  ];
  const at = (g: THREE.BufferGeometry) => merge(wheelAt.map(([x, y, z]) => g.clone().translate(x, y, z)));
  const geo: CarGeometry = {
    paint: merge(paint),
    glass: merge([glass, ...panes]),
    trim: merge(trim),
    chrome: merge(chrome),
    headlights,
    taillights,
    tyre,
    rim,
    wheels: { tyres: at(tyre), rims: at(rim) },
    wheelAt,
    wheelR: r,
    length: L,
  };
  cache.set(body, geo);
  return geo;
}

// ---------------------------------------------------------------- materials

/** Car paint: metallic flake under a glossy clear coat that mirrors the sky. */
export function paintMaterial(color?: string): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({ color: color ?? '#ffffff', metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.8 });
}
let shared: { glass: THREE.Material; trim: THREE.Material; chrome: THREE.Material; tyre: THREE.Material; tail: THREE.MeshStandardMaterial } | null = null;
export function carMaterials() {
  if (!shared)
    shared = {
      glass: new THREE.MeshPhysicalMaterial({ color: '#16212c', metalness: 0.3, roughness: 0.04, clearcoat: 1, envMapIntensity: 2.4 }),
      trim: new THREE.MeshStandardMaterial({ color: '#16181b', roughness: 0.65 }),
      chrome: new THREE.MeshStandardMaterial({ color: '#e6e9ee', metalness: 1, roughness: 0.12, envMapIntensity: 2 }),
      tyre: new THREE.MeshStandardMaterial({ color: '#121314', roughness: 0.92 }),
      tail: new THREE.MeshStandardMaterial({ color: '#8a1010', emissive: '#ff1a1a', emissiveIntensity: 0.25 }),
    };
  return shared;
}
