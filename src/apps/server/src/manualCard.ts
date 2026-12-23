import { InningsCard } from '@cricketos/scoring-engine';

/**
 * A scorecard typed in after the match (no ball-by-ball ledger). Everything on the card that can be worked out
 * (totals, overs, strike rate, economy, run rate) is computed here from the lines, so it can never disagree with them.
 * Dismissal text is kept exactly as written, e.g. "c Abhijeet Rajpurohit b Vikash Singh".
 */
export interface ManualBatter {
  playerId: string; runs: number; balls: number; fours: number; sixes: number;
  dismissal: string; out: boolean;
  /** "c" captain, "wk" keeper, "c, wk" both. */
  tag?: string; minutes?: number;
}
export interface ManualBowler { playerId: string; legalBalls: number; maidens: number; runs: number; wickets: number; wides?: number; noBalls?: number }
export interface ManualInnings {
  batting: ManualBatter[];
  yetToBat?: string[];
  bowling: ManualBowler[];
  extras: { wides?: number; noBalls?: number; byes?: number; legByes?: number; penalty?: number };
}

/** Whole-number rounding that sends an exact .5 to the even neighbour, as the scoreboard does (112.5 shows 112, 87.5 shows 88). */
const roundHalfEven = (n: number) => { const f = Math.floor(n), d = n - f; return d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1; };
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function manualTotals(m: ManualInnings, ballsPerOver = 6) {
  const x = m.extras;
  const extras = (x.wides ?? 0) + (x.noBalls ?? 0) + (x.byes ?? 0) + (x.legByes ?? 0) + (x.penalty ?? 0);
  const runs = m.batting.reduce((n, b) => n + b.runs, 0) + extras;
  const wickets = m.batting.filter((b) => b.out).length;
  const legalBalls = m.bowling.reduce((n, b) => n + b.legalBalls, 0);
  return { runs, wickets, legalBalls, extras, overs: `${Math.floor(legalBalls / ballsPerOver)}.${legalBalls % ballsPerOver}` };
}

/** Problems that would make the card contradict itself. Empty means it adds up. */
export function checkManual(m: ManualInnings): string[] {
  const t = manualTotals(m);
  const problems: string[] = [];
  const conceded = m.bowling.reduce((n, b) => n + b.runs, 0);
  if (conceded !== t.runs) problems.push(`Bowlers conceded ${conceded} but the batting side scored ${t.runs}`);
  const credited = m.bowling.reduce((n, b) => n + b.wickets, 0);
  if (credited > t.wickets) problems.push(`Bowlers have ${credited} wickets but only ${t.wickets} batters are out`);
  for (const b of m.batting) {
    if (b.fours * 4 + b.sixes * 6 > b.runs) problems.push(`A batter has fewer runs than his boundaries`);
    if (b.out && /^not out$/i.test(b.dismissal)) problems.push('A batter is marked out but "not out"');
  }
  const bw = m.bowling.reduce((n, b) => n + (b.wides ?? 0), 0);
  if (bw > (m.extras.wides ?? 0)) problems.push('Bowlers have more wides than the extras');
  return problems;
}

export function buildManualInningsCard(m: ManualInnings, name: (id: string) => string, ballsPerOver = 6): InningsCard {
  const t = manualTotals(m, ballsPerOver);
  const x = m.extras;
  const card = {
    runs: t.runs, wickets: t.wickets, legalBalls: t.legalBalls, overs: t.overs,
    runRate: t.legalBalls ? r2((t.runs * ballsPerOver) / t.legalBalls) : null,
    extras: { wides: x.wides ?? 0, noBalls: x.noBalls ?? 0, byes: x.byes ?? 0, legByes: x.legByes ?? 0, penalty: x.penalty ?? 0, total: t.extras },
    batting: m.batting.map((b) => ({
      playerId: b.playerId, name: name(b.playerId), tag: b.tag, minutes: b.minutes,
      runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes,
      // Scoreboards show strike rate as a whole number.
      strikeRate: b.balls ? roundHalfEven((b.runs * 100) / b.balls) : null,
      status: b.out ? 'out' : 'not_out', dismissal: b.dismissal, atCrease: false, onStrike: false,
    })),
    yetToBat: (m.yetToBat ?? []).map((id) => ({ playerId: id, name: name(id) })),
    bowling: m.bowling.map((b) => ({
      playerId: b.playerId, name: name(b.playerId), legalBalls: b.legalBalls,
      overs: `${Math.floor(b.legalBalls / ballsPerOver)}.${b.legalBalls % ballsPerOver}`,
      maidens: b.maidens, runs: b.runs, wickets: b.wickets, wides: b.wides ?? 0, noBalls: b.noBalls ?? 0, dots: 0,
      economy: b.legalBalls ? r2((b.runs * ballsPerOver) / b.legalBalls) : null, current: false,
    })),
    fallOfWickets: [], partnerships: [], overList: [], thisOver: [], completed: true,
  };
  return card as unknown as InningsCard;
}

/** Player ids a manual innings mentions, so the match view can load their names. */
export function manualPlayerIds(m: ManualInnings): string[] {
  return [...m.batting.map((b) => b.playerId), ...(m.yetToBat ?? []), ...m.bowling.map((b) => b.playerId)];
}
