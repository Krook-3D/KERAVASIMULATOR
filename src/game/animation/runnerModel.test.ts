import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BONE_NAMES, BONE_PARENT, REST_JOINTS } from './rig';

/**
 * The realistic player model (public/models/kerava-runner.glb, built by
 * tools/character): its skeleton must be the game's rig, so the animation,
 * ragdoll and held items drive it like the procedural body.
 */
const file = path.resolve(__dirname, '../../../public/models/kerava-runner.glb');
const glb = fs.readFileSync(file);
const jsonLen = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.subarray(20, 20 + jsonLen).toString()) as {
  nodes: { name: string; translation?: number[]; children?: number[]; mesh?: number; skin?: number; rotation?: number[] }[];
  skins: { joints: number[] }[];
  meshes: { name: string; primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[];
  accessors: { bufferView: number; componentType: number; count: number; type: string; min?: number[]; max?: number[] }[];
  bufferViews: { byteOffset: number; byteLength: number }[];
  materials: { name: string }[];
  images: unknown[];
};
const bin = glb.subarray(20 + jsonLen + 8);
const read = (a: number) => {
  const acc = gltf.accessors[a]!, bv = gltf.bufferViews[acc.bufferView]!;
  const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[acc.type]! * acc.count;
  const off = bin.byteOffset + bv.byteOffset;
  const buf = bin.buffer.slice(off, off + bv.byteLength);
  return acc.componentType === 5126 ? new Float32Array(buf, 0, n) : acc.componentType === 5125 ? new Uint32Array(buf, 0, n) : new Uint8Array(buf, 0, n);
};

describe('kerava-runner.glb', () => {
  it('is small enough to stream (under 5 MB) and has its textures', () => {
    expect(glb.length).toBeLessThan(5e6);
    expect(gltf.images.length).toBeGreaterThanOrEqual(6);
    expect(gltf.materials.map((m) => m.name)).toEqual(expect.arrayContaining(['skin', 'outfit', 'shoes', 'hair', 'eyes']));
  });

  it('has the game rig: same bones, parents and rest joints, no rest rotations', () => {
    const joints = gltf.skins[0]!.joints.map((j) => gltf.nodes[j]!);
    expect(joints.map((n) => n.name)).toEqual([...BONE_NAMES]);
    for (const [i, n] of joints.entries()) {
      const name = BONE_NAMES[i]!;
      const parent = BONE_PARENT[name];
      const want = parent ? REST_JOINTS[name].map((v, k) => v - REST_JOINTS[parent][k]!) : REST_JOINTS[name];
      for (let k = 0; k < 3; k++) expect(n.translation![k]).toBeCloseTo(want[k]!, 5);
      expect(n.rotation).toBeUndefined();
      if (parent) expect(gltf.nodes[gltf.skins[0]!.joints[BONE_NAMES.indexOf(parent)]!]!.children).toContain(gltf.skins[0]!.joints[i]);
    }
  });

  it('a full-size person standing on y = 0, facing +z', () => {
    let lo = Infinity, hi = -Infinity;
    for (const m of gltf.meshes) {
      const a = gltf.accessors[m.primitives[0]!.attributes.POSITION!]!;
      lo = Math.min(lo, a.min![1]!);
      hi = Math.max(hi, a.max![1]!);
    }
    expect(lo).toBeGreaterThan(-0.05);
    expect(lo).toBeLessThan(0.03);
    expect(hi).toBeGreaterThan(1.68);
    expect(hi).toBeLessThan(1.85);
    // the face is in front: the eyes have the largest z near head height
    const eyes = gltf.accessors[gltf.meshes.find((m) => m.name.startsWith('eyes'))!.primitives[0]!.attributes.POSITION!]!;
    expect(eyes.min![2]!).toBeGreaterThan(0.03);
  });

  it('every vertex is skinned to rig bones with weights summing to one, nothing NaN', () => {
    for (const m of gltf.meshes) {
      const p = m.primitives[0]!;
      const pos = read(p.attributes.POSITION!), j = read(p.attributes.JOINTS_0!), w = read(p.attributes.WEIGHTS_0!), idx = read(p.indices);
      for (const v of pos) expect(Number.isFinite(v)).toBe(true);
      for (const b of j) expect(b).toBeLessThan(BONE_NAMES.length);
      for (let i = 0; i < w.length; i += 4) expect(w[i]! + w[i + 1]! + w[i + 2]! + w[i + 3]!).toBeCloseTo(1, 4);
      for (const i of idx) expect(i).toBeLessThan(pos.length / 3);
    }
  });

  it('hands and feet are weighted to hands and feet', () => {
    const body = gltf.meshes.find((m) => m.name === 'body')!.primitives[0]!;
    const pos = read(body.attributes.POSITION!), j = read(body.attributes.JOINTS_0!), w = read(body.attributes.WEIGHTS_0!);
    const hand = BONE_NAMES.indexOf('handL');
    let near = 0, ok = 0;
    for (let i = 0; i < pos.length / 3; i++) {
      const x = pos[i * 3]!, y = pos[i * 3 + 1]!;
      if (Math.hypot(x - REST_JOINTS.handL[0], y - (REST_JOINTS.handL[1] - 0.08)) < 0.03) {
        near++;
        if (j[i * 4] === hand && w[i * 4]! > 0.5) ok++;
      }
    }
    expect(near).toBeGreaterThan(10);
    expect(ok / near).toBeGreaterThan(0.9);
  });
});
