/**
 * The humanoid skeleton shared by the mesh builder and the animation: bone
 * names, parents and rest joint positions (model space, metres, height 1,
 * facing +z). Pure data, so animation can be computed and tested without a
 * mesh.
 */
export const BONE_NAMES = [
  'root',
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'upperArmL',
  'forearmL',
  'handL',
  'upperArmR',
  'forearmR',
  'handR',
  'thighL',
  'shinL',
  'footL',
  'thighR',
  'shinR',
  'footR',
] as const;
export type BoneName = (typeof BONE_NAMES)[number];

/** Rest (bind) positions of the joints in model space. */
export const REST_JOINTS = {
  root: [0, 0, 0],
  hips: [0, 0.95, 0],
  spine: [0, 1.07, -0.005],
  chest: [0, 1.25, -0.005],
  neck: [0, 1.48, -0.01],
  head: [0, 1.585, 0],
  upperArmL: [0.185, 1.415, -0.01],
  forearmL: [0.215, 1.135, -0.02],
  handL: [0.228, 0.885, 0.0],
  upperArmR: [-0.185, 1.415, -0.01],
  forearmR: [-0.215, 1.135, -0.02],
  handR: [-0.228, 0.885, 0.0],
  thighL: [0.092, 0.915, 0],
  shinL: [0.1, 0.5, 0.005],
  footL: [0.105, 0.085, -0.01],
  thighR: [-0.092, 0.915, 0],
  shinR: [-0.1, 0.5, 0.005],
  footR: [-0.105, 0.085, -0.01],
} satisfies Record<BoneName, [number, number, number]>;

export const BONE_PARENT: Partial<Record<BoneName, BoneName>> = {
  hips: 'root',
  spine: 'hips',
  chest: 'spine',
  neck: 'chest',
  head: 'neck',
  upperArmL: 'chest',
  forearmL: 'upperArmL',
  handL: 'forearmL',
  upperArmR: 'chest',
  forearmR: 'upperArmR',
  handR: 'forearmR',
  thighL: 'hips',
  shinL: 'thighL',
  footL: 'shinL',
  thighR: 'hips',
  shinR: 'thighR',
  footR: 'shinR',
};
