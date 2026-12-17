import type RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from './physicsWorld';
import { GROUPS } from './groups';

export interface SensorEvent {
  name: string;
  /** true on entering, false on leaving. */
  inside: boolean;
}

/**
 * Trigger volumes: named boxes the player's body can enter and leave (zones,
 * checkpoints, landing pads). Rapier reports the overlaps as collision
 * events after each fixed step; `drain` turns them into enter / leave events
 * by name. Sensors never push anything.
 */
export class SensorSet {
  private byHandle = new Map<number, string>();
  private inside = new Set<string>();

  constructor(private pw: PhysicsWorld) {}

  addBox(name: string, x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw = 0): RAPIER.Collider {
    const R = this.pw.R;
    const d = R.ColliderDesc.cuboid(hx, hy, hz)
      .setTranslation(x, y, z)
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
      .setSensor(true)
      .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS)
      // sensors against the kinematic player body: Rapier skips kinematic–fixed pairs unless asked
      .setActiveCollisionTypes(R.ActiveCollisionTypes.DEFAULT | R.ActiveCollisionTypes.KINEMATIC_FIXED);
    const c = this.pw.add(d, { kind: 'sensor', material: 'concrete', tag: name }, GROUPS.sensor);
    this.byHandle.set(c.handle, name);
    return c;
  }

  /** Is the player inside the named sensor (as of the last drain)? */
  has(name: string) {
    return this.inside.has(name);
  }

  /** Reads the world's collision events since the last call. */
  drain(): SensorEvent[] {
    const out: SensorEvent[] = [];
    this.pw.events.drainCollisionEvents((h1, h2, started) => {
      const name = this.byHandle.get(h1) ?? this.byHandle.get(h2);
      if (name === undefined) return;
      if (started) this.inside.add(name);
      else this.inside.delete(name);
      out.push({ name, inside: started });
    });
    return out;
  }
}
