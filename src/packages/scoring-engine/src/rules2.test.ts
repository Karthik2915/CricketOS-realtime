import { describe, expect, it } from 'vitest';
import {
  applyDelivery, buildStandings, chaseInfo, chaseText, DeliveryInput, matchOutcome, ScoringError, startInnings,
  STANDARD_RULES, oversText, runRate, ballLabel,
} from './index.js';

let k = 1000;
const d = (p: Partial<DeliveryInput> & Pick<DeliveryInput, 'kind' | 'runs'>): DeliveryInput => ({ idempotencyKey: `r${++k}`, ...p });
const FH = { ...STANDARD_RULES, freeHitOnNoBall: true };

describe('free hit', () => {
  it('only run-out can dismiss on the ball after a no-ball', () => {
    let s = applyDelivery(startInnings('A', 'B', 'X'), d({ kind: 'noball', runs: 0 }), FH).state;
    expect(s.freeHit).toBe(true);
    expect(() => applyDelivery(s, d({ kind: 'normal', runs: 0, wicket: { type: 'bowled' } }), FH)).toThrow(ScoringError);
    const r = applyDelivery(s, d({ kind: 'normal', runs: 0, wicket: { type: 'run_out', dismissedPlayerId: 'A' } }), FH);
    expect(r.event.freeHit).toBe(true);
    expect(r.state.wickets).toBe(1);
  });
  it('carries over wides and no-balls, then clears after a legal ball', () => {
    let s = applyDelivery(startInnings('A', 'B', 'X'), d({ kind: 'noball', runs: 0 }), FH).state;
    s = applyDelivery(s, d({ kind: 'wide', runs: 0 }), FH).state;
    expect(s.freeHit).toBe(true);
    s = applyDelivery(s, d({ kind: 'normal', runs: 1 }), FH).state;
    expect(s.freeHit).toBe(false);
    expect(() => applyDelivery(s, d({ kind: 'normal', runs: 0, wicket: { type: 'lbw' } }), FH)).not.toThrow();
  });
  it('is off unless the rules enable it', () => {
    const s = applyDelivery(startInnings('A', 'B', 'X'), d({ kind: 'noball', runs: 0 }), STANDARD_RULES).state;
    expect(s.freeHit).toBe(false);
  });
});

describe('chase', () => {
  it('ends the innings the moment the target is reached', () => {
    const rules = { ...STANDARD_RULES, maxOvers: 20, target: 5 };
    let s = startInnings('A', 'B', 'X');
    s = applyDelivery(s, d({ kind: 'normal', runs: 4 }), rules).state;
    expect(s.completed).toBe(false);
    s = applyDelivery(s, d({ kind: 'normal', runs: 1 }), rules).state;
    expect(s.completed).toBe(true);
  });
  it('wickets limit follows squad size', () => {
    const rules = { ...STANDARD_RULES, maxOvers: 5, maxWickets: 2 };
    let s = startInnings('A', 'B', 'X');
    s = applyDelivery(s, d({ kind: 'normal', runs: 0, wicket: { type: 'bowled' } }), rules).state;
    expect(s.completed).toBe(false);
  });
  it('chaseInfo / chaseText', () => {
    const info = chaseInfo({ runs: 100 }, { runs: 78, legalBalls: 90 }, 120);
    expect(info).toMatchObject({ target: 101, runsNeeded: 23, ballsRemaining: 30 });
    expect(info.requiredRate).toBe(4.6);
    expect(chaseText(info)).toBe('Need 23 runs from 30 balls (5.0 ov)');
  });
});

describe('match outcome', () => {
  const t = { L: 'Lions', T: 'Tigers' };
  it('chasing side wins by wickets with balls left', () => {
    const o = matchOutcome({ teamId: 'L', runs: 100, wickets: 6, legalBalls: 120, completed: true }, { teamId: 'T', runs: 101, wickets: 4, legalBalls: 100, completed: true }, t, 120, 10);
    expect(o.text).toBe('Tigers won by 6 wickets (20 balls left)');
    expect(o.winnerTeamId).toBe('T');
  });
  it('first side wins by runs', () => {
    const o = matchOutcome({ teamId: 'L', runs: 100, wickets: 6, legalBalls: 120, completed: true }, { teamId: 'T', runs: 88, wickets: 10, legalBalls: 110, completed: true }, t, 120, 10);
    expect(o.text).toBe('Lions won by 12 runs');
  });
  it('tie', () => {
    const o = matchOutcome({ teamId: 'L', runs: 90, wickets: 6, legalBalls: 120, completed: true }, { teamId: 'T', runs: 90, wickets: 7, legalBalls: 120, completed: true }, t, 120, 10);
    expect(o.tie).toBe(true);
    expect(o.winnerTeamId).toBeNull();
  });
});

describe('standings', () => {
  it('awards points and computes NRR with all-out counted as full overs', () => {
    const rows = buildStandings({
      matches: [{
        teamA: 'L', teamB: 'T', overs: 10, ballsPerOver: 6, status: 'completed', winnerTeamId: 'L',
        innings: [
          { teamId: 'L', runs: 100, wickets: 3, legalBalls: 60, allOut: false },
          { teamId: 'T', runs: 60, wickets: 10, legalBalls: 30, allOut: true }, // all out in 5 overs, counted as 10
        ],
      }],
    }, ['L', 'T']);
    const l = rows.find((r) => r.teamId === 'L')!;
    const t = rows.find((r) => r.teamId === 'T')!;
    expect(rows[0].teamId).toBe('L');
    expect([l.points, t.points]).toEqual([2, 0]);
    expect(l.nrr).toBe(4); // 100/10 - 60/10
    expect(t.nrr).toBe(-4);
  });
  it('abandoned matches share a point', () => {
    const rows = buildStandings({ matches: [{ teamA: 'L', teamB: 'T', overs: 10, ballsPerOver: 6, status: 'abandoned', innings: [] }] }, ['L', 'T']);
    expect(rows.map((r) => r.points)).toEqual([1, 1]);
  });
});

describe('format helpers', () => {
  it('overs text and run rate', () => {
    expect(oversText(25)).toBe('4.1');
    expect(oversText(7, 5)).toBe('1.2');
    expect(runRate(30, 12)).toBe(15);
    expect(runRate(0, 0)).toBeNull();
  });
  it('ball labels', () => {
    const base = { teamRuns: 0, batterRuns: 0, byes: 0, legByes: 0, wicket: null, noBallExtras: 0, wideExtras: 0, declaredRuns: 0, penaltyRuns: 0 };
    expect(ballLabel({ ...base, kind: 'wide', wideExtras: 3, teamRuns: 3 })).toBe('Wd+2');
    expect(ballLabel({ ...base, kind: 'noball', noBallExtras: 1, teamRuns: 5, batterRuns: 4 })).toBe('Nb+4');
    expect(ballLabel({ ...base, kind: 'normal', batterRuns: 6, teamRuns: 6 })).toBe('6');
  });
});
