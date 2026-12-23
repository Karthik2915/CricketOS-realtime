import { describe, expect, it } from 'vitest';
import { computeAwards, LedgerRow, reduceSeason, suggestMotm } from './seasonStats.js';

function ball(over: Partial<LedgerRow['computed']> & { matchId?: string; inningsNo?: number }): LedgerRow {
  const { matchId = 'm1', inningsNo = 1, ...c } = over;
  return { matchId, inningsNo, computed: { kind: 'normal', strikerBefore: 'bat1', nonStrikerBefore: 'bat2', bowlerId: 'bowl1', batterRuns: 0, boundaryRuns: 0, bowlerRuns: 0, legal: true, wicket: null, ...c } };
}

describe('reduceSeason', () => {
  it('counts runs, balls, boundaries and strike rate (wides are not balls faced)', () => {
    const s = reduceSeason([
      ball({ batterRuns: 4, boundaryRuns: 4, bowlerRuns: 4 }),
      ball({ batterRuns: 6, boundaryRuns: 6, bowlerRuns: 6 }),
      ball({ kind: 'wide', batterRuns: 0, bowlerRuns: 1, legal: false }),
      ball({ batterRuns: 2, bowlerRuns: 2 }),
    ]).get('bat1')!;
    expect(s).toMatchObject({ runs: 12, ballsFaced: 3, fours: 1, sixes: 1, highScore: 12, strikeRate: 400, notOuts: 1, battingInnings: 1 });
    expect(s.battingAverage).toBe(12); // never out: the average field holds the runs
  });

  it('computes average from dismissals and credits non-strikers who were run out', () => {
    const rows = [
      ball({ batterRuns: 10, bowlerRuns: 10 }),
      ball({ batterRuns: 0, wicket: { type: 'run_out', dismissedPlayerId: 'bat2', fielderId: 'fld', bowlerCredited: false } }),
      ball({ matchId: 'm2', batterRuns: 20, bowlerRuns: 20 }),
      ball({ matchId: 'm2', batterRuns: 0, wicket: { type: 'bowled', dismissedPlayerId: 'bat1', bowlerCredited: true } }),
    ];
    const s = reduceSeason(rows);
    expect(s.get('bat1')).toMatchObject({ runs: 30, battingInnings: 2, notOuts: 1, battingAverage: 30, highScore: 20 });
    expect(s.get('bat2')).toMatchObject({ battingInnings: 2, notOuts: 1, runs: 0 }); // run out in m1, still at the crease in m2
    expect(s.get('fld')).toMatchObject({ runOuts: 1, dismissals: 1 });
  });

  it('computes bowling figures, economy with the right over length, and best figures', () => {
    const rows: LedgerRow[] = [
      ball({ bowlerRuns: 6, batterRuns: 6, wicket: { type: 'bowled', dismissedPlayerId: 'x1', bowlerCredited: true } }),
      ball({ bowlerRuns: 4, batterRuns: 4 }),
      ball({ kind: 'wide', bowlerRuns: 2, legal: false }),
      ball({ matchId: 'm2', bowlerRuns: 1, batterRuns: 1, wicket: { type: 'lbw', dismissedPlayerId: 'x2', bowlerCredited: true } }),
      ball({ matchId: 'm2', bowlerRuns: 0, wicket: { type: 'bowled', dismissedPlayerId: 'x3', bowlerCredited: true } }),
    ];
    const b = reduceSeason(rows).get('bowl1')!;
    expect(b).toMatchObject({ wickets: 3, runsConceded: 13, legalBalls: 4, bowlingInnings: 2, bestBowling: { wickets: 2, runs: 1 } });
    expect(b.economy).toBe(19.5); // 13 runs in 4 balls = 2/3 of a six-ball over
    expect(reduceSeason(rows, 5).get('bowl1')!.economy).toBe(16.25); // 4 balls of a five-ball over
    expect(b.bowlingAverage).toBeCloseTo(4.33, 2);
  });

  it('credits catches, stumpings and caught-and-bowled correctly, and a run-out gives the bowler no wicket', () => {
    const s = reduceSeason([
      ball({ wicket: { type: 'caught', dismissedPlayerId: 'a', fielderId: 'keeper', bowlerCredited: true } }),
      ball({ wicket: { type: 'stumped', dismissedPlayerId: 'b', fielderId: 'keeper', bowlerCredited: true } }),
      ball({ wicket: { type: 'caught_and_bowled', dismissedPlayerId: 'c', bowlerCredited: true } }),
      ball({ wicket: { type: 'run_out', dismissedPlayerId: 'd', fielderId: 'keeper', bowlerCredited: false } }),
    ]);
    expect(s.get('keeper')).toMatchObject({ catches: 1, stumpings: 1, runOuts: 1, dismissals: 3 });
    expect(s.get('bowl1')).toMatchObject({ catches: 1, wickets: 3 });
  });

  it('returns nothing for an empty ledger', () => expect(reduceSeason([]).size).toBe(0));
});

describe('computeAwards', () => {
  const mk = (playerId: string, o: object) => ({ ...reduceSeason([]).get('x'), playerId, battingInnings: 0, runs: 0, ballsFaced: 0, fours: 0, sixes: 0, highScore: 0, notOuts: 0, battingAverage: 0, strikeRate: 0, bowlingInnings: 0, wickets: 0, legalBalls: 0, runsConceded: 0, economy: 0, bowlingAverage: 0, bestBowling: { wickets: 0, runs: 0 }, catches: 0, stumpings: 0, runOuts: 0, dismissals: 0, ...o });
  const stats = [
    mk('p1', { runs: 120, ballsFaced: 80, strikeRate: 150, sixes: 3, battingInnings: 4 }),
    mk('p2', { runs: 120, ballsFaced: 70, strikeRate: 171.43, sixes: 6, battingInnings: 4 }),
    mk('p3', { runs: 30, ballsFaced: 6, strikeRate: 500, battingInnings: 1 }),
    mk('p4', { wickets: 7, legalBalls: 48, runsConceded: 60, economy: 7.5 }),
    mk('p5', { wickets: 7, legalBalls: 48, runsConceded: 50, economy: 6.25 }),
    mk('p6', { legalBalls: 6, runsConceded: 2, economy: 2 }),
    mk('p7', { dismissals: 4, catches: 3, stumpings: 1 }),
  ] as any[];
  const by = (k: string) => computeAwards(stats).find((a) => a.key === k);

  it('breaks run ties by fewer balls and wicket ties by fewer runs', () => {
    expect(by('orange_cap')!.playerId).toBe('p2');
    expect(by('purple_cap')!.playerId).toBe('p5');
  });
  it('ignores tiny samples for rate awards', () => {
    expect(by('best_strike_rate')!.playerId).toBe('p2'); // p3 faced only 6 balls
    expect(by('best_economy')!.playerId).toBe('p5'); // p6 bowled one over
  });
  it('names the most sixes and the best fielder, and skips awards nobody earned', () => {
    expect(by('most_sixes')!.playerId).toBe('p2');
    expect(by('best_fielder')!.playerId).toBe('p7');
    expect(computeAwards([])).toEqual([]);
  });
});

describe('suggestMotm', () => {
  // star: 46 runs + 2 for the six = 48. other: 44 runs. spin: one wicket = 25.
  const rows = [
    ball({ strikerBefore: 'star', batterRuns: 6, boundaryRuns: 6 }),
    ball({ strikerBefore: 'star', batterRuns: 40 }),
    ball({ strikerBefore: 'other', nonStrikerBefore: 'star', batterRuns: 44 }),
    ball({ bowlerId: 'spin', wicket: { type: 'bowled', dismissedPlayerId: 'z', bowlerCredited: true } }),
  ];

  it('ranks by impact: runs, wickets, fielding, boundaries', () => {
    const c = suggestMotm(rows);
    expect(c.map((x) => [x.playerId, x.points])).toEqual([['star', 48], ['other', 44], ['spin', 25]]);
    expect(c[0].summary).toBe('46* (2)');
  });

  it('gives the winning side a small nudge that settles a near-tie but not a big gap', () => {
    expect(suggestMotm(rows, new Set(['other']))[0].playerId).toBe('other'); // 44 + 5 = 49 beats 48
    expect(suggestMotm(rows, new Set(['spin']))[0].playerId).toBe('star'); // 25 + 5 never catches 48
  });

  it('limits the list and drops players who did nothing', () => {
    expect(suggestMotm(rows, undefined, 6, 1)).toHaveLength(1);
    expect(suggestMotm([ball({ strikerBefore: 'dot' })]).map((x) => x.playerId)).not.toContain('dot');
  });
});
