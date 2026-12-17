/**
 * Collision groups (Rapier interaction groups: 16 membership bits, 16 filter
 * bits). Two colliders interact when each one's membership is in the
 * other's filter. Queries take the same kind of mask, so a query for "solid
 * things to stand on" leaves the terrain, the player and sensors out.
 */
export const LAYER = {
  /** Buildings, walls, props, parkour objects: things with a top and sides. */
  solid: 1 << 0,
  /** The streamed ground (heightfields) and bridge decks. */
  terrain: 1 << 1,
  /** The player's kinematic body (pushes dynamic things, triggers sensors). */
  player: 1 << 2,
  /** The capsule the character controller moves with: in no one's filter, so the solver never touches it. */
  playerQuery: 1 << 3,
  /** Ragdoll segments (next phase). */
  ragdoll: 1 << 4,
  /** Loose dynamic objects. */
  dynamic: 1 << 5,
  /** Trigger volumes (checkpoints, zones). */
  sensor: 1 << 6,
} as const;

/** Packs a membership and a filter into Rapier's 32-bit interaction groups. */
export const groups = (member: number, filter: number) => ((member & 0xffff) << 16) | (filter & 0xffff);

const WORLD = LAYER.solid | LAYER.terrain;

export const GROUPS = {
  solid: groups(LAYER.solid, LAYER.player | LAYER.ragdoll | LAYER.dynamic),
  terrain: groups(LAYER.terrain, LAYER.player | LAYER.ragdoll | LAYER.dynamic),
  player: groups(LAYER.player, WORLD | LAYER.dynamic | LAYER.sensor),
  playerQuery: groups(LAYER.playerQuery, 0),
  ragdoll: groups(LAYER.ragdoll, WORLD | LAYER.dynamic),
  dynamic: groups(LAYER.dynamic, WORLD | LAYER.player | LAYER.ragdoll | LAYER.dynamic),
  sensor: groups(LAYER.sensor, LAYER.player),
  /** Query masks (membership bits = what the query "is", filter = what it hits). */
  hitsWorld: groups(0xffff, WORLD),
  hitsSolids: groups(0xffff, LAYER.solid),
  hitsTerrain: groups(0xffff, LAYER.terrain),
  /** The character controller's obstacles: the world and loose objects. */
  characterObstacles: groups(0xffff, WORLD | LAYER.dynamic),
} as const;
