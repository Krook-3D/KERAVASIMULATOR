import { useEffect, useRef, useState } from 'react';
import { loadRapier } from '../../../game/physics/rapier/engine';
import { PlayerPhysics } from '../../../game/physics/rapier/playerPhysics';
import { stationGroundHeight } from '../../../game/world/station';
import type { WorldSetup } from './useWorldSetup';

/**
 * The outdoor Rapier world for the player, built once the town is known
 * (buildings, props, bridges) and freed when it changes. Null until the
 * engine has loaded; the player falls back to the column checks meanwhile.
 * Going indoors and back doesn't rebuild it: the heights come from the
 * terrain and the station layout, not from the scene-dependent callbacks.
 */
export function usePlayerPhysics(w: WorldSetup): PlayerPhysics | null {
  const [phys, setPhys] = useState<PlayerPhysics | null>(null);
  const { ready, terrain, collider, propCollider, layout } = w;
  const rulesRef = useRef(w.extraBlocked);
  rulesRef.current = w.extraBlocked;
  useEffect(() => {
    if (!ready || !terrain || !collider || !layout) return;
    let alive = true;
    let made: PlayerPhysics | null = null;
    const at = (x: number, z: number, y: number) => stationGroundHeight(layout, [x, z], terrain.groundBelow(x, z, y));
    loadRapier().then((R) => {
      if (!alive) return;
      made = new PlayerPhysics(R, {
        buildings: collider.solids(),
        props: propCollider.shapes(),
        crossings: terrain.crossings,
        floor: (x, z) => at(x, z, -1e6),
        high: (x, z) => at(x, z, 1e6),
        rules: (x, z, fx, fz) => rulesRef.current([x, z], [fx, fz], true),
      });
      setPhys(made);
    });
    return () => {
      alive = false;
      setPhys(null);
      // a frame may still be using it: free it once React has moved on
      const old = made;
      if (old) setTimeout(() => old.free(), 1000);
    };
  }, [ready, terrain, collider, propCollider, layout]);
  return phys;
}
