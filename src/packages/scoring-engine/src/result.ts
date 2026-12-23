import { oversText, runRate } from './format.js';

export interface InningsSummary {
  teamId: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  completed: boolean;
}

export interface ChaseInfo {
  target: number;
  runsNeeded: number;
  ballsRemaining: number;
  requiredRate: number | null;
  currentRate: number | null;
}

/** Where the chasing side stands. `maxBalls` is the innings length in legal balls. */
export function chaseInfo(first: Pick<InningsSummary, 'runs'>, second: Pick<InningsSummary, 'runs' | 'legalBalls'>, maxBalls: number, ballsPerOver = 6): ChaseInfo {
  const target = first.runs + 1;
  const ballsRemaining = Math.max(0, maxBalls - second.legalBalls);
  const runsNeeded = Math.max(0, target - second.runs);
  return {
    target,
    runsNeeded,
    ballsRemaining,
    requiredRate: ballsRemaining > 0 ? Math.round(((runsNeeded * ballsPerOver) / ballsRemaining) * 100) / 100 : null,
    currentRate: runRate(second.runs, second.legalBalls, ballsPerOver),
  };
}

export interface MatchOutcome {
  winnerTeamId: string | null;
  tie: boolean;
  /** 'runs' when the side batting first won, 'wickets' when the chasing side won. */
  marginType: 'runs' | 'wickets' | null;
  margin: number | null;
  ballsLeft: number | null;
  text: string;
}

/**
 * Result of a finished two-innings match. Call only when the second innings is complete.
 * `maxWicketsSecond` is the number of wickets the chasing side had available.
 */
export function matchOutcome(
  first: InningsSummary,
  second: InningsSummary,
  teamNames: Record<string, string>,
  maxBalls: number,
  maxWicketsSecond: number,
  ballsPerOver = 6,
): MatchOutcome {
  const n = (id: string) => teamNames[id] ?? 'Team';
  if (second.runs > first.runs) {
    const wk = Math.max(0, maxWicketsSecond - second.wickets);
    const left = Math.max(0, maxBalls - second.legalBalls);
    return {
      winnerTeamId: second.teamId, tie: false, marginType: 'wickets', margin: wk, ballsLeft: left,
      text: `${n(second.teamId)} won by ${wk} wicket${wk === 1 ? '' : 's'}${left > 0 ? ` (${left} ball${left === 1 ? '' : 's'} left)` : ''}`,
    };
  }
  if (second.runs < first.runs) {
    const m = first.runs - second.runs;
    return { winnerTeamId: first.teamId, tie: false, marginType: 'runs', margin: m, ballsLeft: null, text: `${n(first.teamId)} won by ${m} run${m === 1 ? '' : 's'}` };
  }
  return { winnerTeamId: null, tie: true, marginType: null, margin: null, ballsLeft: null, text: 'Match tied' };
}

/** "Need 23 runs from 14 balls" style status line for a live chase. */
export function chaseText(info: ChaseInfo, ballsPerOver = 6): string {
  if (info.runsNeeded <= 0) return 'Target reached';
  if (info.ballsRemaining <= 0) return `Need ${info.runsNeeded} more run${info.runsNeeded === 1 ? '' : 's'}`;
  return `Need ${info.runsNeeded} run${info.runsNeeded === 1 ? '' : 's'} from ${info.ballsRemaining} ball${info.ballsRemaining === 1 ? '' : 's'} (${oversText(info.ballsRemaining, ballsPerOver)} ov)`;
}
