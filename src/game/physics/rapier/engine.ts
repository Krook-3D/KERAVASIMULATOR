import type RAPIER from '@dimforge/rapier3d-compat';

/**
 * The Rapier 3D engine (WebAssembly, bundled inline by the -compat build so
 * it loads the same way in the browser, in vite-node and in vitest). One
 * engine for the whole game: the world, the character controller and (next
 * phase) the ragdoll all use this module, never a second physics library.
 * It is imported on first use, so its ~2 MB stay out of the start-up bundle.
 */
export type Rapier = typeof RAPIER;

let ready: Promise<Rapier> | null = null;
let loaded: Rapier | null = null;

/** Loads the engine once; later calls get the same promise. */
export function loadRapier(): Promise<Rapier> {
  if (!ready) {
    ready = import('@dimforge/rapier3d-compat').then(async (m) => {
      const R = m.default;
      await R.init();
      loaded = R;
      return R;
    });
  }
  return ready;
}

/** The engine if it has loaded, else null (render code that can't wait). */
export function rapierIfLoaded(): Rapier | null {
  return loaded;
}
