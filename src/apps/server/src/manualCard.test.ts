import { describe, expect, it } from 'vitest';
import { buildManualInningsCard, checkManual, manualTotals, ManualInnings } from './manualCard.js';
import { match1, match2, match3, match4, match5, match6, qualifier1, eliminator, NamedMatch } from './paradiseCupData.js';

// In the data the player "id" is just the name, which keeps the checks readable.
const asManual = (i: number, m: NamedMatch = match1): ManualInnings => {
  const n = m.innings[i];
  return {
    batting: n.batting.map((b) => ({ playerId: b.name, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, minutes: b.minutes, dismissal: b.dismissal, out: b.out, tag: b.tag })),
    yetToBat: n.yetToBat, extras: n.extras,
    bowling: n.bowling.map((b) => ({ playerId: b.name, legalBalls: b.legalBalls, maidens: b.maidens, runs: b.runs, wickets: b.wickets, wides: b.wides, noBalls: b.noBalls })),
  };
};

describe('Paradise Youth Star Cup, match 1', () => {
  it('adds up to the totals on the scoreboard', () => {
    expect(manualTotals(asManual(0))).toMatchObject({ runs: 21, wickets: 5, overs: '3.5', extras: 4 });
    expect(manualTotals(asManual(1))).toMatchObject({ runs: 22, wickets: 3, overs: '2.5', extras: 5 });
    expect(checkManual(asManual(0))).toEqual([]);
    expect(checkManual(asManual(1))).toEqual([]);
  });

  it('shows the same run rate, strike rates and economies as the scoreboard', () => {
    const one = buildManualInningsCard(asManual(0), (id) => id);
    const two = buildManualInningsCard(asManual(1), (id) => id);
    expect([one.runRate, two.runRate]).toEqual([5.48, 7.76]);
    expect(one.batting.map((b) => b.strikeRate)).toEqual([111, 75, 33, 40, 0, 100]);
    expect(two.batting.map((b) => b.strikeRate)).toEqual([0, 110, 33, 50, 100]);
    expect(one.bowling.map((b) => b.economy)).toEqual([7, 8, 3, 3.6]);
    expect(two.bowling.map((b) => b.economy)).toEqual([8, 6, 9.6]);
    expect(two.yetToBat.map((p) => p.name)).toEqual(['Vedant Chavan']);
  });
});

describe('Paradise Youth Star Cup, match 2', () => {
  it('adds up to the scoreboard totals and run rates', () => {
    expect(manualTotals(asManual(0, match2))).toMatchObject({ runs: 16, wickets: 5, overs: '3.2', extras: 1 });
    expect(manualTotals(asManual(1, match2))).toMatchObject({ runs: 17, wickets: 3, overs: '2.0', extras: 5 });
    expect(checkManual(asManual(0, match2))).toEqual([]);
    expect(checkManual(asManual(1, match2))).toEqual([]);
    const one = buildManualInningsCard(asManual(0, match2), (id) => id);
    const two = buildManualInningsCard(asManual(1, match2), (id) => id);
    expect([one.runRate, two.runRate]).toEqual([4.8, 8.5]);
    expect(one.batting.map((b) => b.strikeRate)).toEqual([50, 88, 0, 100, 0, 33]);
    expect(two.batting.map((b) => b.strikeRate)).toEqual([112, 67, 50, 0, null]);
    expect(one.bowling.map((b) => b.economy)).toEqual([4, 7, 0, 5]);
  });
});

describe('Paradise Youth Star Cup, match 3', () => {
  it('adds up to the scoreboard totals and run rates', () => {
    expect(manualTotals(asManual(0, match3))).toMatchObject({ runs: 53, wickets: 2, overs: '4.0', extras: 1 });
    expect(manualTotals(asManual(1, match3))).toMatchObject({ runs: 42, wickets: 4, overs: '4.0', extras: 3 });
    expect(checkManual(asManual(0, match3))).toEqual([]);
    expect(checkManual(asManual(1, match3))).toEqual([]);
    const one = buildManualInningsCard(asManual(0, match3), (id) => id);
    const two = buildManualInningsCard(asManual(1, match3), (id) => id);
    expect([one.runRate, two.runRate]).toEqual([13.25, 10.5]);
    expect(one.batting.map((b) => b.strikeRate)).toEqual([200, 278, 0, 100]);
    expect(two.batting.map((b) => b.strikeRate)).toEqual([50, 0, 188, 100, 100, 100]);
  });

  it('the chasing side faced 27 balls: 24 legal plus three no-balls', () => {
    expect(asManual(1, match3).batting.reduce((n, b) => n + b.balls, 0)).toBe(24 + 3);
  });
});

describe('Paradise Youth Star Cup, match 4', () => {
  it('adds up to the scoreboard totals and run rates', () => {
    expect(manualTotals(asManual(0, match4))).toMatchObject({ runs: 34, wickets: 3, overs: '4.0', extras: 4 });
    expect(manualTotals(asManual(1, match4))).toMatchObject({ runs: 33, wickets: 2, overs: '4.0', extras: 7 });
    expect(checkManual(asManual(0, match4))).toEqual([]);
    expect(checkManual(asManual(1, match4))).toEqual([]);
    const one = buildManualInningsCard(asManual(0, match4), (id) => id);
    const two = buildManualInningsCard(asManual(1, match4), (id) => id);
    expect([one.runRate, two.runRate]).toEqual([8.5, 8.25]);
    expect(one.batting.map((b) => b.strikeRate)).toEqual([80, 80, 200, 0, 100]);
    expect(two.batting.map((b) => b.strikeRate)).toEqual([33, 130, 71, 100]);
  });

  it('balls faced equal legal balls plus no-balls on both sides', () => {
    const faced = (i: number) => asManual(i, match4).batting.reduce((n, b) => n + b.balls, 0);
    expect(faced(0)).toBe(24 + 2);
    expect(faced(1)).toBe(24 + 5);
  });
});

describe('Paradise Youth Star Cup, match 5', () => {
  it('adds up to the scoreboard totals and run rates', () => {
    expect(manualTotals(asManual(0, match5))).toMatchObject({ runs: 53, wickets: 2, overs: '4.0', extras: 7 });
    expect(manualTotals(asManual(1, match5))).toMatchObject({ runs: 22, wickets: 5, overs: '2.2', extras: 3 });
    expect(checkManual(asManual(0, match5))).toEqual([]);
    expect(checkManual(asManual(1, match5))).toEqual([]);
    const one = buildManualInningsCard(asManual(0, match5), (id) => id);
    const two = buildManualInningsCard(asManual(1, match5), (id) => id);
    expect([one.runRate, two.runRate]).toEqual([13.25, 9.43]);
    expect(one.batting.map((b) => b.strikeRate)).toEqual([179, 150, 0]);
    expect(two.batting.map((b) => b.strikeRate)).toEqual([0, 100, 200, 67, 0, 0]);
    expect(two.bowling.map((b) => b.economy)).toEqual([8, 12, 6]);
  });

  it('balls faced equal legal balls plus no-balls on both sides', () => {
    const faced = (i: number) => asManual(i, match5).batting.reduce((n, b) => n + b.balls, 0);
    expect(faced(0)).toBe(24 + 6);
    expect(faced(1)).toBe(14 + 3);
  });
});

describe('Paradise Youth Star Cup, match 6', () => {
  it('adds up to the scoreboard totals and run rates', () => {
    expect(manualTotals(asManual(0, match6))).toMatchObject({ runs: 38, wickets: 3, overs: '4.0', extras: 4 });
    expect(manualTotals(asManual(1, match6))).toMatchObject({ runs: 39, wickets: 3, overs: '3.4', extras: 5 });
    expect(checkManual(asManual(0, match6))).toEqual([]);
    expect(checkManual(asManual(1, match6))).toEqual([]);
    const one = buildManualInningsCard(asManual(0, match6), (id) => id);
    const two = buildManualInningsCard(asManual(1, match6), (id) => id);
    expect([one.runRate, two.runRate]).toEqual([9.5, 10.64]);
    expect(one.batting.map((b) => b.strikeRate)).toEqual([160, 100, 233, 50]);
    expect(two.batting.map((b) => b.strikeRate)).toEqual([60, 150, 171, 100, null]);
    expect(two.bowling.map((b) => b.economy)).toEqual([13, 10, 9, 10.5]);
  });

  it('balls faced equal legal balls plus no-balls on both sides', () => {
    const faced = (i: number) => asManual(i, match6).batting.reduce((n, b) => n + b.balls, 0);
    expect(faced(0)).toBe(24 + 1);
    expect(faced(1)).toBe(22 + 3);
  });
});

describe('Paradise Youth Star Cup, qualifier 1', () => {
  it('is a playoff, so it stays out of the league table', () => {
    expect(qualifier1.stage).toBe('semi');
    expect([match1, match2, match3, match4, match5, match6].every((m) => (m.stage ?? 'league') === 'league')).toBe(true);
  });

  it('adds up to the scoreboard totals and run rates', () => {
    expect(manualTotals(asManual(0, qualifier1))).toMatchObject({ runs: 35, wickets: 3, overs: '4.0', extras: 4 });
    expect(manualTotals(asManual(1, qualifier1))).toMatchObject({ runs: 36, wickets: 1, overs: '3.0', extras: 5 });
    expect(checkManual(asManual(0, qualifier1))).toEqual([]);
    expect(checkManual(asManual(1, qualifier1))).toEqual([]);
    const one = buildManualInningsCard(asManual(0, qualifier1), (id) => id);
    const two = buildManualInningsCard(asManual(1, qualifier1), (id) => id);
    expect([one.runRate, two.runRate]).toEqual([8.75, 12]);
    expect(one.batting.map((b) => b.strikeRate)).toEqual([131, 100, 167, 0]);
    expect(two.batting.map((b) => b.strikeRate)).toEqual([185, 50, 100]);
    expect(two.bowling.map((b) => b.economy)).toEqual([6, 19, 10, null]); // a bowler with no legal ball has no economy
  });

  it('balls faced equal legal balls plus no-balls on both sides', () => {
    const faced = (i: number) => asManual(i, qualifier1).batting.reduce((n, b) => n + b.balls, 0);
    expect(faced(0)).toBe(24 + 2);
    expect(faced(1)).toBe(18 + 3);
  });
});

describe('Paradise Youth Star Cup, eliminator', () => {
  it('is a playoff', () => expect(eliminator.stage).toBe('semi'));

  it('adds up to the scoreboard totals and run rates', () => {
    expect(manualTotals(asManual(0, eliminator))).toMatchObject({ runs: 45, wickets: 1, overs: '4.0', extras: 12 });
    expect(manualTotals(asManual(1, eliminator))).toMatchObject({ runs: 27, wickets: 4, overs: '4.0', extras: 4 });
    expect(checkManual(asManual(0, eliminator))).toEqual([]);
    expect(checkManual(asManual(1, eliminator))).toEqual([]);
    const one = buildManualInningsCard(asManual(0, eliminator), (id) => id);
    const two = buildManualInningsCard(asManual(1, eliminator), (id) => id);
    expect([one.runRate, two.runRate]).toEqual([11.25, 6.75]);
    expect(one.batting.map((b) => b.strikeRate)).toEqual([0, 115, 164]);
    expect(two.batting.map((b) => b.strikeRate)).toEqual([38, 180, 100, 0, 0, 0]);
    expect(two.bowling.map((b) => b.economy)).toEqual([4, 13, 6, 4]);
  });

  it('balls faced equal legal balls plus no-balls on both sides', () => {
    const faced = (i: number) => asManual(i, eliminator).batting.reduce((n, b) => n + b.balls, 0);
    expect(faced(0)).toBe(24 + 1);
    expect(faced(1)).toBe(24 + 2);
  });
});

describe('checkManual', () => {
  it('catches a card that contradicts itself', () => {
    const bad = asManual(0);
    bad.batting[0].runs = 18; // the typo that was in the first message
    expect(checkManual(bad)[0]).toMatch(/conceded 21 but .* scored 29/);
    const wides = asManual(0);
    wides.bowling[0].wides = 9;
    expect(checkManual(wides).join()).toMatch(/more wides/);
  });
});
