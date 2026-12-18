import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { WorldXZ } from '../../../game/world/projection';
import { loadWorldData, worldBounds, type Building, type WorldData } from '../../../game/world/worldData';
import { createTerrain } from '../../../game/world/terrain';
import { placeTrees, RoadIndex } from '../../../game/world/vegetation';
import { placeQuarries, type Quarry } from '../../../game/gathering/gathering';
import { placePlots, type Plot } from '../../../game/world/plots';
import { inWallGap, liftProfile, wallOffset } from '../../../game/world/crossings';
import { lngLatToWorld } from '../../../game/world/projection';
import { placeStreetProps } from '../../../game/world/streetProps';
import { PropCollider } from '../../../game/world/propCollider';
import { clearUnderpasses, inUnderpass } from '../../../game/world/underpassClear';
import { placeBlock, placeBlockAt, placePrisma } from '../../../game/world/prisma';
import { findSavioStation, SAVIO_TRAVEL_ENABLED } from '../../../game/world/savio';
import { SITES } from '../../../game/world/sites';
import { placeBusStops, type BusStop } from '../../../game/world/transit';
import { BuildingCollider } from '../../../game/world/collision';
import { buildingBase, isSmallHouse } from '../../../game/world/geometry';
import type { SolidSource } from '../../../game/parkour/solids';
import { inYard, placeYard, YARD_AT, YARD_HALF } from '../../../game/parkour/yard';
import { addParkourColliders, locateZones, placeParkourObjects, worldParts, type PlacedObject, type WorldPart, type Zone } from '../../../game/parkour/objects';
import { carSolidSections } from '../vehicles/carBodies';
import { bodyRoll } from '../../../game/vehicle/traffic';
import { WaterIndex, waterBlocks } from '../../../game/world/water';
import type { Passable } from '../../../game/world/nav';
import {
  bridgeBlocked,
  clearStationArea,
  computeStationLayout,
  isInStationClearZone,
  isTrackBlocked,
  stationFootprints,
  stationGroundHeight,
  toWorld,
  TUNNEL_ENTRANCES,
} from '../../../game/world/station';
import type { SceneId, WorldDoorId } from '../../../game/interiors/interiors';
import { placeLoot } from '../../../game/world/loot';
import { placeCookSpots } from '../../../game/world/grills';
import { populate } from '../../../game/npc/population';
import { placeStashes } from '../../../game/quests/stashes';
import { MARKET } from '../../../../shared/economy';
import { PORSSI_LAYOUT } from '../PorssiPavilion';
import { JONNE_LOCAL, PRISON_AT, TORI_LNGLAT, PRISON_FOOTPRINT, dist } from './constants';
import type { TrainStop, WorldDoor } from './gameWorld.types';

/**
 * Map logic: loads the town, places the gameplay sites (gym, pool, shops,
 * police, Savio), and derives everything positioned from it: terrain,
 * colliders, doors, NPCs, loot, grills, stashes, bus and train stops.
 * Everything here is deterministic for a given world.
 */
/** Highest step (m) the player can climb in one movement sub-step (0.2 m). */
const MAX_CLIMB = 0.6;
const PORSSI_AT: WorldXZ = [MARKET.at.x, MARKET.at.z];

export function useWorldSetup(scene: SceneId) {
  const [rawWorld, setRawWorld] = useState<WorldData | null>(null);
  useEffect(() => {
    let alive = true;
    loadWorldData().then((w) => alive && setRawWorld(w));
    return () => {
      alive = false;
    };
  }, []);

  const layout = useMemo(() => (rawWorld ? computeStationLayout(rawWorld) : null), [rawWorld]);
  const prisma = useMemo(() => (rawWorld ? placePrisma(rawWorld) : null), [rawWorld]);
  const placed = useMemo(() => {
    if (!rawWorld || !layout || !prisma) return null;
    // the prison yard and the Pörssi on the tori stay free of buildings
    const near = (b: Building) => b.footprint.some((q) => dist(q, PRISON_AT) < 55 || dist(q, PORSSI_AT) < 26);
    let buildings = clearStationArea(layout, prisma.buildings).filter((b) => !near(b));
    const gym = placeBlock(buildings, rawWorld.roads, SITES.gym.lngLat, SITES.gym.w, SITES.gym.d, SITES.gym.h, SITES.gym.kind);
    buildings = gym.buildings;
    const pool = placeBlock(buildings, rawWorld.roads, SITES.pool.lngLat, SITES.pool.w, SITES.pool.d, SITES.pool.h, SITES.pool.kind);
    buildings = pool.buildings;
    const barber = placeBlock(buildings, rawWorld.roads, SITES.barber.lngLat, SITES.barber.w, SITES.barber.d, SITES.barber.h, SITES.barber.kind);
    buildings = barber.buildings;
    const motonet = placeBlock(buildings, rawWorld.roads, SITES.motonet.lngLat, SITES.motonet.w, SITES.motonet.d, SITES.motonet.h, SITES.motonet.kind);
    buildings = motonet.buildings;
    const krauta = placeBlock(buildings, rawWorld.roads, SITES.krauta.lngLat, SITES.krauta.w, SITES.krauta.d, SITES.krauta.h, SITES.krauta.kind);
    buildings = krauta.buildings;
    const fightgym = placeBlock(buildings, rawWorld.roads, SITES.fightgym.lngLat, SITES.fightgym.w, SITES.fightgym.d, SITES.fightgym.h, SITES.fightgym.kind);
    buildings = fightgym.buildings;
    const police = placeBlock(buildings, rawWorld.roads, SITES.police.lngLat, SITES.police.w, SITES.police.d, SITES.police.h, SITES.police.kind);
    buildings = police.buildings;
    const savio = findSavioStation(rawWorld);
    const alepaAt: WorldXZ = [savio.centre[0] + savio.side[0] * 32 + savio.dir[0] * 6, savio.centre[1] + savio.side[1] * 32 + savio.dir[1] * 6];
    const alepa = placeBlockAt(buildings.filter((b) => b.kind !== 'alepa'), rawWorld.roads, alepaAt, 24, 18, 5, 'alepa');
    buildings = alepa.buildings;
    return { world: { ...rawWorld, buildings }, gym: gym.site, pool: pool.site, alepa: alepa.site, barber: barber.site, police: police.site, motonet: motonet.site, krauta: krauta.site, fightgym: fightgym.site, savio };
  }, [rawWorld, layout, prisma]);
  const placedWorld = placed?.world ?? null;
  const terrain = useMemo(() => (placedWorld && layout ? createTerrain(placedWorld, layout) : null), [placedWorld, layout]);
  // underpass cuts win over the footprints that reach across them (platform roofs, sheds beside the tracks)
  const world = useMemo(
    () => (placedWorld && terrain ? { ...placedWorld, buildings: clearUnderpasses(placedWorld.buildings, terrain.crossings).buildings } : placedWorld),
    [placedWorld, terrain],
  );
  const collider = useMemo(() => {
    if (!world || !layout) return null;
    const extra = [...stationFootprints(layout), PRISON_FOOTPRINT].map((footprint) => ({ footprint, height: 8 }));
    // flat roofs can be stood on (their walls start below the ground on slopes); pitched house roofs and the station stay solid
    const roofs = new Set(world.buildings);
    return new BuildingCollider([...world.buildings, ...extra], (b) => {
      if (!roofs.has(b) || isSmallHouse(b)) return null;
      const base = buildingBase(b, terrain);
      return [base - 4, base + b.height];
    });
  }, [world, layout, terrain]);

  const water = useMemo(() => (world ? new WaterIndex(world) : null), [world]);

  const groundHeight = useCallback(
    (p: WorldXZ) => {
      if (scene !== 'world') return 0;
      return layout ? stationGroundHeight(layout, p, terrain ? terrain.groundAt(p[0], p[1]) : 0) : 0;
    },
    [layout, terrain, scene],
  );
  /**
   * The ground under something at height y: groundHeight, but layered under
   * road bridges (below the deck you stand on the ground beneath it). The
   * player's motion uses this; it is the same terrain query, not a second one.
   */
  const groundBelow = useCallback(
    (x: number, z: number, y: number) => {
      if (scene !== 'world') return 0;
      return layout ? stationGroundHeight(layout, [x, z], terrain ? terrain.groundBelow(x, z, y) : 0) : 0;
    },
    [layout, terrain, scene],
  );
  /** Lamp posts, parked cars, bus shelters and tree trunks (filled in once they are placed below). */
  const propColRef = useRef<PropCollider | null>(null);
  /** Houses the player has built on their plots (set by GameWorld from the save). */
  const houseColRef = useRef<PropCollider | null>(null);
  const extraBlocked = useCallback(
    (p: WorldXZ, from?: WorldXZ, layered = false) => {
      if (scene !== 'world' || !layout) return false;
      // the station's track zone ends where an underpass dives beneath the rails
      if (isTrackBlocked(layout, p) && !(terrain && inUnderpass(terrain.crossings, p))) return true;
      // layered callers (the player) check props and buildings with their heights themselves
      if (!layered && (!!propColRef.current?.isBlocked(p) || !!houseColRef.current?.isBlocked(p))) return true;
      if (water && waterBlocks(water, p, from)) return true;
      if (!from) return false;
      if (bridgeBlocked(layout, p, from)) return true;
      // no walking up a wall or a bridge abutment: a short step may climb a kerb, not a cliff
      // (the player's motion checks steps itself on the layered ground, so it can pass under bridges)
      return !layered && groundHeight(p) - groundHeight(from) > MAX_CLIMB;
    },
    [layout, scene, groundHeight, water, terrain],
  );
  /** Buyable plots on free land (the tori, the station and the prison area stay free). */
  const plots = useMemo((): Plot[] => {
    if (!world || !collider || !terrain || !layout) return [];
    const roads = new RoadIndex(world.roads);
    const tori = lngLatToWorld(TORI_LNGLAT);
    const free = (p: WorldXZ) =>
      !collider.isBlocked(p, 3) &&
      !inYard(p, 12) &&
      !isTrackBlocked(layout, p) &&
      !isInStationClearZone(layout, p) &&
      dist(p, PRISON_AT) > 70 &&
      dist(p, tori) > 90 &&
      terrain.heightAt(p[0], p[1]) >= terrain.surfaceAt(p[0], p[1]) - 0.2;
    return placePlots({ free, road: (p, m) => roads.near(p, m), height: (p) => terrain.heightAt(p[0], p[1]), bounds: worldBounds(world) });
  }, [world, collider, terrain, layout]);
  /** Rock fields for Louhinta: free land away from roads and plots, easy ones near town. */
  const quarries = useMemo((): Quarry[] => {
    if (!world || !collider || !terrain || !layout) return [];
    const roads = new RoadIndex(world.roads);
    const tori = lngLatToWorld(TORI_LNGLAT);
    const free = (p: WorldXZ) =>
      !collider.isBlocked(p, 4) &&
      !inYard(p, 25) &&
      !isTrackBlocked(layout, p) &&
      !isInStationClearZone(layout, p) &&
      dist(p, PRISON_AT) > 70 &&
      dist(p, tori) > 90 &&
      !plots.some((pl) => Math.abs(p[0] - pl.at[0]) < pl.size / 2 + 8 && Math.abs(p[1] - pl.at[1]) < pl.size / 2 + 8) &&
      terrain.heightAt(p[0], p[1]) >= terrain.surfaceAt(p[0], p[1]) - 0.2;
    return placeQuarries({ free, road: (p, m) => roads.near(p, m), bounds: worldBounds(world) });
  }, [world, collider, terrain, layout, plots]);
  const inQuarry = useCallback((p: WorldXZ) => quarries.some((q) => dist(p, q.at) < 11), [quarries]);
  const inPlot = useCallback((p: WorldXZ) => plots.some((pl) => Math.abs(p[0] - pl.at[0]) < pl.size / 2 + 1 && Math.abs(p[1] - pl.at[1]) < pl.size / 2 + 1), [plots]);
  const excludeTrees = useCallback(
    (p: WorldXZ) => (layout ? isInStationClearZone(layout, p) : false) || dist(p, PRISON_AT) < 45 || dist(p, PORSSI_AT) < 24 || inPlot(p) || inQuarry(p) || inYard(p, 3),
    [layout, inPlot, inQuarry],
  );
  const grassBlocked = useCallback((p: WorldXZ) => !!collider?.isBlocked(p, 0.6) || (Math.abs(p[0] - PORSSI_AT[0]) < 10.5 && Math.abs(p[1] - PORSSI_AT[1]) < 7.5) || (layout ? isTrackBlocked(layout, p) || isInStationClearZone(layout, p) : false), [collider, layout]);
  const clampToWorld = useCallback(
    ([x, z]: WorldXZ): WorldXZ => {
      if (!world) return [x, z];
      const b = worldBounds(world);
      return [THREE.MathUtils.clamp(x, b.minX, b.maxX), THREE.MathUtils.clamp(z, b.minZ, b.maxZ)];
    },
    [world],
  );

  const trees = useMemo(() => (world && collider && terrain ? placeTrees(world, collider, excludeTrees, terrain) : []), [world, collider, excludeTrees, terrain]);
  const streetProps = useMemo(() => (world && collider && terrain ? placeStreetProps(world, collider, excludeTrees, terrain) : { lamps: [], cars: [] }), [world, collider, excludeTrees, terrain]);
  const loot = useMemo(() => (world && collider && terrain ? placeLoot(world, collider, excludeTrees, terrain) : []), [world, collider, terrain, excludeTrees]);

  const doors = useMemo(() => {
    if (!layout || !prisma) return null;
    const out = (dz: number): WorldXZ => [layout.dirZ[0] * dz, layout.dirZ[1] * dz];
    const tt = TUNNEL_ENTRANCES[0]!, te = TUNNEL_ENTRANCES[1]!;
    const list: WorldDoor[] = [
      { id: 'tunnel-town', at: toWorld(layout, [tt.x, tt.z + 2.6]), outward: out(1), label: 'Asematunneli ⬇', to: { scene: 'tunnel', exit: 'town' } },
      { id: 'tunnel-east', at: toWorld(layout, [te.x, te.z - 2.6]), outward: out(-1), label: 'Asematunneli ⬇', to: { scene: 'tunnel', exit: 'east' } },
      { id: 'station-platform', at: toWorld(layout, [0, 12.3]), outward: out(-1), label: 'Asemarakennus', to: { scene: 'station', exit: 'platform' } },
      { id: 'station-town', at: toWorld(layout, [0, 23.8]), outward: out(1), label: 'Asemarakennus', to: { scene: 'station', exit: 'town' } },
      { id: 'prisma', at: prisma.site.door, outward: prisma.site.outward, label: 'Prisma', to: { scene: 'prisma', exit: 'main' } },
      { id: 'prison-yard', at: [PRISON_AT[0], PRISON_AT[1] + 23.5], outward: [0, 1], label: 'Keravan vankila' },
    ];
    if (placed) {
      list.push({ id: 'gym', at: placed.gym.door, outward: placed.gym.outward, label: 'Kuntosali Rauta', to: { scene: 'gym', exit: 'main' } });
      list.push({ id: 'barber', at: placed.barber.door, outward: placed.barber.outward, label: 'Parturi', to: { scene: 'barber', exit: 'main' } });
      list.push({ id: 'alepa', at: placed.alepa.door, outward: placed.alepa.outward, label: 'Alepa', to: { scene: 'alepa', exit: 'main' } });
      list.push({ id: 'motonet', at: placed.motonet.door, outward: placed.motonet.outward, label: 'Motonet', to: { scene: 'motonet', exit: 'main' } });
      list.push({ id: 'krauta', at: placed.krauta.door, outward: placed.krauta.outward, label: 'K-Rauta', to: { scene: 'krauta', exit: 'main' } });
      list.push({ id: 'fightgym', at: placed.fightgym.door, outward: placed.fightgym.outward, label: 'Ahjo Training Center', to: { scene: 'fightgym', exit: 'main' } });
      list.push({ id: 'police', at: placed.police.door, outward: placed.police.outward, label: 'Poliisiasema', to: { scene: 'police', exit: 'main' } });
      list.push({ id: 'pool', at: placed.pool.door, outward: placed.pool.outward, label: 'Uimahalli', to: { scene: 'pool', exit: 'main' } });
    }
    return Object.fromEntries(list.map((d) => [d.id, d])) as Record<WorldDoorId, WorldDoor>;
  }, [layout, prisma, placed]);

  /** Where an NPC can walk: not through buildings, walls, water or the rails, no climbing (routes run both ways). */
  const npcPassable = useMemo((): Passable | null => {
    if (!collider || !layout || !terrain || !water) return null;
    const h = (p: WorldXZ) => stationGroundHeight(layout, p, terrain.groundAt(p[0], p[1]));
    return (to, from) =>
      !collider.isBlocked(to, 0.35) &&
      !isTrackBlocked(layout, to) &&
      !water.isWater(to) &&
      (!from || (!bridgeBlocked(layout, to, from) && !bridgeBlocked(layout, from, to) && Math.abs(h(to) - h(from)) <= MAX_CLIMB));
  }, [collider, layout, terrain, water]);

  const npcs = useMemo(() => {
    if (!world || !collider || !terrain || !layout || !doors || !npcPassable) return [];
    const ok = (p: WorldXZ) => !collider.isBlocked(p, 1.2) && !isTrackBlocked(layout, p) && terrain.heightAt(p[0], p[1]) >= terrain.surfaceAt(p[0], p[1]) - 0.2 && dist(p, PRISON_AT) > 50;
    const ahead = (d: WorldDoor, k: number): WorldXZ => [d.at[0] + d.outward[0] * k, d.at[1] + d.outward[1] * k];
    return populate(world, ok, [ahead(doors['station-town'], 22), ahead(doors.prisma, 26), ...(placed ? [placed.savio.wait] : [])], npcPassable);
  }, [world, collider, terrain, layout, doors, placed, npcPassable]);
  const cookSpots = useMemo(() => {
    if (!world || !collider || !terrain || !layout) return [];
    return placeCookSpots(world, (p) => !collider.isBlocked(p, 3) && !inYard(p, 4) && !isTrackBlocked(layout, p) && terrain.heightAt(p[0], p[1]) >= terrain.surfaceAt(p[0], p[1]) - 0.2);
  }, [world, collider, terrain, layout]);

  const busStops = useMemo((): BusStop[] => {
    if (!world || !doors || !layout) return [];
    const ahead = (d: WorldDoor, k: number): WorldXZ => [d.at[0] + d.outward[0] * k, d.at[1] + d.outward[1] * k];
    return placeBusStops(
      [
        { id: 'asema', name: 'Asema', near: ahead(doors['station-town'], 30) },
        { id: 'keskusta', name: 'Keskusta / Prisma', near: ahead(doors.prisma, 20) },
        { id: 'sali', name: 'Kuntosali', near: ahead(doors.gym, 15) },
        { id: 'uimahalli', name: 'Uimahalli', near: ahead(doors.pool, 15) },
        ...(doors.motonet ? [{ id: 'motonet', name: 'Motonet', near: ahead(doors.motonet, 16) }] : []),
        ...(doors.police ? [{ id: 'poliisi', name: 'Poliisiasema', near: ahead(doors.police, 14) }] : []),
        { id: 'kaleva', name: 'Kaleva', near: [-300, 420] },
        { id: 'ahjo', name: 'Ahjo', near: [420, 60] },
        { id: 'talma', name: 'Talma', near: [1450, -860] },
        { id: 'vankila', name: 'Vankilan risteys', near: [PRISON_AT[0], PRISON_AT[1] + 45] },
        ...(placed && SAVIO_TRAVEL_ENABLED ? [{ id: 'savio', name: 'Savio', near: [placed.savio.wait[0] + placed.savio.side[0] * 40, placed.savio.wait[1] + placed.savio.side[1] * 40] as WorldXZ }] : []),
      ],
      world.roads,
    );
  }, [world, doors, layout, placed]);

  const trainStops = useMemo((): TrainStop[] => {
    if (!layout || !placed || !SAVIO_TRAVEL_ENABLED) return [];
    return [
      { id: 'kerava', name: 'Kerava', at: toWorld(layout, [-24, 6]) },
      { id: 'savio', name: 'Savio', at: placed.savio.wait },
    ];
  }, [layout, placed]);

  const stashes = useMemo(() => {
    if (!world || !collider || !terrain) return [];
    const roadsNear = (p: WorldXZ) => world.roads.some((r) => r.points.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 18));
    return placeStashes(world, (p) => !collider.isBlocked(p, 2) && !roadsNear(p) && terrain.heightAt(p[0], p[1]) >= terrain.surfaceAt(p[0], p[1]) - 0.2);
  }, [world, collider, terrain]);

  const jonneAt = useMemo(() => (layout ? toWorld(layout, JONNE_LOCAL) : null), [layout]);
  const jonneYaw = useMemo(() => (layout ? Math.atan2(-layout.dirZ[0], -layout.dirZ[1]) + 0.6 : 0), [layout]);

  // Graffiti: run-down places (tunnel mouths, prison, Savio) and tidy ones (shop fronts, park grills).
  const uglySpots = useMemo((): WorldXZ[] => {
    if (!layout) return [];
    const list: WorldXZ[] = TUNNEL_ENTRANCES.map((t) => toWorld(layout, [t.x, t.z]));
    list.push(PRISON_AT);
    if (placed) list.push(placed.savio.centre);
    return list;
  }, [layout, placed]);
  const niceSpots = useMemo((): WorldXZ[] => {
    const list: WorldXZ[] = [];
    if (doors) for (const id of ['prisma', 'pool', 'gym', 'barber', 'police'] as const) if (doors[id]) list.push(doors[id].at);
    for (const c of cookSpots) if (c.kind === 'grill') list.push(c.at);
    return list;
  }, [doors, cookSpots]);

  const ready = !!(world && collider && layout && terrain && doors);

  /** The parkour training yard's blocks, standing on the ground. */
  const yard = useMemo(() => (terrain ? placeYard((x, z) => terrain.groundAt(x, z)) : []), [terrain]);

  /**
   * Parkour objects all over town and the six zones (game/parkour/objects):
   * placed from the map, clear of roads, buildings, doors, stops, the
   * station, the tracks, water and the places the game keeps free.
   */
  const parkour = useMemo((): { zones: Zone[]; objects: PlacedObject[]; parts: WorldPart[]; stats: Record<string, number> } => {
    if (!world || !collider || !terrain || !layout || !doors || !water) return { zones: [], objects: [], parts: [], stats: {} };
    const tori = lngLatToWorld(TORI_LNGLAT);
    const zones = locateZones(world, toWorld(layout, [0, 55]), [
      { at: tori, r: 45 },
      { at: YARD_AT, r: Math.hypot(...YARD_HALF) + 5 },
    ]);
    // street furniture already standing: lamps, parked cars, trees, shelters
    const standing = new PropCollider();
    for (const l of streetProps.lamps) standing.circle(l.x, l.z, 0.5);
    for (const car of streetProps.cars) standing.box(car.x, car.z, 1.1, 2.6, car.rotation);
    for (const t of trees) standing.circle(t.x, t.z, 0.6 * t.scale);
    for (const b of busStops) standing.circle(b.at[0], b.at[1], 5);
    const crossingNear = (p: WorldXZ) =>
      terrain.crossings.some((c) => c.kind !== 'end' && Math.hypot(p[0] - c.at[0], p[1] - c.at[1]) < c.span + c.ramp + c.halfWidth + 6);
    const excluded = (p: WorldXZ) =>
      excludeTrees(p) ||
      inYard(p, 4) ||
      isTrackBlocked(layout, p) ||
      water.isWater(p) ||
      dist(p, tori) < 40 ||
      dist(p, PRISON_AT) < 60 ||
      crossingNear(p) ||
      standing.isBlocked(p, 0.3);
    const keepClear = [
      ...Object.values(doors).map((d) => ({ at: d.at, r: 7 })),
      ...cookSpots.map((c) => ({ at: c.at, r: 3 })),
      ...loot.map((l) => ({ at: [l.x, l.z] as WorldXZ, r: 1.5 })),
      ...stashes.map((s) => ({ at: s.at, r: 2 })),
      ...(jonneAt ? [{ at: jonneAt, r: 4 }] : []),
    ];
    const ground = (x: number, z: number) => terrain.groundAt(x, z);
    const stats: Record<string, number> = {};
    const objects = placeParkourObjects({ world, zones, ground, building: (p, c) => collider.isBlocked(p, c), excluded, keepClear, stats });
    return { zones, objects, parts: worldParts(objects, ground), stats };
  }, [world, collider, terrain, layout, doors, water, streetProps, trees, busStops, cookSpots, loot, stashes, jonneAt, excludeTrees]);

  const propCollider = useMemo(() => {
    const c = new PropCollider();
    addParkourColliders(c, parkour.parts);
    const g = (x: number, z: number) => (terrain ? terrain.surfaceAt(x, z) : 0);
    for (const b of yard) c.box(b.cx, b.cz, b.w / 2, b.d / 2, 0, b.top, b.bottom);
    for (const l of streetProps.lamps) c.circle(l.x, l.z, 0.18);
    // parked cars: bonnet, windscreen, roof and boot as blocks you can climb on (same body roll as StreetProps)
    for (const car of streetProps.cars) {
      const { halfWidth, sections } = carSolidSections(bodyRoll((car.variant * 7.31) % 1));
      const y = car.y ?? g(car.x, car.z);
      for (const [z0, z1, top] of sections) c.boxIn(car.x, car.z, car.rotation, 0, (z0 + z1) / 2, halfWidth, (z1 - z0) / 2, y + top, y);
    }
    for (const t of trees) c.circle(t.x, t.z, 0.22 * t.scale);
    for (const q of quarries) for (const r of q.rocks) c.circle(r.at[0], r.at[1], 0.75 * r.size);
    // bus shelters (see BusStopModel): back wall, side panes, bench, sign pole; open towards the road
    for (const b of busStops) {
      const yaw = Math.atan2(b.side[0], b.side[1]);
      const ox = b.at[0] + b.side[0] * 1.2, oz = b.at[1] + b.side[1] * 1.2;
      const y = g(ox, oz);
      // walls up to the roof, the roof itself (you can get up there and walk under it), the bench
      c.boxIn(ox, oz, yaw, 0, 0.7, 1.85, 0.06, y + 2.46);
      c.boxIn(ox, oz, yaw, -1.85, 0.2, 0.05, 0.5, y + 2.46);
      c.boxIn(ox, oz, yaw, 1.85, 0.2, 0.05, 0.5, y + 2.46);
      c.boxIn(ox, oz, yaw, 0, 0.1, 1.95, 0.8, y + 2.46, y + 2.34);
      c.boxIn(ox, oz, yaw, 0, 0.45, 1.2, 0.2, y + 0.52, y + 0.44);
      c.boxIn(ox, oz, yaw, -2.3, -0.6, 0.06, 0.06);
    }
    // Kerava-Pörssi: canopy posts, brokers' counter, price board, Torikauppias stall (see PorssiPavilion)
    {
      const { canopy, counter, stall } = PORSSI_LAYOUT;
      const [x, z] = PORSSI_AT;
      for (const px of [-canopy.w / 2, 0, canopy.w / 2]) for (const pz of [-canopy.d / 2, canopy.d / 2]) c.circle(x + px, z + pz, 0.25);
      c.box(x + counter.x, z + counter.z, counter.w / 2, counter.d / 2, 0);
      c.box(x, z - canopy.d / 2 + 0.3, 4.5, 0.2, 0);
      c.box(x + stall.x, z + stall.z, stall.w / 2, stall.d / 2, 0);
    }
    // bridge parapets and ramp / underpass retaining walls (see buildCrossingGeometry):
    // wherever the road is off the old ground, its edge is a wall both ways
    for (const cr of terrain?.crossings ?? []) {
      if (cr.kind === 'end' || cr.back !== undefined) continue;
      const yaw = Math.atan2(cr.dir[0], cr.dir[1]);
      const edge = wallOffset(cr);
      for (let s = -(cr.span + cr.ramp); s < cr.span + cr.ramp; s += 1.5) {
        const sm = s + 0.75;
        if (Math.abs(cr.lift * liftProfile(cr, sm)) < 0.3) continue;
        for (const side of [-1, 1]) if (!inWallGap(cr, sm, side, terrain!.crossings)) c.boxIn(cr.at[0], cr.at[1], yaw, side * edge, sm, 0.2, 0.8);
      }
    }
    return c;
  }, [streetProps, trees, busStops, terrain, quarries, yard, parkour]);
  propColRef.current = propCollider;

  /** Everything with a height the player can stand on or run into (game/parkour/solids). */
  const solids = useMemo((): SolidSource[] => {
    const houses: SolidSource = {
      topBelow: (x, z, y, tol) => houseColRef.current?.topBelow(x, z, y, tol) ?? -Infinity,
      blocks: (x, z, r, lo, hi) => !!houseColRef.current?.blocks(x, z, r, lo, hi),
    };
    return collider ? [collider, propCollider, houses] : [propCollider, houses];
  }, [collider, propCollider]);

  // one stable object, so memoised scene layers only re-render when the map really changes
  return useMemo(
    () => ({
      ready,
      world,
      layout,
      prisma,
      placed,
      terrain,
      collider,
      doors,
      groundHeight,
      groundBelow,
      extraBlocked,
      water,
      npcPassable,
      excludeTrees,
      grassBlocked,
      trees,
      streetProps,
      propCollider,
      solids,
      yard,
      parkour,
      plots,
      quarries,
      houseColRef,
      clampToWorld,
      loot,
      npcs,
      cookSpots,
      busStops,
      trainStops,
      stashes,
      jonneAt,
      jonneYaw,
      uglySpots,
      niceSpots,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, world, layout, prisma, placed, terrain, collider, doors, groundHeight, groundBelow, extraBlocked, water, npcPassable, excludeTrees, grassBlocked, trees, streetProps, propCollider, solids, yard, parkour, plots, quarries, houseColRef, clampToWorld, loot, npcs, cookSpots, busStops, trainStops, stashes, jonneAt, jonneYaw, uglySpots, niceSpots],
  );
}

export type WorldSetup = ReturnType<typeof useWorldSetup>;
