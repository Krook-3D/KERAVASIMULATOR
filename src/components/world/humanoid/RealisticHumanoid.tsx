import { useEffect, useMemo, useState, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { BONE_NAMES } from '../../../game/animation/rig';
import type { HumanBones } from './buildHumanoid';

/**
 * The realistic player model (public/models/kerava-runner.glb, built from
 * MakeHuman's CC0 data by tools/character). Its skeleton is the game's rig
 * with the same names and rest pose as the procedural humanoid, so the same
 * animation, ragdoll and held items drive it unchanged.
 */
export const RUNNER_URL = `${import.meta.env.BASE_URL}models/kerava-runner.glb`;

let loading: Promise<GLTF> | null = null;
let loaded: GLTF | null = null;
let failed = false;

function loadRunner(): Promise<GLTF> {
  loading ??= new GLTFLoader().loadAsync(RUNNER_URL).then((g) => {
    g.scene.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      // the skinned body moves far from its bind-pose bounds (rolls, ragdoll): never cull it
      m.frustumCulled = false;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat.name === 'skin') {
        // a touch of subsurface warmth and less plastic shine
        mat.roughness = 0.6;
        mat.envMapIntensity = 0.6;
      }
    });
    loaded = g;
    return g;
  });
  return loading;
}

/** The loaded model, or null while loading (or when it can't be loaded, or `?procedural=1`). */
export function useRunnerModel(): GLTF | null {
  const off = typeof window !== 'undefined' && (new URLSearchParams(window.location.search).has('procedural') || (window as unknown as { __keravaProcedural?: boolean }).__keravaProcedural);
  const [g, setG] = useState<GLTF | null>(off ? null : loaded);
  useEffect(() => {
    if (off || g || failed) return;
    let live = true;
    loadRunner()
      .then((m) => live && setG(m))
      .catch((e) => {
        failed = true;
        console.warn('kerava-runner.glb failed to load, using the procedural body', e);
      });
    return () => {
      live = false;
    };
  }, [off, g]);
  return off ? null : g;
}

/** One instance of the realistic model; its bones go to `bonesRef` like Humanoid's. */
export function RealisticHumanoid({ model, bonesRef, height = 1 }: { model: GLTF; bonesRef: MutableRefObject<HumanBones | null>; height?: number }) {
  const inst = useMemo(() => {
    const scene = cloneSkinned(model.scene);
    const bones = {} as HumanBones;
    scene.traverse((o) => {
      if ((o as THREE.Bone).isBone && (BONE_NAMES as readonly string[]).includes(o.name)) bones[o.name as keyof HumanBones] = o as THREE.Bone;
    });
    return { scene, bones };
  }, [model]);
  bonesRef.current = inst.bones;
  useEffect(
    () => () => {
      if (bonesRef.current === inst.bones) bonesRef.current = null;
    },
    [inst, bonesRef],
  );
  return height === 1 ? <primitive object={inst.scene} /> : (
    <group scale={[height, height, height]}>
      <primitive object={inst.scene} />
    </group>
  );
}
