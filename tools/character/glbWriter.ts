/**
 * A small glTF 2.0 binary (GLB) writer: skinned meshes, PBR materials and
 * embedded images. Enough for the character pipeline, with no browser APIs
 * (three's GLTFExporter needs canvas and FileReader).
 */
type Json = Record<string, unknown>;

export interface GlbPrimitive {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  joints: Uint8Array;
  weights: Float32Array;
  indices: Uint32Array;
  material: number;
}

export interface GlbMaterial {
  name: string;
  baseColorImage?: number;
  normalImage?: number;
  color?: [number, number, number, number];
  roughness: number;
  metalness: number;
  alpha: 'OPAQUE' | 'MASK' | 'BLEND';
  alphaCutoff?: number;
  doubleSided?: boolean;
}

export interface GlbBone {
  name: string;
  parent: number;
  /** Rest position relative to the parent (no rest rotation: bone frames are world aligned). */
  translation: [number, number, number];
  /** Rest world position (for the inverse bind matrix). */
  world: [number, number, number];
}

export interface GlbInput {
  name: string;
  bones: GlbBone[];
  meshes: { name: string; primitives: GlbPrimitive[] }[];
  materials: GlbMaterial[];
  images: { data: Uint8Array; mime: 'image/jpeg' | 'image/png' }[];
  extras?: Json;
}

export function writeGlb(input: GlbInput): Uint8Array {
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  const bufferViews: Json[] = [];
  const accessors: Json[] = [];
  const view = (data: ArrayBufferView, target?: number) => {
    const pad = (4 - (byteLength % 4)) % 4;
    if (pad) {
      chunks.push(new Uint8Array(pad));
      byteLength += pad;
    }
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    chunks.push(bytes);
    bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
    byteLength += bytes.byteLength;
    return bufferViews.length - 1;
  };
  const accessor = (data: Float32Array | Uint32Array | Uint8Array, type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4', target?: number, minmax = false) => {
    const comp = data instanceof Float32Array ? 5126 : data instanceof Uint32Array ? 5125 : 5121;
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    const a: Json = { bufferView: view(data, target), componentType: comp, count: data.length / n, type };
    if (minmax) {
      const min = new Array(n).fill(Infinity), max = new Array(n).fill(-Infinity);
      for (let i = 0; i < data.length; i++) {
        const k = i % n;
        min[k] = Math.min(min[k], data[i]!);
        max[k] = Math.max(max[k], data[i]!);
      }
      a.min = min;
      a.max = max;
    }
    accessors.push(a);
    return accessors.length - 1;
  };

  // nodes: bones first (0..n-1), then one node per mesh, then the scene root
  const nodes: Json[] = input.bones.map((b) => ({ name: b.name, translation: b.translation, children: [] as number[] }));
  input.bones.forEach((b, i) => {
    if (b.parent >= 0) (nodes[b.parent]!.children as number[]).push(i);
  });
  for (const n of nodes) if (!(n.children as number[]).length) delete n.children;
  const ibm = new Float32Array(input.bones.length * 16);
  input.bones.forEach((b, i) => {
    const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -b.world[0], -b.world[1], -b.world[2], 1];
    ibm.set(m, i * 16);
  });
  const skin = { name: `${input.name}Skin`, joints: input.bones.map((_, i) => i), skeleton: 0, inverseBindMatrices: accessor(ibm, 'MAT4') };

  const meshes = input.meshes.map((m) => ({
    name: m.name,
    primitives: m.primitives.map((p) => ({
      attributes: {
        POSITION: accessor(p.positions, 'VEC3', 34962, true),
        NORMAL: accessor(p.normals, 'VEC3', 34962),
        TEXCOORD_0: accessor(p.uvs, 'VEC2', 34962),
        JOINTS_0: accessor(p.joints, 'VEC4', 34962),
        WEIGHTS_0: accessor(p.weights, 'VEC4', 34962),
      },
      indices: accessor(p.indices, 'SCALAR', 34963),
      material: p.material,
    })),
  }));
  const meshNodes = input.meshes.map((m, i) => {
    nodes.push({ name: m.name, mesh: i, skin: 0 });
    return nodes.length - 1;
  });
  nodes.push({ name: input.name, children: [0, ...meshNodes], ...(input.extras ? { extras: input.extras } : {}) });
  const rootNode = nodes.length - 1;

  const images = input.images.map((im) => ({ bufferView: view(im.data), mimeType: im.mime }));
  const textures = input.images.map((_, i) => ({ source: i, sampler: 0 }));
  const materials = input.materials.map((m) => ({
    name: m.name,
    pbrMetallicRoughness: {
      ...(m.baseColorImage !== undefined ? { baseColorTexture: { index: m.baseColorImage } } : {}),
      ...(m.color ? { baseColorFactor: m.color } : {}),
      roughnessFactor: m.roughness,
      metallicFactor: m.metalness,
    },
    ...(m.normalImage !== undefined ? { normalTexture: { index: m.normalImage } } : {}),
    alphaMode: m.alpha,
    ...(m.alpha === 'MASK' ? { alphaCutoff: m.alphaCutoff ?? 0.5 } : {}),
    doubleSided: !!m.doubleSided,
  }));

  const json = {
    asset: { version: '2.0', generator: 'kerava-parkour tools/character' },
    scene: 0,
    scenes: [{ nodes: [rootNode] }],
    nodes,
    meshes,
    skins: [skin],
    materials,
    textures,
    images,
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    accessors,
    bufferViews,
    buffers: [{ byteLength }],
  };
  const pad4 = (n: number) => (n + 3) & ~3;
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = pad4(jsonBytes.length), binLen = pad4(byteLength);
  const out = new Uint8Array(12 + 8 + jsonLen + 8 + binLen);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, out.length, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  out.fill(0x20, 20 + jsonBytes.length, 20 + jsonLen);
  dv.setUint32(20 + jsonLen, binLen, true);
  dv.setUint32(24 + jsonLen, 0x004e4942, true);
  let o = 28 + jsonLen;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return out;
}
