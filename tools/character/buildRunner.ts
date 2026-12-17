/**
 * Builds the player character, public/models/kerava-runner.glb, from
 * MakeHuman's CC0 data (see README.md here for where the data comes from).
 *
 *  1. The MakeHuman base mesh, shaped with its macro targets into a young,
 *     athletic man.
 *  2. Clothes, shoes, hair, eyes, eyebrows and eyelashes fitted onto it the
 *     way MakeHuman does it (three reference vertices plus a scaled offset).
 *  3. MakeHuman's 163-bone skin weights folded into the game's 18-bone rig
 *     (game/animation/rig.ts): fingers into the hand, face into the head,
 *     the twist bones into their limb.
 *  4. The body re-posed and fitted onto the rig: every limb turned and
 *     stretched so its joints land on the game's rest joints, arms down
 *     from MakeHuman's A pose. The rest pose then matches the procedural
 *     humanoid exactly, so the same animation drives it.
 *
 * Usage: npx vite-node tools/character/buildRunner.ts <ara3d-data>/assets <makehuman>/data/targets/macrodetails
 * (run prepTextures.py first).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { BONE_NAMES, BONE_PARENT, REST_JOINTS, type BoneName } from '../../src/game/animation/rig';
import { writeGlb, type GlbMaterial, type GlbPrimitive } from './glbWriter';

const [ASSETS, TARGETS] = process.argv.slice(2);
if (!ASSETS || !TARGETS) throw new Error('usage: buildRunner.ts <ara3d-data assets> <macrodetails targets>');
const HERE = path.dirname(new URL(import.meta.url).pathname);
const TEX = path.join(HERE, '.build');
const OUT = path.join(HERE, '../../public/models/kerava-runner.glb');

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => mul(a, 1 / (len(a) || 1));

// ---------------------------------------------------------------- packs
interface Pack {
  meta: Record<string, unknown>;
  [k: string]: unknown;
}
function loadPack(file: string): Pack {
  const b = zlib.gunzipSync(fs.readFileSync(file));
  const n = b.readUInt32LE(4);
  const j = JSON.parse(b.subarray(8, 8 + n).toString()) as { meta: Record<string, unknown>; arrays: { name: string; type: string; offset: number; length: number }[] };
  const base = 8 + n;
  const T = { Uint32Array, Float32Array, Uint8Array } as const;
  const out: Pack = { meta: j.meta };
  for (const a of j.arrays) {
    const C = T[a.type as keyof typeof T];
    const start = b.byteOffset + base + a.offset;
    out[a.name] = new C(b.buffer.slice(start, start + a.length * C.BYTES_PER_ELEMENT));
  }
  return out;
}
const arr = <T,>(p: Pack, k: string) => p[k] as T;

// ---------------------------------------------------------------- body shape
const base = loadPack(path.join(ASSETS, 'base.pack'));
const P = Float64Array.from(arr<Float32Array>(base, 'positions'));
const NV = P.length / 3;
const BODY_VERTS = 13380;
function applyTarget(file: string, w: number) {
  for (const line of fs.readFileSync(path.join(TARGETS, file), 'utf8').split('\n')) {
    if (!line || line[0] === '#') continue;
    const [i, x, y, z] = line.trim().split(/\s+/).map(Number) as [number, number, number, number];
    P[i * 3] += x * w;
    P[i * 3 + 1] += y * w;
    P[i * 3 + 2] += z * w;
  }
}
// young man, between average and maximum muscle, average weight
applyTarget('universal-male-young-averagemuscle-averageweight.target', 0.5);
applyTarget('universal-male-young-maxmuscle-averageweight.target', 0.5);
applyTarget('caucasian-male-young.target', 1);
const at = (i: number): V3 => [P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!];

const joints = base.meta.joints as Record<string, number[]>;
const joint = (name: string): V3 => {
  const v = joints[`${name}____head`]!;
  let s: V3 = [0, 0, 0];
  for (const i of v) s = add(s, at(i));
  return mul(s, 1 / v.length);
};

// MakeHuman units (dm, origin mid-body) to game metres: feet on y = 0, head joint at the rig's height
let minY = Infinity;
for (let i = 0; i < BODY_VERTS; i++) minY = Math.min(minY, P[i * 3 + 1]!);
const S = REST_JOINTS.head[1] / (joint('head')[1] - minY);
const zc = (joint('upperleg01.L')[2] + joint('upperleg01.R')[2]) / 2;
const toGame = (v: V3): V3 => [v[0] * S, (v[1] - minY) * S, (v[2] - zc) * S];

// ---------------------------------------------------------------- weights: 163 bones into 18
const mhBones = (base.meta.bones as { name: string }[]).map((b) => b.name);
function ourBone(mh: string): [BoneName, number][] {
  const side = mh.endsWith('.L') ? 'L' : mh.endsWith('.R') ? 'R' : '';
  const n = mh.replace(/\.(L|R)$/, '');
  const s = <T extends string>(b: T) => `${b}${side}` as BoneName;
  if (n === 'root' || n === 'spine05' || n === 'pelvis') return [['hips', 1]];
  if (n === 'spine04' || n === 'spine03') return [['spine', 1]];
  if (n === 'spine02' || n === 'spine01' || n === 'breast' || n === 'clavicle') return [['chest', 1]];
  if (n.startsWith('neck')) return [['neck', 1]];
  // the deltoid follows the arm half way
  if (n === 'shoulder01') return [['chest', 0.5], [s('upperArm'), 0.5]];
  if (n.startsWith('upperarm')) return [[s('upperArm'), 1]];
  if (n.startsWith('lowerarm')) return [[s('forearm'), 1]];
  if (n === 'wrist' || n.startsWith('metacarpal') || n.startsWith('finger')) return [[s('hand'), 1]];
  if (n.startsWith('upperleg')) return [[s('thigh'), 1]];
  if (n.startsWith('lowerleg')) return [[s('shin'), 1]];
  if (n === 'foot' || n.startsWith('toe')) return [[s('foot'), 1]];
  return [['head', 1]]; // head, jaw, eyes, tongue and the face muscles
}
const BI = Object.fromEntries(BONE_NAMES.map((n, i) => [n, i])) as Record<BoneName, number>;
const mapTo = mhBones.map((n) => ourBone(n).map(([b, w]) => [BI[b], w] as [number, number]));
const wOff = arr<Uint32Array>(base, 'wOff'), wBone = arr<Uint8Array>(base, 'wBone'), wVal = arr<Float32Array>(base, 'wVal');
/** Per base vertex: weights over the game's bones (dense, 18 floats). */
const W = new Float64Array(NV * BONE_NAMES.length);
for (let v = 0; v < NV; v++) {
  let tot = 0;
  for (let k = wOff[v]!; k < wOff[v + 1]!; k++) {
    for (const [b, f] of mapTo[wBone[k]!]!) W[v * BONE_NAMES.length + b] += wVal[k]! * f;
    tot += wVal[k]!;
  }
  // MakeHuman's weights don't always sum to one (the helper meshes the clothes hang on)
  let sum = 0;
  for (let b = 0; b < BONE_NAMES.length; b++) sum += W[v * BONE_NAMES.length + b]!;
  if (tot <= 0 || sum <= 0) W[v * BONE_NAMES.length + BI.hips] = 1;
  else for (let b = 0; b < BONE_NAMES.length; b++) W[v * BONE_NAMES.length + b]! /= sum;
}

// ---------------------------------------------------------------- re-pose onto the rig
interface BoneFit {
  /** World point the bone turns about before (MakeHuman, game units) and after (rig). */
  a: V3;
  A: V3;
  /** Rotation (3x3, rows) and stretch along the bone. */
  R: number[];
  d: V3;
  k: number;
}
const R3 = (from: V3, to: V3): number[] => {
  // minimal rotation taking unit `from` to unit `to` (Rodrigues)
  const f = norm(from), t = norm(to);
  const v = cross(f, t), c = dot(f, t);
  if (c < -0.9999) return [-1, 0, 0, 0, -1, 0, 0, 0, 1];
  const k = 1 / (1 + c);
  return [
    v[0] * v[0] * k + c, v[0] * v[1] * k - v[2], v[0] * v[2] * k + v[1],
    v[1] * v[0] * k + v[2], v[1] * v[1] * k + c, v[1] * v[2] * k - v[0],
    v[2] * v[0] * k - v[1], v[2] * v[1] * k + v[0], v[2] * v[2] * k + c,
  ];
};
const rot = (R: number[], u: V3): V3 => [R[0]! * u[0] + R[1]! * u[1] + R[2]! * u[2], R[3]! * u[0] + R[4]! * u[1] + R[5]! * u[2], R[6]! * u[0] + R[7]! * u[1] + R[8]! * u[2]];
const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const rest = (b: BoneName): V3 => [...REST_JOINTS[b]] as V3;
const mj = (n: string) => toGame(joint(n));

function limb(from: V3, to: V3, A: V3, B: V3): BoneFit {
  const d = sub(to, from);
  return { a: from, A, R: R3(d, sub(B, A)), d: norm(d), k: len(sub(B, A)) / len(d) };
}
const fits = {} as Record<BoneName, BoneFit>;
const shift = (a: V3, A: V3): BoneFit => ({ a, A, R: ID, d: [0, 1, 0], k: 1 });
const thighMid = mul(add(mj('upperleg01.L'), mj('upperleg01.R')), 0.5);
fits.root = shift(thighMid, mul(add(rest('thighL'), rest('thighR')), 0.5));
fits.hips = fits.root;
fits.spine = shift(mj('spine03'), rest('spine'));
fits.chest = shift(mj('spine01'), rest('chest'));
fits.neck = shift(mj('neck01'), rest('neck'));
fits.head = shift(mj('head'), rest('head'));
for (const s of ['L', 'R'] as const) {
  const sx = s === 'L' ? 1 : -1;
  const ua = `upperArm${s}` as const, fa = `forearm${s}` as const, ha = `hand${s}` as const;
  fits[ua] = limb(mj(`upperarm01.${s}`), mj(`lowerarm01.${s}`), rest(ua), rest(fa));
  fits[fa] = limb(mj(`lowerarm01.${s}`), mj(`wrist.${s}`), rest(fa), rest(ha));
  // the hand hangs straight on from the forearm, fingers down, palm to the thigh
  const handLen = len(sub(mj(`finger3-1.${s}`), mj(`wrist.${s}`)));
  const fdir = norm(sub(rest(ha), rest(fa)));
  fits[ha] = limb(mj(`wrist.${s}`), mj(`finger3-1.${s}`), rest(ha), add(rest(ha), mul(norm(add(fdir, [0.02 * sx, 0, 0.04])), handLen)));
  const th = `thigh${s}` as const, sh = `shin${s}` as const, ft = `foot${s}` as const;
  fits[th] = limb(mj(`upperleg01.${s}`), mj(`lowerleg01.${s}`), rest(th), rest(sh));
  fits[sh] = limb(mj(`lowerleg01.${s}`), mj(`foot.${s}`), rest(sh), rest(ft));
  // the foot keeps its length and pitch, toes straight ahead instead of splayed
  const toe = sub(mj(`toe3-1.${s}`), mj(`foot.${s}`));
  fits[ft] = limb(mj(`foot.${s}`), mj(`toe3-1.${s}`), rest(ft), add(rest(ft), mul(norm([toe[0] * 0.25, toe[1], toe[2]]), len(toe))));
}
function apply(f: BoneFit, v: V3): V3 {
  const u = sub(v, f.a);
  const t = dot(u, f.d);
  return add(f.A, rot(f.R, add(u, mul(f.d, t * (f.k - 1)))));
}
function repose(v: V3, w: ArrayLike<number>): V3 {
  let o: V3 = [0, 0, 0];
  for (let b = 0; b < BONE_NAMES.length; b++) if (w[b]! > 0) o = add(o, mul(apply(fits[BONE_NAMES[b]!], v), w[b]!));
  return o;
}

// ---------------------------------------------------------------- geometry
interface Part {
  name: string;
  /** Per vertex: game-space position before re-posing, and dense bone weights. */
  pos: V3[];
  w: Float64Array[];
  /** Quad faces: vertex and uv indices. */
  faces: { v: number[]; t: number[] }[];
  uvs: Float32Array;
  material: number;
}
const NB = BONE_NAMES.length;
const weightsOf = (i: number) => W.subarray(i * NB, i * NB + NB);

function bodyPart(deleted: Set<number>, material: number): Part {
  const fv = arr<Uint32Array>(base, 'faceVerts'), ft = arr<Uint32Array>(base, 'faceUVs');
  const faces: Part['faces'] = [];
  for (let f = 0; f < fv.length / 4; f++) {
    const v = Array.from(fv.subarray(f * 4, f * 4 + 4));
    if (v.some((i) => deleted.has(i))) continue;
    faces.push({ v, t: Array.from(ft.subarray(f * 4, f * 4 + 4)) });
  }
  const pos: V3[] = [], w: Float64Array[] = [];
  for (let i = 0; i < BODY_VERTS; i++) {
    pos.push(toGame(at(i)));
    w.push(weightsOf(i));
  }
  return { name: 'body', pos, w, faces, uvs: arr<Float32Array>(base, 'uvs'), material };
}

function proxyPart(file: string, material: number): { part: Part; deleted: Uint32Array } {
  const p = loadPack(path.join(ASSETS, 'proxies', file));
  const refs = arr<Uint32Array>(p, 'refs'), wts = arr<Float32Array>(p, 'weights'), offs = arr<Float32Array>(p, 'offsets');
  const scale = (p.meta.scale as [number, number, number][]).map(([a, b, d], axis) => Math.abs(at(a)[axis]! - at(b)[axis]!) / d);
  const n = refs.length / 3;
  const pos: V3[] = [], w: Float64Array[] = [];
  for (let i = 0; i < n; i++) {
    let v: V3 = [offs[i * 3]! * scale[0]!, offs[i * 3 + 1]! * scale[1]!, offs[i * 3 + 2]! * scale[2]!];
    const ww = new Float64Array(NB);
    for (let k = 0; k < 3; k++) {
      const r = refs[i * 3 + k]!, f = wts[i * 3 + k]!;
      v = add(v, mul(at(r), f));
      const rw = weightsOf(r);
      for (let b = 0; b < NB; b++) ww[b] += rw[b]! * f;
    }
    pos.push(toGame(v));
    w.push(ww);
  }
  const sizes = arr<Uint8Array>(p, 'faceSizes'), fv = arr<Uint32Array>(p, 'faceVerts'), ft = arr<Uint32Array>(p, 'faceUVs');
  const faces: Part['faces'] = [];
  for (let f = 0, o = 0; f < sizes.length; o += sizes[f]!, f++) faces.push({ v: Array.from(fv.subarray(o, o + sizes[f]!)), t: Array.from(ft.subarray(o, o + sizes[f]!)) });
  return { part: { name: file.replace('.pack', ''), pos, w, faces, uvs: arr<Float32Array>(p, 'uvs'), material }, deleted: arr<Uint32Array>(p, 'deleteVerts') };
}

/** Re-posed, triangulated, split at uv seams, smooth normals, top-4 weights. */
function primitive(part: Part): GlbPrimitive {
  const posed = part.pos.map((v, i) => repose(v, part.w[i]!));
  // smooth normals over positions (seams stay smooth)
  const nrm = posed.map((): V3 => [0, 0, 0]);
  const tris: [number, number][][] = [];
  for (const f of part.faces) {
    const c = f.v.map((v, k) => [v, f.t[k]!] as [number, number]);
    for (let k = 1; k + 1 < c.length; k++) tris.push([c[0]!, c[k]!, c[k + 1]!]);
  }
  for (const t of tris) {
    const [a, b, c] = t.map(([v]) => posed[v]!) as [V3, V3, V3];
    const n = cross(sub(b, a), sub(c, a));
    for (const [v] of t) nrm[v] = add(nrm[v]!, n);
  }
  const key = new Map<string, number>();
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], joints: number[] = [], weights: number[] = [], indices: number[] = [];
  for (const t of tris)
    for (const [v, u] of t) {
      const k = `${v}/${u}`;
      let id = key.get(k);
      if (id === undefined) {
        id = positions.length / 3;
        key.set(k, id);
        positions.push(...posed[v]!);
        normals.push(...norm(nrm[v]!));
        uvs.push(part.uvs[u * 2]!, 1 - part.uvs[u * 2 + 1]!);
        const ws = Array.from(part.w[v]!, (x, b) => [b, x] as [number, number]).filter(([, x]) => x > 0).sort((p, q) => q[1] - p[1]).slice(0, 4);
        const tot = ws.reduce((s, [, x]) => s + x, 0) || 1;
        for (let j = 0; j < 4; j++) {
          joints.push(ws[j]?.[0] ?? 0);
          weights.push((ws[j]?.[1] ?? 0) / tot);
        }
      }
      indices.push(id);
    }
  return {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    uvs: Float32Array.from(uvs),
    joints: Uint8Array.from(joints),
    weights: Float32Array.from(weights),
    indices: Uint32Array.from(indices),
    material: part.material,
  };
}

// ---------------------------------------------------------------- assemble
const image = (f: string) => ({ data: new Uint8Array(fs.readFileSync(path.join(TEX, f))), mime: (f.endsWith('.png') ? 'image/png' : 'image/jpeg') as 'image/png' | 'image/jpeg' });
const images = ['skin.jpg', 'outfit.jpg', 'outfit_normal.jpg', 'shoes.jpg', 'hair.png', 'eyes.png', 'eyebrows.png', 'eyelashes.png'].map(image);
const materials: GlbMaterial[] = [
  { name: 'skin', baseColorImage: 0, roughness: 0.55, metalness: 0, alpha: 'OPAQUE' },
  { name: 'outfit', baseColorImage: 1, normalImage: 2, roughness: 0.85, metalness: 0, alpha: 'OPAQUE' },
  { name: 'shoes', baseColorImage: 3, roughness: 0.55, metalness: 0, alpha: 'OPAQUE' },
  { name: 'hair', baseColorImage: 4, roughness: 0.65, metalness: 0, alpha: 'MASK', alphaCutoff: 0.4, doubleSided: true },
  { name: 'eyes', baseColorImage: 5, roughness: 0.3, metalness: 0, alpha: 'OPAQUE' },
  { name: 'eyebrows', baseColorImage: 6, roughness: 0.8, metalness: 0, alpha: 'MASK', alphaCutoff: 0.35, doubleSided: true },
  { name: 'eyelashes', baseColorImage: 7, roughness: 0.8, metalness: 0, alpha: 'MASK', alphaCutoff: 0.35, doubleSided: true },
];
const outfit = proxyPart('outfit_male_casualsuit02.pack', 1);
const shoes = proxyPart('shoes_shoes02.pack', 2);
const deleted = new Set<number>([...outfit.deleted, ...shoes.deleted]);
const parts: Part[] = [
  bodyPart(deleted, 0),
  outfit.part,
  shoes.part,
  proxyPart('hair_short02.pack', 3).part,
  eyesWithoutCornea(),
  proxyPart('eyebrows_eyebrow001.pack', 5).part,
  proxyPart('eyelashes_eyelashes01.pack', 6).part,
];
/** The eyeballs; the cornea shell (textured from the plain corner of the eye texture) is left out. */
function eyesWithoutCornea(): Part {
  const e = proxyPart('eyes_high-poly.pack', 4).part;
  e.faces = e.faces.filter((f) => {
    const u = f.t.reduce((s, t) => s + e.uvs[t * 2]!, 0) / f.t.length, v = f.t.reduce((s, t) => s + e.uvs[t * 2 + 1]!, 0) / f.t.length;
    return !(u > 0.82 && v < 0.18);
  });
  return e;
}
const bones = BONE_NAMES.map((n) => {
  const p = BONE_PARENT[n];
  const world = rest(n);
  return { name: n, parent: p ? BI[p] : -1, translation: p ? sub(world, rest(p)) : world, world };
});
const prims = parts.map(primitive);
const glb = writeGlb({
  name: 'KeravaRunner',
  bones,
  meshes: parts.map((p, i) => ({ name: p.name, primitives: [prims[i]!] })),
  materials,
  images,
  extras: { source: 'MakeHuman CC0 assets, see public/models/kerava-runner.LICENSE.txt' },
});
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, glb);
let tris = 0;
for (const p of prims) tris += p.indices.length / 3;
console.log(`wrote ${OUT}: ${(glb.length / 1e6).toFixed(2)} MB, ${tris} triangles, ${prims.reduce((s, p) => s + p.positions.length / 3, 0)} vertices, scale ${S.toFixed(4)}`);
