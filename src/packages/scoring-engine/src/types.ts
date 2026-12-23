export type DeliveryKind =
  | 'normal'
  | 'noball'
  | 'wide'
  | 'bye'
  | 'legbye'
  | 'declared'
  | 'penalty';

export type DismissalType =
  | 'bowled'
  | 'caught'
  | 'caught_and_bowled'
  | 'lbw'
  | 'run_out'
  | 'stumped'
  | 'hit_wicket'
  | 'retired_out'
  | 'obstructing_field';

/** Format-specific rules profile. Never assume six-ball overs. */
export interface RulesConfig {
  ballsPerOver: number; // 6 standard, 5 for The Hundred
  /** Strike swaps at end of over only every N overs (Hundred: 2, i.e. ends change every 10 balls). */
  endSwapEveryOvers: number;
  /** Whether 1D/2D/3D declared runs consume a legal ball. CricketOS convention: yes (a declared-run delivery is a bowled ball). */
  declaredCountsAsLegalBall: boolean;
  /** Runs added as penalty for wide / no-ball (CricketOS convention: 1). */
  widePenalty: number;
  noBallPenalty: number;
  maxWickets: number; // normally players-1; pair cricket differs
  maxOvers?: number;
  /** After a no-ball the next delivery is a free hit: only run-out / obstructing the field can dismiss. */
  freeHitOnNoBall: boolean;
  /** Second innings: the innings ends as soon as the team reaches this total (first innings runs + 1). */
  target?: number;
}

export const STANDARD_RULES: RulesConfig = {
  ballsPerOver: 6,
  endSwapEveryOvers: 1,
  declaredCountsAsLegalBall: true,
  widePenalty: 1,
  noBallPenalty: 1,
  maxWickets: 10,
  freeHitOnNoBall: false,
};

export const HUNDRED_RULES: RulesConfig = {
  ...STANDARD_RULES,
  ballsPerOver: 5,
  endSwapEveryOvers: 2,
  maxOvers: 20,
};

export interface WicketInput {
  type: DismissalType;
  /** Defaults to striker. Run-outs may name the non-striker. */
  dismissedPlayerId?: string;
  fielderId?: string;
}

export interface DeliveryInput {
  idempotencyKey: string;
  kind: DeliveryKind;
  /**
   * Scorer-facing N: for normal = bat runs; for noball = runs in addition to the penalty;
   * for wide = additional runs beyond the penalty; for bye/legbye/declared/penalty = team runs.
   */
  runs: number;
  /** For no-ball only: how the N runs are classified. Default 'bat'. */
  noBallRunsType?: 'bat' | 'bye' | 'legbye';
  /** Whether the runs were a boundary (4/6) rather than completed running. Default inferred. */
  boundary?: boolean;
  /** Override number of runs actually run (overthrows, short runs). */
  completedRuns?: number;
  /** Scorer correction for exceptional cases. */
  forceStrikeSwap?: boolean;
  wicket?: WicketInput;
}

export interface InningsState {
  runs: number;
  wickets: number;
  legalBalls: number;
  deliveries: number; // all delivery events, legal or not
  striker: string | null;
  nonStriker: string | null;
  bowler: string | null;
  lastOverBowler: string | null;
  needsNewBatter: boolean;
  needsNewBowler: boolean;
  completed: boolean;
  /** The next delivery is a free hit (only when the rules enable it). */
  freeHit?: boolean;
  /** Batters who retired hurt and may return. */
  retiredHurt?: string[];
  /** Set when the innings was closed by hand (declaration, time, rain). */
  endedReason?: string;
  seen: string[]; // idempotency keys
}

export interface BallEvent {
  seq: number;
  idempotencyKey: string;
  kind: DeliveryKind;
  strikerBefore: string | null;
  nonStrikerBefore: string | null;
  bowlerId: string | null;
  batterRuns: number;
  teamRuns: number;
  noBallExtras: number;
  wideExtras: number;
  byes: number;
  legByes: number;
  penaltyRuns: number;
  declaredRuns: number;
  completedRuns: number;
  boundaryRuns: number;
  bowlerRuns: number;
  legal: boolean;
  overIndex: number;
  legalBallInOver: number | null;
  wicket: null | {
    type: DismissalType;
    dismissedPlayerId: string;
    fielderId?: string;
    bowlerCredited: boolean;
    wicketNumber: number;
  };
  strikerAfter: string | null;
  nonStrikerAfter: string | null;
  overCompleted: boolean;
  /** Present on events recorded after free hits were introduced. */
  freeHit?: boolean;
}

export class ScoringError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}
