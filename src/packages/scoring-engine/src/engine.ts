import {
  BallEvent,
  DeliveryInput,
  DismissalType,
  InningsState,
  RulesConfig,
  ScoringError,
} from './types.js';

export function startInnings(
  striker: string,
  nonStriker: string,
  bowler: string,
): InningsState {
  if (!striker || !nonStriker || !bowler) {
    throw new ScoringError('SETUP_INCOMPLETE', 'Striker, non-striker and bowler are required');
  }
  if (striker === nonStriker) {
    throw new ScoringError('SAME_BATTER', 'Striker and non-striker must differ');
  }
  return {
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    deliveries: 0,
    striker,
    nonStriker,
    bowler,
    lastOverBowler: null,
    needsNewBatter: false,
    needsNewBowler: false,
    completed: false,
    freeHit: false,
    retiredHurt: [],
    seen: [],
  };
}

const BOWLER_WICKETS: DismissalType[] = [
  'bowled',
  'caught',
  'caught_and_bowled',
  'lbw',
  'stumped',
  'hit_wicket',
];

/** Dismissals permitted on each delivery kind (rules-engine validation, not UI logic). */
function allowedDismissals(kind: DeliveryInput['kind'], freeHit = false): DismissalType[] | 'all' {
  // Free hit: the batter can only be run out or be out for obstructing the field.
  if (freeHit && kind !== 'declared' && kind !== 'penalty') return ['run_out', 'obstructing_field'];
  switch (kind) {
    case 'wide':
      return ['run_out', 'stumped', 'hit_wicket', 'obstructing_field'];
    case 'noball':
      return ['run_out', 'obstructing_field'];
    case 'normal':
    case 'bye':
    case 'legbye':
      return 'all';
    default:
      return ['retired_out'];
  }
}

export function applyDelivery(
  state: InningsState,
  input: DeliveryInput,
  rules: RulesConfig,
): { state: InningsState; event: BallEvent } {
  // Idempotency: a duplicate submission is rejected, never double counted.
  if (state.seen.includes(input.idempotencyKey)) {
    throw new ScoringError('DUPLICATE', 'Event already recorded');
  }
  if (state.completed) throw new ScoringError('INNINGS_COMPLETE', 'Innings is complete');
  if (state.needsNewBatter) throw new ScoringError('NEW_BATTER_REQUIRED', 'Select the incoming batter first');
  if (state.needsNewBowler) throw new ScoringError('NEW_BOWLER_REQUIRED', 'Select the next bowler first');
  if (!state.striker || !state.nonStriker || !state.bowler) {
    throw new ScoringError('SETUP_INCOMPLETE', 'Innings setup incomplete');
  }
  if (!Number.isInteger(input.runs) || input.runs < 0 || input.runs > 7) {
    throw new ScoringError('BAD_RUNS', 'Runs must be an integer between 0 and 7');
  }

  const n = input.runs;
  const isFreeHit = !!(rules.freeHitOnNoBall && state.freeHit);
  let batterRuns = 0, noBallExtras = 0, wideExtras = 0, byes = 0, legByes = 0;
  let penaltyRuns = 0, declaredRuns = 0, teamRuns = 0, bowlerRuns = 0;
  let legal = true;
  let boundary = false;
  let defaultCompleted = 0;

  switch (input.kind) {
    case 'normal':
      batterRuns = n;
      teamRuns = n;
      bowlerRuns = n;
      boundary = input.boundary ?? (n === 4 || n === 6);
      defaultCompleted = boundary ? 0 : n;
      break;
    case 'noball': {
      // CricketOS convention: No+N => team N + penalty. Illegal delivery.
      noBallExtras = rules.noBallPenalty;
      const type = input.noBallRunsType ?? 'bat';
      if (type === 'bat') batterRuns = n;
      if (type === 'bye') byes = n;
      if (type === 'legbye') legByes = n;
      teamRuns = n + noBallExtras;
      // Byes/leg-byes off a no-ball are not charged to the bowler beyond the no-ball itself.
      bowlerRuns = type === 'bat' ? n + noBallExtras : noBallExtras;
      boundary = input.boundary ?? (type === 'bat' && (n === 4 || n === 6));
      defaultCompleted = boundary ? 0 : n;
      legal = false;
      break;
    }
    case 'wide':
      // Wide+N => team N + penalty. Never credited to the batter. Illegal delivery.
      wideExtras = n + rules.widePenalty;
      teamRuns = wideExtras;
      bowlerRuns = wideExtras;
      boundary = input.boundary ?? n === 4;
      defaultCompleted = boundary ? 0 : n;
      legal = false;
      break;
    case 'bye':
      byes = n;
      teamRuns = n;
      boundary = input.boundary ?? n === 4;
      defaultCompleted = boundary ? 0 : n;
      break;
    case 'legbye':
      legByes = n;
      teamRuns = n;
      boundary = input.boundary ?? n === 4;
      defaultCompleted = boundary ? 0 : n;
      break;
    case 'declared':
      // 1D/2D/3D: custom declared runs. Strike preserved exactly. Counts as a ball bowled (rules.declaredCountsAsLegalBall, default true).
      declaredRuns = n;
      teamRuns = n;
      legal = rules.declaredCountsAsLegalBall;
      defaultCompleted = 0;
      break;
    case 'penalty':
      penaltyRuns = n;
      teamRuns = n;
      legal = false;
      defaultCompleted = 0;
      break;
  }

  const completedRuns = input.completedRuns ?? defaultCompleted;

  // ---- Wicket validation ----
  let wicket: BallEvent['wicket'] = null;
  let dismissedId: string | null = null;
  if (input.wicket) {
    const w = input.wicket;
    const allowed = allowedDismissals(input.kind, isFreeHit);
    if (allowed !== 'all' && !allowed.includes(w.type)) {
      throw new ScoringError('DISMISSAL_NOT_ALLOWED', `${w.type} is not permitted on ${isFreeHit ? 'a free hit' : `a ${input.kind} delivery`}`);
    }
    dismissedId = w.dismissedPlayerId ?? state.striker;
    if (dismissedId !== state.striker && dismissedId !== state.nonStriker) {
      throw new ScoringError('NOT_AT_CREASE', 'Dismissed player is not at the crease');
    }
    if (dismissedId !== state.striker && w.type !== 'run_out' && w.type !== 'retired_out' && w.type !== 'obstructing_field') {
      throw new ScoringError('WRONG_BATTER', `${w.type} must dismiss the striker`);
    }
    if (['caught', 'run_out', 'stumped'].includes(w.type) && !w.fielderId) {
      if (w.type !== 'run_out') throw new ScoringError('FIELDER_REQUIRED', `${w.type} requires a fielder`);
    }
    wicket = {
      type: w.type,
      dismissedPlayerId: dismissedId,
      // Caught & bowled: the bowler is the catcher.
      fielderId: w.type === 'caught_and_bowled' ? state.bowler : w.fielderId,
      bowlerCredited: BOWLER_WICKETS.includes(w.type),
      wicketNumber: state.wickets + 1,
    };
  }

  // ---- Strike rotation (centralised) ----
  let striker: string | null = state.striker;
  let nonStriker: string | null = state.nonStriker;
  const swap = () => ([striker, nonStriker] = [nonStriker, striker]);

  if (input.kind !== 'declared' && input.kind !== 'penalty') {
    // Batters only cross on a catch if the catch was not completed after crossing; we treat
    // caught/caught&bowled/bowled/lbw/stumped/hit-wicket as no-cross unless forced.
    const noCross = wicket && wicket.type !== 'run_out' && wicket.type !== 'obstructing_field';
    if (!noCross && completedRuns % 2 === 1) swap();
  }
  if (input.forceStrikeSwap) swap();

  // ---- Totals / legal ball ----
  const legalBalls = state.legalBalls + (legal ? 1 : 0);
  const overIndex = Math.floor(state.legalBalls / rules.ballsPerOver);
  const legalBallInOver = legal ? (legalBalls - 1) % rules.ballsPerOver + 1 : null;
  const overCompleted = legal && legalBalls % rules.ballsPerOver === 0;

  const next: InningsState = {
    ...state,
    runs: state.runs + teamRuns,
    wickets: state.wickets + (wicket ? 1 : 0),
    legalBalls,
    deliveries: state.deliveries + 1,
    seen: [...state.seen, input.idempotencyKey],
    striker,
    nonStriker,
    // A free hit carries over wides and no-balls until a legal ball is bowled.
    freeHit: rules.freeHitOnNoBall && (input.kind === 'noball' || (isFreeHit && !legal)),
  };

  // Dismissed batter leaves the crease; slot stays empty until the next batter is chosen.
  if (wicket && dismissedId) {
    // Run-out: surviving batter's end depends on crossing; keep positions after crossing swap,
    // and vacate whichever slot holds the dismissed player.
    if (next.striker === dismissedId) next.striker = null;
    else if (next.nonStriker === dismissedId) next.nonStriker = null;
    next.needsNewBatter = true;
  }

  if (overCompleted) {
    const overNumber = legalBalls / rules.ballsPerOver;
    if (overNumber % rules.endSwapEveryOvers === 0) {
      [next.striker, next.nonStriker] = [next.nonStriker, next.striker];
    }
    next.lastOverBowler = next.bowler;
    next.needsNewBowler = true;
  }

  const allOut = next.wickets >= rules.maxWickets;
  const oversDone = rules.maxOvers !== undefined && legalBalls >= rules.maxOvers * rules.ballsPerOver;
  const targetReached = rules.target !== undefined && next.runs >= rules.target;
  if (allOut || oversDone || targetReached) {
    next.completed = true;
    next.needsNewBatter = false;
    next.needsNewBowler = false;
  }

  const event: BallEvent = {
    seq: state.deliveries + 1,
    idempotencyKey: input.idempotencyKey,
    kind: input.kind,
    strikerBefore: state.striker,
    nonStrikerBefore: state.nonStriker,
    bowlerId: state.bowler,
    batterRuns,
    teamRuns,
    noBallExtras,
    wideExtras,
    byes,
    legByes,
    penaltyRuns,
    declaredRuns,
    completedRuns,
    boundaryRuns: boundary ? n : 0,
    bowlerRuns,
    legal,
    overIndex,
    legalBallInOver,
    wicket,
    strikerAfter: next.striker,
    nonStrikerAfter: next.nonStriker,
    overCompleted,
    freeHit: isFreeHit,
  };
  return { state: next, event };
}

/** Fill the vacated crease slot after a wicket. */
export function selectNewBatter(state: InningsState, playerId: string, end?: 'striker' | 'nonStriker'): InningsState {
  if (!state.needsNewBatter) throw new ScoringError('NOT_REQUIRED', 'No batter is needed');
  if (playerId === state.striker || playerId === state.nonStriker) {
    throw new ScoringError('ALREADY_AT_CREASE', 'Player is already batting');
  }
  const next = { ...state, needsNewBatter: false, retiredHurt: (state.retiredHurt ?? []).filter((p) => p !== playerId) };
  const slot = end ?? (state.striker === null ? 'striker' : 'nonStriker');
  if (next[slot] !== null) throw new ScoringError('END_OCCUPIED', 'That end is occupied');
  next[slot] = playerId;
  return next;
}

/** Choose the next over's bowler; the previous over's bowler may not bowl consecutively. */
export function selectNewBowler(state: InningsState, bowlerId: string): InningsState {
  if (!state.needsNewBowler) throw new ScoringError('NOT_REQUIRED', 'No bowler change needed');
  if (bowlerId === state.lastOverBowler) {
    throw new ScoringError('CONSECUTIVE_OVERS', 'A bowler cannot bowl consecutive overs');
  }
  return { ...state, bowler: bowlerId, needsNewBowler: false };
}

/**
 * A batter leaves the crease hurt. Not a wicket; the batter may come back later via selectNewBatter.
 * The vacated end must be refilled before the next ball.
 */
export function retireBatter(state: InningsState, playerId: string): InningsState {
  if (state.completed) throw new ScoringError('INNINGS_COMPLETE', 'Innings is complete');
  if (state.needsNewBatter) throw new ScoringError('NEW_BATTER_REQUIRED', 'Select the incoming batter first');
  const next: InningsState = { ...state, retiredHurt: [...(state.retiredHurt ?? []), playerId], needsNewBatter: true };
  if (state.striker === playerId) next.striker = null;
  else if (state.nonStriker === playerId) next.nonStriker = null;
  else throw new ScoringError('NOT_AT_CREASE', 'Player is not at the crease');
  return next;
}

/** Close an innings by hand (declaration, rain, time). */
export function endInnings(state: InningsState, reason: string): InningsState {
  if (state.completed) throw new ScoringError('INNINGS_COMPLETE', 'Innings is already complete');
  return { ...state, completed: true, needsNewBatter: false, needsNewBowler: false, endedReason: reason };
}
