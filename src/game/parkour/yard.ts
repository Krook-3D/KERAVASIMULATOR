import type { WorldXZ } from '../world/projection';

/**
 * Kerava's parkour training yard: a fenceless patch of concrete blocks, walls
 * and bars in the open park north of the station, one of each kind of
 * obstacle the moves are made for. Sizes are what the moves expect (see
 * moves.ts): waist-high walls to vault, a staircase of blocks to mantle, a
 * wall to pull up on, one to run up, a ledge to catch, a long wall to run
 * along, a bar to slide under and a gap to jump.
 */
export const YARD_AT: WorldXZ = [-30, 200];
/** Half size of the yard (m) along x and z. */
export const YARD_HALF: WorldXZ = [15, 11];

export type YardKind = 'concrete' | 'brick' | 'wood' | 'metal';

export interface YardBlock {
  id: string;
  /** Centre offset from YARD_AT, size along x and z, and height (m). */
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  /** Bottom above the ground (a bar you can pass under); 0 = standing on the ground. */
  base?: number;
  kind: YardKind;
  /** What it is for, shown on the yard's sign. */
  use?: string;
}

export const YARD_BLOCKS: YardBlock[] = [
  // a lane of three vaults, each a little higher
  { id: 'vault1', x: -10, z: -6, w: 3, d: 0.4, h: 0.9, kind: 'brick', use: 'Holvaa (Space juoksusta)' },
  { id: 'vault2', x: -10, z: -1.5, w: 3, d: 0.4, h: 1.1, kind: 'brick' },
  { id: 'vault3', x: -10, z: 3, w: 3, d: 0.6, h: 1.25, kind: 'brick' },
  // a box for kong vaults
  { id: 'kong', x: -4, z: -7, w: 2.4, d: 1.2, h: 1.0, kind: 'wood', use: 'Kong-holvi (F + Space täysillä)' },
  // a staircase of blocks: mantle up, mantle again
  { id: 'step1', x: -3.5, z: 0.5, w: 3, d: 3, h: 1.2, kind: 'concrete', use: 'Nouse päälle (Space)' },
  { id: 'step2', x: -3.5, z: 3.75, w: 3, d: 3.5, h: 2.2, kind: 'concrete' },
  // two platforms with a 3 m gap between
  { id: 'gapA', x: -11.5, z: 8.5, w: 3, d: 3, h: 1.0, kind: 'concrete', use: 'Hyppää rako (juoksuhyppy)' },
  { id: 'gapB', x: -5, z: 8.5, w: 3, d: 3, h: 1.0, kind: 'concrete' },
  // a wall to pull up on, a ledge too high for that (jump and catch it), a wall to run up
  { id: 'climb', x: 3, z: -7, w: 3.5, d: 2, h: 2.1, kind: 'concrete', use: 'Kiipeä (Space)' },
  { id: 'ledge', x: 3, z: -1.5, w: 3.5, d: 2, h: 2.8, kind: 'brick', use: 'Tartu reunaan (hyppää seinää kohti)' },
  { id: 'runup', x: 3, z: 4, w: 3.5, d: 2, h: 3.3, kind: 'concrete', use: 'Juokse seinää ylös (Space täysillä)' },
  // a long wall to run along
  { id: 'wallrun', x: 11.5, z: 0, w: 0.5, d: 18, h: 4.2, kind: 'brick', use: 'Seinäjuoksu (Shift + hyppy seinän vierestä)' },
  // a bar to slide under, on two posts
  { id: 'bar', x: 3, z: 9, w: 3.2, d: 0.2, h: 0.45, base: 1.0, kind: 'metal', use: 'Liu’u alta (C juoksusta)' },
  { id: 'postL', x: 1.3, z: 9, w: 0.16, d: 0.16, h: 1.45, kind: 'metal' },
  { id: 'postR', x: 4.7, z: 9, w: 0.16, d: 0.16, h: 1.45, kind: 'metal' },
];

/** A yard block placed in the world: centre, half sizes, bottom and top heights. */
export interface PlacedBlock extends YardBlock {
  cx: number;
  cz: number;
  bottom: number;
  top: number;
}

/** Blocks sink this far into the ground so slopes never show a gap under them. */
export const YARD_SINK = 0.5;

/** The blocks at their world positions, each standing on the ground under its centre. */
export function placeYard(groundAt: (x: number, z: number) => number, at: WorldXZ = YARD_AT): PlacedBlock[] {
  return YARD_BLOCKS.map((b) => {
    const cx = at[0] + b.x, cz = at[1] + b.z;
    const g = groundAt(cx, cz);
    const bottom = b.base ? g + b.base : g - YARD_SINK;
    return { ...b, cx, cz, bottom, top: (b.base ? g + b.base : g) + b.h };
  });
}

/** Inside the yard (plus a margin): kept clear of trees, plots and loot. */
export const inYard = ([x, z]: WorldXZ, margin = 0, at: WorldXZ = YARD_AT) =>
  Math.abs(x - at[0]) < YARD_HALF[0] + margin && Math.abs(z - at[1]) < YARD_HALF[1] + margin;
