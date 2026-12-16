import { describe, expect, it } from 'vitest';
import { createTerrain, ROAD_BED } from './terrain';
import { buildRoadLayers } from './geometry';
import { ROAD_WIDTH, type Road, type WorldData } from './worldData';
import type { WorldXZ } from './projection';

/**
 * Regression tests for the road approaches of a bridge over the railway
 * (the roads beyond the Kerava station bridge): side streets joining a ramp
 * used to lay flat shelves across it (a staircase of plateaus and drops),
 * and the coarse ground mesh poked up through the road surface.
 */

const rail: Road = { kind: 'rail', points: [[0, -600], [0, 600]] };
// a main road over the tracks (bridge), with a side street leaving its ramp at an angle and a straight T-junction
const main: Road = { kind: 'major', level: 'bridge', points: [[-250, 0], [-30, 0], [30, 0], [250, 0]] };
const side: Road = { kind: 'street', points: [[60, 0], [100, 45], [150, 100]] };
const tee: Road = { kind: 'street', points: [[45, 0], [45, -120]] };
const world: WorldData = { source: 'osm', radius: 600, bounds: { minX: -400, maxX: 400, minZ: -400, maxZ: 400 }, buildings: [], roads: [rail, main, side, tee], water: [], parks: [] };
const terrain = createTerrain(world, null);

/** Height profile along a polyline every `step` metres. */
function profile(pts: WorldXZ[], step: number, h: (x: number, z: number) => number) {
  const out: { at: WorldXZ; y: number }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i]!, [bx, bz] = pts[i + 1]!;
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / step);
    for (let k = 0; k < n; k++) {
      const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n;
      out.push({ at: [x, z], y: h(x, z) });
    }
  }
  return out;
}

const maxGrade = (p: { at: WorldXZ; y: number }[]) => {
  let g = 0;
  for (let i = 1; i < p.length; i++) {
    const d = Math.hypot(p[i]!.at[0] - p[i - 1]!.at[0], p[i]!.at[1] - p[i - 1]!.at[1]);
    g = Math.max(g, Math.abs(p[i]!.y - p[i - 1]!.y) / d);
  }
  return g;
};

describe('bridge approaches', () => {
  it('finds the bridge and the side streets joining its ramp', () => {
    const main = terrain.crossings.filter((c) => c.back === undefined);
    expect(main).toHaveLength(1);
    expect(main[0]!.kind).toBe('over');
    expect(terrain.crossings.filter((c) => c.host === main[0]).length).toBeGreaterThanOrEqual(2);
  });

  it('the main ramp is one smooth slope: no shelves where side streets join', () => {
    const ground = (x: number, z: number) => terrain.groundAt(x, z);
    for (const lane of [-5, 0, 5]) {
      const p = profile([[25, lane], [140, lane]], 0.5, ground);
      // steadily down from the deck to the old ground, never flat-then-cliff
      for (let i = 1; i < p.length; i++) expect(p[i]!.y).toBeLessThanOrEqual(p[i - 1]!.y + 0.02);
      expect(maxGrade(p)).toBeLessThan(0.16);
    }
  });

  it('side streets leave the ramp without a step and run down their own slope', () => {
    const ground = (x: number, z: number) => terrain.groundAt(x, z);
    for (const road of [side, tee]) {
      const p = profile(road.points, 0.5, ground);
      expect(maxGrade(p)).toBeLessThan(0.3);
    }
  });

  it('the ground mesh stays under the asphalt (no grass through the road)', () => {
    const t = terrain;
    for (const road of [main, side, tee]) {
      // the carriageway, short of the curbs: beside them a bank may rise, and the ribbons ride on groundAt there
      const half = ROAD_WIDTH[road.kind] / 2 - 1;
      for (const { at } of profile(road.points, 1, () => 0)) {
        if (t.deckOver(at[0], at[1])) continue;
        for (const o of [-half, 0, half]) {
          const [x, z] = road === main ? [at[0], at[1] + o] : at;
          expect(t.heightAt(x, z)).toBeLessThanOrEqual(t.surfaceAt(x, z) + 0.02);
        }
      }
    }
    // and the bed is shallow: a grid node under the road sits about a road bed below it, not deeper
    expect(t.surfaceAt(120, 0) - t.heightAt(120, 0)).toBeLessThan(ROAD_BED + 0.2);
  });

  it('under the deck you stand by the tracks, on top of it you stand on the deck', () => {
    const deck = terrain.groundAt(0, 0);
    expect(deck).toBeGreaterThan(6);
    expect(terrain.groundBelow(0, 0, deck)).toBeCloseTo(deck, 5);
    expect(terrain.groundBelow(0, 0, terrain.railAt(0, 0) + 0.5)).toBeCloseTo(terrain.railAt(0, 0), 5);
    // off the bridge the layered query is the ordinary ground
    expect(terrain.groundBelow(150, 40, -5)).toBeCloseTo(terrain.groundAt(150, 40), 5);
  });
});

describe('sidewalks at junctions', () => {
  it('a road joining at a shallow angle gets no sidewalk or curb across the other road\'s asphalt', () => {
    const a: Road = { kind: 'major', points: [[-100, 0], [100, 0]] };
    // leaves the major road at about 15°, sharing no node with it
    const b: Road = { kind: 'street', points: [[-20, 2], [100, 30]] };
    const layers = buildRoadLayers([a, b]);
    const onAsphaltOf = (r: Road, x: number, z: number) => {
      const [p, q] = r.points as [WorldXZ, WorldXZ];
      const dx = q[0] - p[0], dz = q[1] - p[1];
      const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - p[0] - dx * t, z - p[1] - dz * t) < ROAD_WIDTH[r.kind] / 2 - 1.2;
    };
    for (const geo of [layers.paving, layers.curb]) {
      const pos = geo!.getAttribute('position');
      let inside = 0;
      for (let i = 0; i < pos.count; i += 4) {
        // centre of each quad
        let x = 0, z = 0;
        for (let k = 0; k < 4 && i + k < pos.count; k++) {
          x += pos.getX(i + k) / 4;
          z += pos.getZ(i + k) / 4;
        }
        if (onAsphaltOf(a, x, z) || onAsphaltOf(b, x, z)) inside++;
      }
      expect(inside).toBe(0);
    }
  });
});
