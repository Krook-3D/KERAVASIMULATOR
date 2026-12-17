import type { MoveAction } from '../movement/movementController';

/**
 * Style points for moving well: every parkour move scores, moves strung
 * together without stopping build a chain whose multiplier grows, and
 * repeating the same move in a chain is worth less than mixing them up. A
 * chain is banked when you stop (on the ground, standing or walking, for a
 * moment); falling over loses it. Pure: fed moves and time, read the score.
 */

export const MOVE_POINTS: Partial<Record<MoveAction | 'rollLanding', number>> = {
  vault: 100,
  kong: 220,
  mantle: 60,
  climb: 120,
  wallClimb: 160,
  climbUp: 80,
  grab: 60,
  wallrun: 180,
  walljump: 160,
  slide: 110,
  rollLanding: 150,
};

/** Finnish names for the HUD. */
export const MOVE_NAMES: Record<string, string> = {
  vault: 'Holvaus',
  kong: 'Kong',
  mantle: 'Päälle',
  climb: 'Kiipeys',
  wallClimb: 'Seinä ylös',
  climbUp: 'Ylösnousu',
  grab: 'Tartunta',
  wallrun: 'Seinäjuoksu',
  walljump: 'Seinäponnistus',
  slide: 'Liuku',
  rollLanding: 'Kierähdys',
};

export const FLOW = {
  /** A chain stays alive this long after its last move (s), and ends after standing still this long (s). */
  keep: 2.6,
  still: 0.7,
  /** Each move in a chain adds this to the multiplier, up to `maxMult`. */
  multStep: 0.25,
  maxMult: 4,
  /** A move the same as one of the last two in the chain scores this fraction. */
  repeat: 0.5,
} as const;

export interface FlowMove {
  kind: string;
  points: number;
}

export class Flow {
  /** Points banked (s). */
  total = 0;
  /** The chain going on: its moves, raw points and when the last one was (s). */
  chain: FlowMove[] = [];
  chainPoints = 0;
  private last = -99;
  private stillFor = 0;
  /** Last chain banked or lost, for the HUD: its points (after the multiplier) and how it ended. */
  lastChain: { points: number; moves: number; lost: boolean; at: number } | null = null;

  get mult() {
    return Math.min(FLOW.maxMult, 1 + FLOW.multStep * Math.max(0, this.chain.length - 1));
  }

  /** A move happened at time t. Returns the points it added to the chain (before the multiplier). */
  add(kind: string, t: number): number {
    const base = MOVE_POINTS[kind as keyof typeof MOVE_POINTS];
    if (!base) return 0;
    const recent = this.chain.slice(-2).some((m) => m.kind === kind);
    const points = Math.round(base * (recent ? FLOW.repeat : 1));
    this.chain.push({ kind, points });
    this.chainPoints += points;
    this.last = t;
    this.stillFor = 0;
    return points;
  }

  /**
   * Time passes: `moving` is false while standing or walking slowly on the
   * ground. A chain ends (and is banked) when it has had no move for `keep`
   * seconds, or the body has stood still for `still` seconds.
   */
  step(t: number, dt: number, moving: boolean) {
    if (!this.chain.length) return;
    this.stillFor = moving ? 0 : this.stillFor + dt;
    if (t - this.last > FLOW.keep || this.stillFor > FLOW.still) this.bank(t);
  }

  /** Ends the chain and adds it to the total. */
  bank(t: number) {
    if (!this.chain.length) return 0;
    const pts = Math.round(this.chainPoints * this.mult);
    this.total += pts;
    this.lastChain = { points: pts, moves: this.chain.length, lost: false, at: t };
    this.chain = [];
    this.chainPoints = 0;
    return pts;
  }

  /** Fell over: the chain is lost. */
  lose(t: number) {
    if (!this.chain.length) return;
    this.lastChain = { points: Math.round(this.chainPoints * this.mult), moves: this.chain.length, lost: true, at: t };
    this.chain = [];
    this.chainPoints = 0;
  }
}
