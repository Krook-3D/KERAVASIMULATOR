/**
 * Physics materials: friction and bounciness per surface. Values are for a
 * body sliding or tumbling on them (the ragdoll, loose objects); the walking
 * controller is kinematic and doesn't slide on friction. Nothing in a town
 * bounces much, so restitution stays low everywhere: a body that lands on
 * concrete stays down instead of hopping.
 */
export type SurfaceMaterial = 'asphalt' | 'concrete' | 'brick' | 'metal' | 'wood' | 'grass' | 'gravel' | 'glass' | 'rubber' | 'body';

export interface MaterialProps {
  friction: number;
  restitution: number;
}

export const MATERIALS: Record<SurfaceMaterial, MaterialProps> = {
  asphalt: { friction: 0.9, restitution: 0.02 },
  concrete: { friction: 0.85, restitution: 0.03 },
  brick: { friction: 0.8, restitution: 0.03 },
  metal: { friction: 0.45, restitution: 0.08 },
  wood: { friction: 0.7, restitution: 0.05 },
  grass: { friction: 0.75, restitution: 0.01 },
  gravel: { friction: 0.8, restitution: 0.01 },
  glass: { friction: 0.35, restitution: 0.05 },
  rubber: { friction: 1.1, restitution: 0.2 },
  /** Clothes and skin on anything: grippy, dead. */
  body: { friction: 0.8, restitution: 0 },
};
