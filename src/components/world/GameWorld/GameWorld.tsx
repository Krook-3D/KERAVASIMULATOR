import type { ThreeEvent } from '@react-three/fiber';
import { speakerName } from '../../../game/npc/talk';
import { describeNpc } from '../../../game/npc/describe';
import type { Npc } from '../../../game/npc/population';
import { levelFromXp } from '../../../game/xp/xp';
import { bodyShape } from '../../../game/player/body';
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { usePlayerPhysics } from './usePlayerPhysics';
import { usePhysicsDebug } from './useDebugHook';
import * as THREE from 'three';
import type { LngLat } from '../../../types/game';
import { lngLatToWorld, worldToLngLat, type WorldXZ } from '../../../game/world/projection';
import { stationGroundHeight, toWorld, INTRO_DOOR_X } from '../../../game/world/station';
import { needsRescue, SAVIO_RESCUE_RADIUS } from '../../../game/world/spawn';
import { SAVIO_TRAVEL_ENABLED } from '../../../game/world/savio';
import { inBounds, worldBounds } from '../../../game/world/worldData';
import { NO_INTRO_START } from '../../../game/world/trainSchedule';
import { INSPECTOR_NAME, INTRO_TIMES, type IntroLine } from '../../../game/world/intro';
import { INTERIORS, PLAYER_BARS, POLICE_BARS, RectCollider, type Link, type SceneId } from '../../../game/interiors/interiors';
import { JAILBREAK_ID, JAILBREAK_STEP } from '../../../game/quests/jailbreak';
import { placeClouds } from '../../../game/world/streetProps';
import { useGame } from '../../../game/store/GameProvider';
import { playerOutfit, type ScriptedPose } from '../PlayerCharacter';
import { Atmosphere } from '../Atmosphere';
import { AudioDirector } from '../AudioDirector';
import { useSoundscape } from './systems/useSoundscape';
import { useDriving } from './systems/useDriving';
import { useTraffic } from './systems/useTraffic';
import { useFishing } from './systems/useFishing';
import { useGathering } from './systems/useGathering';
import { useCrafting } from './systems/useCrafting';
import { useHome } from './systems/useHome';
import { GatheringLayer } from '../GatheringLayer';
import { GatherHud } from './hud/GatherHud';
import { ITEMS } from '../../../data/items';
import { FishingLayer } from '../FishingLayer';
import { FishingHud } from './hud/FishingHud';
import { BoutHud } from './hud/BoutHud';
import { TrafficLayer } from '../TrafficLayer';
import { DrivableCar } from '../DrivableCar';
import { CarLot } from '../CarLot';
import { CAR_MODELS, kmh } from '../../../game/vehicle/cars';
import { Effects } from '../Effects';
import { createXrayUniforms } from '../materials';
import type { NpcLive } from '../npc/Crowd';
import type { DialogueView } from '../quest/DialogueBox';
import { newJailLive } from '../quest/Jailbreak';
import { CELL_SPAWN, dist, USE_REACH } from './constants';
import type { GameCtx } from './gameWorld.types';
import { useWorldSetup } from './useWorldSetup';
import { useDebugHook } from './useDebugHook';
import { useJailbreak } from './systems/useJailbreak';
import { useCooking } from './systems/useCooking';
import { useBuilding } from './systems/useBuilding';
import { useEscapeMash } from './systems/useEscapeMash';
import { EscapeMash } from './hud/EscapeMash';
import { useTraining } from './systems/useTraining';
import { useTransit } from './systems/useTransit';
import { useShop } from './systems/useShop';
import { useGraffiti } from './systems/useGraffiti';
import { useStashes } from './systems/useStashes';
import { useRoina } from './systems/useRoina';
import { usePolicePatrol } from './systems/usePolicePatrol';
import { useNpcTalk } from './systems/useNpcTalk';
import { useBarber } from './systems/useBarber';
import { useInteraction } from './systems/useInteraction';
import { usePackageDrops } from './systems/usePackageDrops';
import { useParkourZones } from './systems/useParkourZones';
import { useParkourChallenges } from './systems/useParkourChallenges';
import { ChallengeHud } from './hud/ChallengeHud';
import { ChallengeMarkers } from '../ChallengeMarkers';
import { PackageDropModel } from '../PackageDropModel';
import { Minimap, type MinimapMarker } from './hud/Minimap';
import { createControls } from '../controls';
import { GameMap } from './GameMap';
import { WorldObjects } from './WorldObjects';
import { NPCLayer } from './NPCLayer';
import { QuestLayer } from './QuestLayer';
import { InteriorScene } from './InteriorScene';
import { Player, PlaceCamera } from './Player';
import { GameHUD } from './GameHUD';
import { useOnline } from './systems/useOnline';
import { OnlineHud } from './hud/OnlineHud';
import { PorssiWindow } from './hud/PorssiWindow';
import { PorssiPavilion, PORSSI_COUNTER, PORSSI_STALL } from '../PorssiPavilion';
import { RemotePlayers, SelfBubble, appearanceToLook } from '../RemotePlayers';
import { useOnlineAccount } from '../../../game/online/OnlineProvider';
import { MARKET, TRADE } from '../../../../shared/economy';

interface GameWorldProps {
  start: LngLat;
  color: string;
  playerName: string;
  introDone: boolean;
  /** High = post-processing and sharper shadows. */
  highQuality: boolean;
  onMove: (position: LngLat) => void;
  onIntroDone: (position: LngLat) => void;
}

/** Advances the game clock (seconds, capped per frame). */
function Clock({ clockRef }: { clockRef: MutableRefObject<number> }) {
  useFrame((_, dt) => {
    // ?debug=1: window.__keravaSlow (e.g. 0.1) slows the game clock to look at an animation
    clockRef.current += Math.min(dt, 0.5) * ((window as unknown as { __keravaSlow?: number }).__keravaSlow ?? 1);
  });
  return null;
}

/**
 * The playable game. This component orchestrates: it owns the shared session
 * state (scene, route, dialogue, toast, intro), builds the map once, wires the
 * game systems (hooks in ./systems) to each other, and composes the 3D layers
 * and the HUD. Game rules live in src/game and in the system hooks.
 */
export function GameWorld({ start, color, playerName, introDone, highQuality, onMove, onIntroDone }: GameWorldProps) {
  const { state, dispatch } = useGame();
  const player = state.player;
  const jail = player?.quests[JAILBREAK_ID];
  const jailStep = !jail ? 0 : jail.status === 'completed' ? JAILBREAK_STEP.done : jail.objectiveIndex;
  const inJail = jailStep >= JAILBREAK_STEP.visit && jailStep <= JAILBREAK_STEP.escape;

  // ------------------------------------------------------------ shared session state
  const [route, setRoute] = useState<WorldXZ[]>([]);
  const [cutscene, setCutscene] = useState(!introDone);
  const [line, setLine] = useState<IntroLine | null>(null);
  const [playerVisible, setPlayerVisible] = useState(introDone);
  const [scene, setScene] = useState<SceneId>(inJail ? 'prison' : 'world');
  const [dialogue, setDialogue] = useState<DialogueView | null>(null);
  const [fading, setFading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const startXZ = useMemo(() => lngLatToWorld(start), [start]);
  const positionRef = useRef(new THREE.Vector3(...(inJail ? [CELL_SPAWN[0], 0, CELL_SPAWN[1]] : [startXZ[0], 0, startXZ[1]]) as [number, number, number]));
  const clockRef = useRef(introDone ? NO_INTRO_START : 0);
  const xray = useMemo(createXrayUniforms, []);
  const clouds = useMemo(placeClouds, []);
  const scriptRef = useRef<ScriptedPose>({ active: !introDone, tilt: 0, yaw: 0, flail: 0 });
  const jailLive = useRef(newJailLive());
  const holdingRef = useRef(false);
  const npcLive = useRef<NpcLive>(new Map());

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(id);
  }, [toast]);

  // ------------------------------------------------------------ map
  const w = useWorldSetup(scene);
  const physics = usePlayerPhysics(w);
  const housesOf = useCallback(() => w.houseColRef.current, [w.houseColRef]);
  usePhysicsDebug(physics);
  const { layout, terrain, doors } = w;

  const cameraOffset = useMemo(() => {
    if (!layout) return null;
    const [zx, zz] = layout.dirZ, [xx, xz] = layout.dirX;
    // Cutscene: low under the canopy, looking along the platform at the door.
    return cutscene
      ? new THREE.Vector3(zx * 7.5 - xx * 9, 3.6, zz * 7.5 - xz * 9)
      : new THREE.Vector3(zx * 9 - xx * 5, 7, zz * 9 - xz * 5);
    // Only on first placement.
  }, [layout]);

  // ------------------------------------------------------------ intro
  // New players start in the train door.
  useEffect(() => {
    if (layout && cutscene) {
      const door = toWorld(layout, [INTRO_DOOR_X, 1.75]);
      positionRef.current.set(door[0], 0.55, door[1]);
    }
  }, [layout]);
  // A save that points somewhere no longer reachable (into a building or a
  // pond, off the map, Savio) starts at the station's town door instead.
  const rescued = useRef(false);
  useEffect(() => {
    const { world, collider, doors: d, placed, water } = w;
    if (rescued.current || cutscene || inJail || !world || !collider || !d || !placed || !water) return;
    rescued.current = true;
    const p: WorldXZ = [positionRef.current.x, positionRef.current.z];
    const bounds = worldBounds(world);
    const savio = placed.savio.centre;
    const bad = needsRescue(p, {
      blocked: (q) => collider.isBlocked(q) || w.extraBlocked(q),
      inBounds: (q) => inBounds(bounds, q),
      offLimits: SAVIO_TRAVEL_ENABLED ? undefined : (q) => Math.hypot(q[0] - savio[0], q[1] - savio[1]) < SAVIO_RESCUE_RADIUS,
    });
    if (!bad) return;
    const door = d['station-town'];
    const at: WorldXZ = [door.at[0] + door.outward[0] * 4, door.at[1] + door.outward[1] * 4];
    positionRef.current.set(at[0], w.groundHeight(at), at[1]);
    onMove(worldToLngLat(at));
  }, [w, cutscene, inJail, onMove]);
  const finishIntro = useCallback(
    (p: WorldXZ) => {
      setCutscene(false);
      setLine(null);
      setPlayerVisible(true);
      onIntroDone(worldToLngLat(p));
    },
    [onIntroDone],
  );
  const skip = () => {
    if (clockRef.current < INTRO_TIMES.end) clockRef.current = INTRO_TIMES.end;
  };

  // ------------------------------------------------------------ scene changes
  const teleport = useCallback(
    (sceneId: SceneId, p: WorldXZ) => {
      setFading(true);
      setRoute([]);
      window.setTimeout(() => {
        setScene(sceneId);
        const y = sceneId === 'world' && layout ? stationGroundHeight(layout, p, terrain ? terrain.groundAt(p[0], p[1]) : 0) : 0;
        positionRef.current.set(p[0], y, p[1]);
        if (sceneId === 'world') onMove(worldToLngLat(p));
        window.setTimeout(() => setFading(false), 150);
      }, 300);
    },
    [layout, terrain, onMove],
  );
  /** Where leaving your home puts you (the door of the house you went into). */
  const homeExitRef = useRef<() => WorldXZ | null>(() => null);
  const goTo = useCallback(
    (link: Link) => {
      if (link.scene === 'world' && link.door === 'home') {
        const p = homeExitRef.current();
        if (p) teleport('world', p);
        return;
      }
      if (link.scene === 'world') {
        const d = doors?.[link.door];
        if (!d) return;
        teleport('world', [d.at[0] + d.outward[0] * 2, d.at[1] + d.outward[1] * 2]);
      } else {
        const ex = INTERIORS[link.scene].exits.find((e) => e.id === link.exit);
        if (ex) teleport(link.scene, ex.spawn);
      }
    },
    [doors, teleport],
  );

  // ------------------------------------------------------------ game systems
  const escapeMash = useEscapeMash(setDialogue);
  /** Open Kerava-Pörssi window and its tab. */
  const [porssi, setPorssi] = useState<'board' | 'npc' | null>(null);
  const ctx: GameCtx = {
    player,
    dispatch,
    scene,
    dialogue,
    cutscene,
    fading,
    positionRef,
    clockRef,
    setRoute,
    setToast,
    setDialogue,
    setFading,
    setPlayerVisible,
    say: (speaker, text, options, note) => setDialogue({ speaker, text, options, note }),
    close: () => setDialogue(null),
    teleport,
    goTo,
    escape: escapeMash.start,
  };
  const jailbreak = useJailbreak(ctx, jailStep, jailLive, holdingRef);
  const cooking = useCooking(ctx);
  const training = useTraining(ctx, !!cooking.cooking);
  const transit = useTransit(ctx, w.busStops, w.trainStops);
  const shop = useShop(ctx);
  const graffiti = useGraffiti(ctx, w, npcLive, shop.toPutka);
  const stash = useStashes(ctx, shop.toPutka);
  const roina = useRoina(ctx);
  const crafting = useCrafting(ctx);
  const home = useHome(ctx, w, crafting.openBench);
  homeExitRef.current = home.exitPoint;
  const building = useBuilding(ctx, w, crafting.openBench);
  const barber = useBarber(ctx, color);
  usePolicePatrol(ctx, { doors, alert: shop.alert, occupied: training.busy || transit.riding || !!stash.chase || !!graffiti.painting, toPutka: shop.toPutka });
  // NPC talk walks you up to the NPC with the click handler defined below.
  const groundClickRef = useRef<(p: WorldXZ) => void>(() => {});
  const talk = useNpcTalk(ctx, { npcs: w.npcs, npcLive, blocked: training.busy || transit.riding, walkTo: (p) => groundClickRef.current(p), stash });

  // Leaving a scene: an unpaid basket stays in the shop, panels close.
  const prevScene = useRef(scene);
  useEffect(() => {
    if (prevScene.current === scene) return;
    const left = prevScene.current;
    prevScene.current = scene;
    shop.leaveScene(left);
    cooking.setAtCook(null);
    talk.pendingTalk.current = null;
  }, [scene, shop.basket]);

  // ------------------------------------------------------------ clicks and arrival
  /** Clicks, keys and steering are ignored while true (cutscene, dialogue, training, riding, painting, chase). */
  const drive = useDriving(ctx, w);
  const fishing = useFishing(ctx, w);
  const gathering = useGathering(ctx, w);
  const traffic = useTraffic(ctx, w, drive, shop.toPutka, training.busy || transit.riding || !!stash.chase || !!graffiti.painting || !!escapeMash.mash);
  const inputLocked = !!porssi || cutscene || !!dialogue || fading || training.busy || transit.riding || !!graffiti.painting || !!stash.chase || !!talk.gang || !!building.job || !!escapeMash.mash || drive.driving || !!fishing.session || !!gathering.session || !!crafting.job;
  /** Close all open panels when the player walks off. */
  const closePanels = () => {
    transit.setAtBusStop(null);
    transit.setAtTrain(null);
    barber.setBarberDraft(null);
    training.setAtStation(null);
    training.setAtPool(false);
    training.setAtDrill(null);
    training.setCarrying(null);
    shop.setAtShelf(null);
    shop.setPicked(null);
    shop.setAtTill(false);
  };
  const drops = usePackageDrops(ctx, w, !cutscene);
  const interaction = useInteraction(
    ctx,
    w,
    {
      jailStep,
      carrying: training.carrying,
      currentLook: barber.currentLook,
      putkaUntil: shop.putkaUntil,
      stashTaken: stash.stashTaken,
      chase: stash.chase,
      talkToJonne: jailbreak.talkToJonne,
      escaped: jailbreak.escaped,
      setAtBusStop: transit.setAtBusStop,
      setAtTrain: transit.setAtTrain,
      takeStash: stash.takeStash,
      setAtCook: cooking.setAtCook,
      talkToPete: roina.talkToPete,
      arriveAtStation: training.arriveAtStation,
      setAtPool: training.setAtPool,
      setAtDrill: training.setAtDrill,
      setBarberDraft: barber.setBarberDraft,
      setAtShelf: shop.setAtShelf,
      setAtTill: shop.setAtTill,
      talkAtPoliceDesk: () => shop.talkAtPoliceDesk(stash.policeDeskOptions),
      usePlot: building.usePlot,
      openPorssi: setPorssi,
      drop: drops.drop,
      openDrop: drops.openDrop,
      extraSpots: [...drive.spots, ...traffic.stealSpots, ...fishing.spotsList, ...gathering.spots, ...home.doorSpots],
      interiorSpots: home.roomSpots,
      plotsOwned: building.owned,
    },
    {
      locked: inputLocked,
      closePanels,
      route,
      onMove,
      onArrived: talk.arrived,
    },
  );
  // A stable handle on the latest click handler: the memoised map layers keep it and never re-render for it.
  groundClickRef.current = interaction.onGroundClick;
  const onGroundClick = useCallback((p: WorldXZ) => groundClickRef.current(p), []);
  const npcClickRef = useRef(talk.onNpcClick);
  npcClickRef.current = talk.onNpcClick;
  const onNpcClick = useCallback((n: Npc) => npcClickRef.current(n), []);

  // ------------------------------------------------------------ keyboard + mouse-look controls
  const controlRef = useRef(createControls());
  useParkourZones({ w, inWorld: scene === 'world' && !cutscene, positionRef, setToast });
  const parkour = useParkourChallenges({ w, inWorld: scene === 'world' && !cutscene, positionRef, controlRef, blocked: inputLocked });
  const [pointerLocked, setPointerLocked] = useState(false);
  const [nearSpot, setNearSpot] = useState(false);
  const useNearestRef = useRef(interaction.useNearest);
  useNearestRef.current = interaction.useNearest;
  const nearestRef = useRef(interaction.nearest);
  nearestRef.current = interaction.nearest;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key.toLowerCase() === 'e') useNearestRef.current();
    };
    window.addEventListener('keydown', key);
    const id = window.setInterval(() => setNearSpot(!!nearestRef.current()), 300);
    return () => {
      window.removeEventListener('keydown', key);
      window.clearInterval(id);
    };
  }, []);
  // Give the mouse back whenever a menu, panel or dialogue needs it.
  useEffect(() => {
    const UI = '.dialogue, .porssi, .trade-win, .mash, .gym-hud, .shop-hud, .shelf-pop, .cook-list, .bus-hud, .panel, .graffiti, .ctx-menu';
    const check = () => {
      if (document.pointerLockElement && document.querySelector(UI)) document.exitPointerLock();
    };
    const obs = new MutationObserver(check);
    obs.observe(document.body, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, []);
  // ------------------------------------------------------------ right-click menu
  // Right-click anything to see what you can do with it. Using needs you to
  // stand close (movement is keys only); "Tarkastele" works from anywhere.
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; title: string; options: { text: string; onPick: () => void; disabled?: boolean }[] } | null>(null);
  const onContext = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    e.nativeEvent.preventDefault();
    const locked = !!document.pointerLockElement;
    openContextAt([e.point.x, e.point.z], locked ? window.innerWidth / 2 + 12 : e.nativeEvent.clientX, locked ? window.innerHeight / 2 + 12 : e.nativeEvent.clientY);
  };
  const openContextAt = (p: WorldXZ, x: number, y: number) => {
    if (inputLocked) return;
    const here: WorldXZ = [positionRef.current.x, positionRef.current.z];
    const far = (d: number) => `Liian kaukana (${Math.round(d)} m), kävele lähemmäs`;
    // other players first, then NPCs
    for (const r of online.live.current.values()) {
      if (r.scene === scene && dist([r.rx, r.rz], p) < 1.2) return openRemoteMenu(r.id, x, y);
    }
    let npc: (typeof w.npcs)[number] | null = null, nd = 1.6;
    if (inWorld)
      for (const n of w.npcs) {
        const at = npcLive.current.get(n.id)?.p ?? n.at;
        if (!at) continue;
        const d = dist(at, p);
        if (d < nd) { npc = n; nd = d; }
      }
    if (npc) {
      const n = npc;
      const at = npcLive.current.get(n.id)?.p ?? n.at!;
      const d = dist(at, here);
      setCtxMenu({
        x, y, title: speakerName(n),
        options: [
          { text: d < USE_REACH ? '💬 Puhu' : `💬 ${far(d)}`, disabled: d >= USE_REACH, onPick: () => talk.onNpcClick(n) },
          { text: '🔍 Tarkastele', onPick: () => setToast(describeNpc(n, levelFromXp(player?.skills.strength?.xp ?? 0), levelFromXp(player?.skills.martial?.xp ?? 0))) },
        ],
      });
      return;
    }
    const sp = interaction.spotAt(p);
    if (!sp) return setCtxMenu(null);
    const d = dist(sp.at, here);
    setCtxMenu({
      x, y, title: sp.label ?? 'Kohde',
      options: [
        { text: d < USE_REACH ? '✋ Käytä' : `✋ ${far(d)}`, disabled: d >= USE_REACH, onPick: () => onGroundClick(sp.at) },
        { text: '🔍 Tarkastele', onPick: () => setToast(sp.info ?? sp.label ?? 'Ei mitään erikoista.') },
      ],
    });
  };
  useEffect(() => {
    // the browser's own menu never opens over the game
    const block = (e: MouseEvent) => { if ((e.target as HTMLElement | null)?.closest?.('.game-world')) e.preventDefault(); };
    window.addEventListener('contextmenu', block);
    return () => window.removeEventListener('contextmenu', block);
  }, []);

  const onSteerStart = useCallback(() => {
    setRoute([]);
    closePanels();
    setCtxMenu(null);
  }, [closePanels]);
  const onSteerEnd = (p: WorldXZ) => {
    if (scene === 'world') onMove(worldToLngLat(p));
  };

  // ------------------------------------------------------------ player
  const interiorCollider = useMemo(() => {
    if (scene === 'world') return null;
    const def = INTERIORS[scene];
    let solids = scene === 'prison' && jailStep < JAILBREAK_STEP.escape ? [...def.solids, PLAYER_BARS] : def.solids;
    if (scene === 'police' && shop.putkaUntil !== null) solids = [...solids, POLICE_BARS];
    if (scene === 'home') solids = [...solids, ...home.solids];
    return new RectCollider(solids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, jailStep, shop.putkaUntil, JSON.stringify(home.solids)]);
  const appearance = player?.appearance;
  const strengthLv = levelFromXp(player?.skills.strength?.xp ?? 0);
  const { fat: bodyFat, muscle: bodyMuscle } = bodyShape(player?.body, strengthLv);
  const shape = useMemo(() => ({ fat: bodyFat, muscle: bodyMuscle }), [bodyFat, bodyMuscle]);
  const outfit = useMemo(() => playerOutfit(color, appearance, shape), [color, appearance, shape]);

  // ------------------------------------------------------------ shared world (when logged in online)
  const account = useOnlineAccount();
  const myLook = useMemo(() => appearanceToLook(appearance, color, shape), [appearance, color, shape]);
  const online = useOnline({ character: account.character, enabled: introDone || !cutscene, positionRef, scene, look: myLook, setToast });
  useSoundscape({
    scene,
    cutscene,
    toast,
    dialogueOpen: !!dialogue,
    lifting: !!training.gymActive,
    swimming: training.swimT0 !== null,
    drilling: !!training.fightActive,
    cooking: !!cooking.cooking,
    painting: !!graffiti.painting,
    policeComing: graffiti.policeAt !== null,
    building: !!building.job,
    mash: escapeMash.mash,
    gang: !!talk.gang,
    chase: !!stash.chase,
    drop: drops.drop,
    busRiding: transit.riding,
    trainRide: !!transit.trainRide,
    chatCount: online.chat.length ? online.chat[online.chat.length - 1]!.key + 1 : 0,
    lastChatMine: !!online.chat[online.chat.length - 1]?.mine,
    tradeIncoming: !!online.incoming,
    clockRef,
    positionRef,
  });
  const remoteGround = useCallback((x: number, z: number) => (scene === 'world' ? w.groundHeight([x, z]) : 0), [scene, w.groundHeight]);
  const openRemoteMenu = (id: string, x: number, y: number) => {
    const r = online.live.current.get(id);
    if (!r || inputLocked) return;
    const locked = !!document.pointerLockElement;
    const d = Math.hypot(r.rx - positionRef.current.x, r.rz - positionRef.current.z);
    setCtxMenu({
      x: locked ? window.innerWidth / 2 + 12 : x,
      y: locked ? window.innerHeight / 2 + 12 : y,
      title: `${r.name} · taso ${r.level}`,
      options: [
        { text: d <= TRADE.maxDistanceM ? '🤝 Käy kauppaa' : `🤝 Liian kaukana (${Math.round(d)} m)`, disabled: d > TRADE.maxDistanceM || !!online.trade, onPick: () => online.requestTrade(id) },
        { text: '🔍 Tarkastele', onPick: () => setToast(`${r.name}: toinen pelaaja, taso ${r.level}.`) },
      ],
    });
  };

  useDebugHook({
    w, scene, cutscene, dispatch, positionRef, jailLive, holdingRef, npcLive, goTo, teleport, setRoute,
    talkToJonne: jailbreak.talkToJonne, onGroundClick, onNpcClick: talk.onNpcClick, spots: interaction.spots, lootTaken: interaction.lootTaken,
    shop, graffiti, transit, stash, openContextAt, controlRef, clockRef,
  });

  const markersRef = useRef<() => MinimapMarker[]>(() => []);
  markersRef.current = () => {
    const out: MinimapMarker[] = [{ x: MARKET.at.x, z: MARKET.at.z, kind: 'porssi' }];
    if (drops.drop) out.push({ x: drops.drop.x, z: drops.drop.z, kind: 'drop' });
    const pr = parkour.active;
    const gate = pr?.course.gates[pr.next];
    if (gate) out.push({ x: gate.x, z: gate.z, kind: 'gate' });
    else if (!pr) for (const c of parkour.courses) out.push({ x: c.start.x, z: c.start.z, kind: 'course' });
    const p = positionRef.current;
    for (const c of traffic.carsRef.current)
      if (c.police && (traffic.police.current.pursuers.has(c.id) || Math.hypot(c.x - p.x, c.z - p.z) < 250)) out.push({ x: c.x, z: c.z, kind: 'police' });
    if (state.player?.car && drive.ride !== 'own') out.push({ x: drive.carRef.current.x, z: drive.carRef.current.z, kind: 'car' });
    if (online.status === 'online') for (const r of online.live.current.values()) if (r.scene === 'world') out.push({ x: r.rx, z: r.rz, kind: 'player' });
    return out;
  };

  const speaker = line?.speaker === 'inspector' ? INSPECTOR_NAME : line?.speaker === 'player' ? playerName : null;
  const inWorld = scene === 'world';

  return (
    <div className={`game-world${cutscene ? ' is-cutscene' : ''}`}>
      <Canvas
        shadows="percentage"
        dpr={highQuality ? [1, 2] : [1, 1.25]}
        gl={{ antialias: !highQuality, powerPreference: 'high-performance' }}
        camera={{ fov: 45, near: 0.3, far: 9000, position: [startXZ[0] - 12, 9, startXZ[1] + 14] }}
      >
        <Clock clockRef={clockRef} />
        <Atmosphere followRef={positionRef} high={highQuality} indoor={!inWorld} clockRef={clockRef} />
        <AudioDirector scene={scene} layout={layout ?? null} clockRef={clockRef} positionRef={positionRef} dim={cutscene || !!porssi} />
        {highQuality && <Effects />}
        <group onContextMenu={onContext}>

        {w.ready && (
          <group visible={inWorld}>
            <GameMap w={w} clouds={clouds} xray={xray} highQuality={highQuality} cutscene={cutscene} playerRef={positionRef} clockRef={clockRef} busRun={transit.busRun} onGroundClick={onGroundClick} />
            <NPCLayer npcs={w.npcs} live={npcLive} terrain={terrain!} cutscene={cutscene} clockRef={clockRef} playerRef={positionRef} talkingId={talk.talkingId} onTalk={onNpcClick} />
            <PorssiPavilion groundAt={remoteGround} playerRef={positionRef} onUse={(tab) => interaction.onGroundClick(tab === 'npc' ? PORSSI_STALL : PORSSI_COUNTER)} />
            {drive.lot && <CarLot lot={drive.lot} groundAt={(x, z) => w.groundHeight([x, z])} />}
            {state.player?.car && (
              <DrivableCar
                key={`${state.player.car.model}${state.player.car.color}`}
                color={state.player.car.color}
                model={CAR_MODELS[state.player.car.model]}
                stateRef={drive.carRef}
                driving={drive.ride === 'own'}
                controlRef={controlRef}
                positionRef={positionRef}
                groundHeight={(x, z) => w.groundHeight([x, z])}
                blocked={traffic.blockedWithTraffic}
                onCrash={drive.onCrash}
                onSpeed={drive.onSpeed}
              />
            )}
            {drive.stolen && (
              <DrivableCar
                key={`stolen${drive.stolen.model}${drive.stolen.color}${drive.stolen.body}`}
                color={drive.stolen.color}
                body={drive.stolen.body}
                model={CAR_MODELS[drive.stolen.model]}
                stateRef={drive.stolenRef}
                driving={drive.ride === 'stolen'}
                controlRef={controlRef}
                positionRef={positionRef}
                groundHeight={(x, z) => w.groundHeight([x, z])}
                blocked={traffic.blockedWithTraffic}
                onCrash={drive.onCrash}
                onSpeed={drive.onSpeed}
              />
            )}
            <GatheringLayer quarries={w.quarries} minedIds={gathering.minedIds} trees={w.trees} groundAt={(x, z) => w.groundHeight([x, z])} />
            <FishingLayer session={fishing.session} spots={fishing.spots} playerRef={positionRef} waterY={(p) => w.groundHeight(p)} />
            {traffic.lanes.length > 0 && (
              <TrafficLayer
                key={traffic.roster}
                lanes={traffic.lanes}
                carsRef={traffic.carsRef}
                police={traffic.police}
                playerRef={positionRef}
                groundHeight={(x, z) => w.groundHeight([x, z])}
                blocked={drive.blocked}
              />
            )}
            {drops.drop && <PackageDropModel drop={drops.drop} clockRef={clockRef} onClick={() => onGroundClick([drops.drop!.x, drops.drop!.z])} />}
            {w.terrain && <ChallengeMarkers courses={parkour.courses} run={parkour.active} next={parkour.hud.run?.gate ?? 0} groundAt={(x, z) => w.terrain!.groundAt(x, z)} />}
            <WorldObjects w={w} pieces={graffiti.pieces} stashTaken={stash.stashTaken} lootTaken={interaction.lootTaken} owned={building.owned} cutscene={cutscene} playerRef={positionRef} onGroundClick={onGroundClick} />
            <QuestLayer
              w={w}
              jailStep={jailStep}
              chase={stash.chase}
              gang={talk.gang}
              cutscene={cutscene}
              playerRef={positionRef}
              clockRef={clockRef}
              scriptRef={scriptRef}
              onGroundClick={onGroundClick}
              onLine={setLine}
              onVisible={setPlayerVisible}
              onIntroDone={finishIntro}
            />
            {cameraOffset && <PlaceCamera offset={cameraOffset} follow={positionRef} />}
          </group>
        )}

        {scene !== 'world' && (
          <InteriorScene
            scene={scene}
            shop={shop.shop}
            jailStep={jailStep}
            putkaUntil={shop.putkaUntil}
            gymPairs={training.gymPairs}
            gymActive={training.gymActive}
            swimT0={training.swimT0}
            fightActive={training.fightActive}
            outfit={outfit}
            clockRef={clockRef}
            playerRef={positionRef}
            holdingRef={holdingRef}
            jailLive={jailLive}
            guardsFrozen={!!dialogue || fading}
            onCaught={jailbreak.onCaught}
            onFiled={jailbreak.onFiled}
            onGroundClick={onGroundClick}
            homeFurniture={home.furniture}
            homeColor={home.state?.color}
            shelf={{
              shelves: shop.shop?.shelves ?? [],
              picked: shop.picked,
              atShelfId: shop.atShelf?.id ?? null,
              inBasket: shop.basket,
              onPick: (s, itemId) => {
                onGroundClick(s.at);
                shop.setPicked({ shelfId: s.id, itemId });
              },
              onBasket: shop.toBasket,
              onSteal: shop.stealItem,
            }}
          />
        )}

          {online.status === 'online' && <RemotePlayers roster={online.roster} live={online.live} scene={scene} groundAt={remoteGround} onClick={openRemoteMenu} />}
        </group>
        {online.status === 'online' && <SelfBubble bubbleRef={online.myBubble} positionRef={positionRef} />}
        <Player
          color={color}
          appearance={appearance}
          shape={shape}
          positionRef={positionRef}
          scriptRef={scriptRef}
          route={route}
          collider={inWorld ? w.collider : interiorCollider}
          groundHeight={w.groundHeight}
          groundBelow={w.groundBelow}
          extraBlocked={w.extraBlocked}
          solids={inWorld ? w.solids : undefined}
          visible={playerVisible}
          auraVisible={playerVisible && !cutscene}
          karma={player?.karma ?? 0}
          markerY={inWorld ? positionRef.current.y : 0}
          held={gathering.session ? { handL: ITEMS[gathering.session.tool.item]?.hands === 2 ? gathering.session.tool.item : player?.equipment.handL, handR: gathering.session.tool.item } : { handL: player?.equipment.handL, handR: player?.equipment.handR }}
          onArrive={interaction.onArrive}
          controlRef={controlRef}
          canSteer={!inputLocked && !parkour.hold}
          onSteerStart={onSteerStart}
          onSteerEnd={onSteerEnd}
          onLockChange={setPointerLocked}
          onMoveEvents={inWorld ? parkour.onMove : undefined}
          resetPoint={parkour.resetPoint}
          physics={inWorld ? physics : null}
          houses={housesOf}
          activity={fishing.session ? { face: fishing.session.spot.water, pose: 'fish' } : gathering.session ? { face: gathering.session.at, pose: gathering.session.src.skill === 'mining' ? 'mine' : 'chop', period: gathering.session.tool.swing } : null}
        />
      </Canvas>
      {pointerLocked && !cutscene && <div className="crosshair" aria-hidden />}
      {ctxMenu && (
        <div className="ctx-backdrop" onClick={() => setCtxMenu(null)} onContextMenu={(e) => { e.preventDefault(); setCtxMenu(null); }}>
          <div className="ctx-menu" style={{ left: ctxMenu.x, top: ctxMenu.y }} onClick={(e) => e.stopPropagation()}>
            <div className="ctx-menu__title">{ctxMenu.title}</div>
            {ctxMenu.options.map((o) => (
              <button key={o.text} type="button" disabled={o.disabled} onClick={() => { setCtxMenu(null); o.onPick(); }}>
                {o.text}
              </button>
            ))}
          </div>
        </div>
      )}
      {escapeMash.mash && <EscapeMash mash={escapeMash.mash} onPress={escapeMash.press} />}
      {building.job && (
        <div className="build-progress">
          <div>🔨 {building.job.name}…</div>
          <div className="build-progress__bar"><span style={{ width: `${Math.round(building.progress * 100)}%` }} /></div>
        </div>
      )}
      {crafting.job && (
        <div className="build-progress">
          <div>🛠️ {ITEMS[crafting.job.recipe.out]?.name ?? crafting.job.recipe.out}{crafting.job.left ? ` (vielä ${crafting.job.left})` : ''}… <small>Esc lopettaa</small></div>
          <div className="build-progress__bar"><span style={{ width: `${Math.round(crafting.progress * 100)}%` }} /></div>
        </div>
      )}
      {!cutscene && nearSpot && !inputLocked && <div className="use-prompt"><kbd>E</kbd> Käytä</div>}

      {inWorld && !cutscene && <ChallengeHud s={parkour.hud} />}
      {training.fightActive?.total ? <BoutHud f={training.fightActive} /> : null}
      {gathering.session && <GatherHud session={gathering.session} level={gathering.level} onStop={gathering.stop} />}
      {fishing.session && <FishingHud session={fishing.session} level={fishing.level} onStop={fishing.stop} onStrike={fishing.strike} />}
      {drive.driving && (
        <div className="speedo">
          <b>{kmh(drive.speed)}</b> km/h
          <span>E: nouse autosta · välilyönti: käsijarru</span>
        </div>
      )}
      {inWorld && !cutscene && w.world && <Minimap world={w.world} positionRef={positionRef} controlRef={controlRef} markersRef={markersRef} clockRef={clockRef} />}
      {porssi && <PorssiWindow online={online} tab={porssi} onClose={() => setPorssi(null)} />}
      {!cutscene && <OnlineHud online={online} playerCount={online.roster.filter((id) => online.live.current.get(id)?.scene === scene).length} />}
      <GameHUD
        world={w.world}
        player={player}
        scene={scene}
        cutscene={cutscene}
        line={line}
        speaker={speaker}
        onSkip={skip}
        dialogue={dialogue}
        toast={toast}
        fading={fading}
        jailStep={jailStep}
        jailLive={jailLive}
        holdingRef={holdingRef}
        onVisit={jailbreak.visit}
        clockRef={clockRef}
        busStops={w.busStops}
        trainStops={w.trainStops}
        transit={transit}
        training={training}
        barber={barber}
        shop={shop}
        graffiti={graffiti}
        cooking={cooking}
      />
    </div>
  );
}
