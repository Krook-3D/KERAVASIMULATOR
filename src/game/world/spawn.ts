import type { WorldXZ } from './projection';

/** How close to the (disabled) Savio station a saved spot counts as "in Savio". */
export const SAVIO_RESCUE_RADIUS = 450;

export interface SpawnCheck {
  /** Inside a building, on the rails, in the water… */
  blocked: (p: WorldXZ) => boolean;
  /** Inside the playable map. */
  inBounds: (p: WorldXZ) => boolean;
  /** Areas that are switched off (Savio while its train is off). */
  offLimits?: (p: WorldXZ) => boolean;
}

/**
 * Is a saved position no good to start from? An old save can point into a
 * building placed later, into a pond, off the map or to Savio, which no
 * longer has a way back. Then the player starts at the station instead.
 */
export function needsRescue(p: WorldXZ, c: SpawnCheck): boolean {
  if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return true;
  return !c.inBounds(p) || !!c.offLimits?.(p) || c.blocked(p);
}
