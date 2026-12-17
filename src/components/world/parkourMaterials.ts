import * as THREE from 'three';
import type { ObjMaterial } from '../../game/parkour/objects';

/**
 * Surface looks for the parkour objects: small tiling textures made here
 * (albedo shade, normal and roughness from one height field per material:
 * concrete pores and pour lines, brick courses, wood planks, container
 * corrugation, brushed steel), mapped in metres on every face of the
 * instanced boxes so a 15 m wall and a 1 m planter show the same grain.
 * Everything is generated once and shared; no image files.
 */
const N = 128;

/** Value noise on a torus (tiles), 0–1. */
function noise(seed: number) {
  const g = new Float32Array(N * N);
  let s = seed >>> 0;
  for (let i = 0; i < g.length; i++) {
    s = (s * 1664525 + 1013904223) >>> 0;
    g[i] = s / 4294967296;
  }
  return (x: number, y: number, f: number) => {
    // f cells across the tile
    const cx = (x / N) * f, cy = (y / N) * f;
    const x0 = Math.floor(cx), y0 = Math.floor(cy), tx = cx - x0, ty = cy - y0;
    const at = (i: number, j: number) => g[(((j % f) + f) % f) * N + (((i % f) + f) % f)]!;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
    return a + (b - a) * sy;
  };
}

interface Field {
  /** Height 0–1, albedo shade multiplier, roughness 0–1, per texel. */
  h: Float32Array;
  shade: Float32Array;
  rough: Float32Array;
  /** Metres one tile covers. */
  tile: number;
  /** Normal strength. */
  bump: number;
}

function field(mat: ObjMaterial): Field {
  const h = new Float32Array(N * N), shade = new Float32Array(N * N), rough = new Float32Array(N * N);
  const n1 = noise(11), n2 = noise(23), n3 = noise(37);
  const fbm = (x: number, y: number) => n1(x, y, 4) * 0.5 + n2(x, y, 8) * 0.3 + n3(x, y, 16) * 0.2;
  let tile = 1, bump = 1;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x, u = x / N, v = y / N;
      const f = fbm(x, y);
      switch (mat) {
        case 'concrete':
        case 'granite': {
          // pores, a pour line, stains
          const pore = n3(x, y, 32) > 0.82 ? -0.5 : 0;
          const pour = Math.abs(v - 0.5) < 0.008 ? -0.6 : 0;
          h[i] = f * 0.6 + pore + pour;
          shade[i] = 0.86 + f * 0.22 - (n1(x, y, 2) > 0.7 ? 0.08 : 0) + (mat === 'granite' ? (n3(x, y, 32) - 0.5) * 0.25 : 0);
          rough[i] = 0.85 + f * 0.1;
          tile = mat === 'granite' ? 0.8 : 1.6;
          bump = 0.8;
          break;
        }
        case 'brick': {
          // 0.25 x 0.075 m bricks with 10 mm joints: 4 courses x 2 bricks per 0.3 m tile
          const row = Math.floor(v * 4), off = row % 2 ? 0.25 : 0;
          const bu = (u + off) * 2 % 1, bv = (v * 4) % 1;
          const joint = bu < 0.04 || bv < 0.12;
          const brick = Math.floor((u + off) * 2) + row * 7;
          h[i] = joint ? -0.6 : 0.2 + f * 0.25;
          shade[i] = joint ? 0.72 : 0.85 + ((brick * 37) % 11) / 40 + f * 0.1;
          rough[i] = joint ? 0.95 : 0.8;
          tile = 0.6;
          bump = 1.4;
          break;
        }
        case 'wood': {
          // planks 0.1 m wide with grain along them
          const pv = (v * 5) % 1;
          const gap = pv < 0.05;
          const grain = Math.sin(u * 60 + n1(x, y, 4) * 8 + Math.floor(v * 5) * 3) * 0.5 + 0.5;
          h[i] = gap ? -0.7 : grain * 0.15 + f * 0.1;
          shade[i] = gap ? 0.55 : 0.82 + grain * 0.14 + ((Math.floor(v * 5) * 13) % 7) / 50;
          rough[i] = 0.75 + grain * 0.1;
          tile = 0.5;
          bump = 1.2;
          break;
        }
        case 'container': {
          // trapezoid corrugation every 0.28 m, rust and dirt low down
          const c = (u * 4) % 1;
          const ridge = c < 0.35 ? 1 : c < 0.5 ? 1 - (c - 0.35) / 0.15 : c < 0.85 ? 0 : (c - 0.85) / 0.15;
          h[i] = ridge * 0.8 + f * 0.05;
          shade[i] = 0.9 + f * 0.12 - (n2(x, y, 8) > 0.75 ? 0.15 : 0);
          rough[i] = 0.55 + f * 0.25;
          tile = 1.12;
          bump = 2.2;
          break;
        }
        case 'steel':
        case 'paint': {
          // brushed along u, a few scuffs
          const brush = n3(x * 0.1, y * 3, 32);
          h[i] = brush * 0.1;
          shade[i] = 0.92 + brush * 0.1 - (n1(x, y, 4) > 0.8 ? 0.06 : 0);
          rough[i] = mat === 'steel' ? 0.3 + brush * 0.25 : 0.5 + f * 0.2;
          tile = 0.5;
          bump = 0.4;
          break;
        }
      }
    }
  return { h, shade, rough, tile, bump };
}

function textures(f: Field) {
  const col = new Uint8Array(N * N * 4), nor = new Uint8Array(N * N * 4), rgh = new Uint8Array(N * N * 4);
  const H = (x: number, y: number) => f.h[(((y % N) + N) % N) * N + (((x % N) + N) % N)]!;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const s = Math.max(0, Math.min(1.2, f.shade[i]!)) / 1.2;
      col[i * 4] = col[i * 4 + 1] = col[i * 4 + 2] = Math.round(s * 255);
      col[i * 4 + 3] = 255;
      const dx = (H(x + 1, y) - H(x - 1, y)) * f.bump, dy = (H(x, y + 1) - H(x, y - 1)) * f.bump;
      const l = Math.hypot(dx, dy, 1);
      nor[i * 4] = Math.round((-dx / l * 0.5 + 0.5) * 255);
      nor[i * 4 + 1] = Math.round((dy / l * 0.5 + 0.5) * 255);
      nor[i * 4 + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
      nor[i * 4 + 3] = 255;
      // roughness lives in green for three's roughnessMap
      rgh[i * 4] = 0;
      rgh[i * 4 + 1] = Math.round(Math.max(0, Math.min(1, f.rough[i]!)) * 255);
      rgh[i * 4 + 2] = 0;
      rgh[i * 4 + 3] = 255;
    }
  const tex = (data: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: tex(col, true), normalMap: tex(nor, false), roughnessMap: tex(rgh, false) };
}

/**
 * Box faces get texture coordinates in metres from the instance's own size
 * (so nothing stretches), shifted by the instance's position (so neighbours
 * don't repeat in step), divided by the material's tile size.
 */
function metricUv(mat: THREE.MeshStandardMaterial, tile: number) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTile = { value: 1 / tile };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTile;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
#ifdef USE_INSTANCING
  vec3 kSc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vec2 kOff = instanceMatrix[3].xz + instanceMatrix[3].yy;
#else
  vec3 kSc = vec3(1.0);
  vec2 kOff = vec2(0.0);
#endif
  vec3 kP = position * kSc;
  vec3 kN = abs(normal);
  vec2 kUv = (kN.y > 0.5 ? kP.xz : (kN.x > 0.5 ? kP.zy : kP.xy)) + kOff * 0.37;
  kUv *= uTile;
#ifdef USE_MAP
  vMapUv = kUv;
#endif
#ifdef USE_NORMALMAP
  vNormalMapUv = kUv;
#endif
#ifdef USE_ROUGHNESSMAP
  vRoughnessMapUv = kUv;
#endif`,
      );
  };
  mat.customProgramCacheKey = () => `parkour-metric-uv-${tile}`;
}

const cache = new Map<string, THREE.MeshStandardMaterial>();

/** The shared material for a parkour object look ('box' faces get metric uvs; posts use the plain cylinder uvs). */
export function parkourMaterial(mat: ObjMaterial, shape: 'box' | 'cyl', look: { rough: number; metal: number }): THREE.MeshStandardMaterial {
  const key = `${mat}:${shape}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const f = field(mat);
  const t = textures(f);
  const m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: Math.min(1, look.rough + 0.1), metalness: look.metal });
  m.normalScale.set(0.9, 0.9);
  if (shape === 'box') metricUv(m, f.tile);
  else {
    for (const tx of [t.map, t.normalMap, t.roughnessMap]) tx.repeat.set(2, 3);
  }
  cache.set(key, m);
  return m;
}

/** For tests: the generated height field statistics. */
export function fieldStats(mat: ObjMaterial) {
  const f = field(mat);
  let lo = Infinity, hi = -Infinity, nan = 0;
  for (const arr of [f.h, f.shade, f.rough])
    for (const v of arr) {
      if (!Number.isFinite(v)) nan++;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  return { lo, hi, nan, tile: f.tile };
}
