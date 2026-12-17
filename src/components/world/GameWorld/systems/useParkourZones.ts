import { useEffect, useRef, type MutableRefObject } from 'react';
import type * as THREE from 'three';
import { zoneAt, type ZoneId } from '../../../../game/parkour/objects';
import type { WorldSetup } from '../useWorldSetup';

/**
 * Says which parkour zone you just ran into (a toast with what it holds),
 * twice a second off the player's position; no React state per frame.
 * Debug: window.__keravaZones() lists zones, object counts and the current one.
 */
export function useParkourZones(opts: { w: WorldSetup; inWorld: boolean; positionRef: MutableRefObject<THREE.Vector3>; setToast: (t: string) => void }) {
  const { w, inWorld, positionRef } = opts;
  const toast = useRef(opts.setToast);
  toast.current = opts.setToast;
  const current = useRef<ZoneId | null>(null);
  useEffect(() => {
    const zones = w.parkour.zones;
    const win = window as unknown as { __keravaZones?: () => unknown };
    win.__keravaZones = () => ({
      current: current.current,
      objects: w.parkour.objects.length,
      parts: w.parkour.parts.length,
      stats: w.parkour.stats,
      zones: zones.map((z) => ({ id: z.id, at: z.at.map((v) => Math.round(v)), objects: w.parkour.objects.filter((o) => o.zone === z.id).length })),
      kinds: w.parkour.objects.reduce<Record<string, number>>((m, o) => ((m[o.kind] = (m[o.kind] ?? 0) + 1), m), {}),
      list: w.parkour.objects.map((o) => [o.kind, Math.round(o.x), Math.round(o.z), o.zone ?? '', +o.yaw.toFixed(3), +o.x.toFixed(2), +o.z.toFixed(2), o.v]),
    });
    if (!inWorld || !zones.length) {
      current.current = null;
      return () => delete win.__keravaZones;
    }
    const id = window.setInterval(() => {
      const p = positionRef.current;
      const z = zoneAt(zones, [p.x, p.z]);
      const was = current.current;
      current.current = z?.id ?? null;
      if (z && z.id !== was) toast.current(`🏃 Parkour-alue: ${z.name}. ${z.blurb}.`);
    }, 500);
    return () => {
      window.clearInterval(id);
      delete win.__keravaZones;
    };
  }, [w.parkour, inWorld, positionRef]);
}
