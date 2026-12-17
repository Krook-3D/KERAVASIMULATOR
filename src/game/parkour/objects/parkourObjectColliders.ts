import type { PropCollider } from '../../world/propCollider';
import { OBJ_SURFACE } from './parkourObjectDefinitions';
import type { WorldPart } from './parkourObjectGeometry';

/**
 * Parts as solids: boxes and posts in the prop collider, with their real
 * bottoms and tops and their surface. The movement, the parkour senses and
 * the Rapier world (built from the prop collider's shapes) all see the same
 * solids, so what you can vault is decided by the shape alone.
 */
export function addParkourColliders(c: PropCollider, parts: readonly WorldPart[]): void {
  for (const p of parts) {
    const mat = OBJ_SURFACE[p.mat];
    if (p.shape === 'cyl') c.circle(p.x, p.z, p.w / 2, p.top, p.bottom, mat);
    else c.box(p.x, p.z, p.w / 2, p.d / 2, p.yaw, p.top, p.bottom, mat);
  }
}
