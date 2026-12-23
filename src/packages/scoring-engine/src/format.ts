import type { BallEvent } from './types.js';

/** 25 legal balls with 6-ball overs -> "4.1". */
export function oversText(legalBalls: number, ballsPerOver = 6): string {
  return `${Math.floor(legalBalls / ballsPerOver)}.${legalBalls % ballsPerOver}`;
}

/** Runs per over. Null until a ball has been bowled. */
export function runRate(runs: number, legalBalls: number, ballsPerOver = 6): number | null {
  return legalBalls > 0 ? round((runs * ballsPerOver) / legalBalls, 2) : null;
}

export const round = (n: number, dp: number) => {
  const f = 10 ** dp;
  return Math.round((n + Number.EPSILON) * f) / f;
};

/** Short label for one delivery as shown in an over strip: 0 1 4 6 W Wd Nb+2 B1 Lb2 2D P5. */
export function ballLabel(c: Pick<BallEvent, 'kind' | 'teamRuns' | 'batterRuns' | 'byes' | 'legByes' | 'wicket' | 'noBallExtras' | 'wideExtras' | 'declaredRuns' | 'penaltyRuns'>): string {
  const w = c.wicket ? 'W' : '';
  switch (c.kind) {
    case 'wide': {
      const extra = c.wideExtras - 1;
      return `Wd${extra > 0 ? `+${extra}` : ''}${w}`;
    }
    case 'noball': {
      const extra = c.teamRuns - c.noBallExtras;
      return `Nb${extra > 0 ? `+${extra}` : ''}${w}`;
    }
    case 'bye':
      return `B${c.byes}${w}`;
    case 'legbye':
      return `Lb${c.legByes}${w}`;
    case 'declared':
      return `${c.declaredRuns}D`;
    case 'penalty':
      return `P${c.penaltyRuns}`;
    default:
      return w ? (c.batterRuns ? `${c.batterRuns}W` : 'W') : String(c.batterRuns);
  }
}

const name = (names: Record<string, string>, id?: string | null) => (id ? names[id] ?? 'Unknown' : '');

/** Scorecard dismissal text: "c Smith b Jones", "lbw b Khan", "run out (Patel)". */
export function dismissalText(
  w: NonNullable<BallEvent['wicket']>,
  bowlerId: string | null,
  names: Record<string, string>,
): string {
  const b = name(names, bowlerId);
  const f = name(names, w.fielderId);
  switch (w.type) {
    case 'bowled':
      return `b ${b}`;
    case 'caught':
      return `c ${f} b ${b}`;
    case 'caught_and_bowled':
      return `c & b ${b}`;
    case 'lbw':
      return `lbw b ${b}`;
    case 'stumped':
      return `st ${f} b ${b}`;
    case 'hit_wicket':
      return `hit wicket b ${b}`;
    case 'run_out':
      return f ? `run out (${f})` : 'run out';
    case 'retired_out':
      return 'retired out';
    case 'obstructing_field':
      return 'obstructing the field';
  }
}
