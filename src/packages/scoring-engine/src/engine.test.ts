import { describe, expect, it } from 'vitest';
import {
  applyDelivery,
  DeliveryInput,
  HUNDRED_RULES,
  ScoringError,
  selectNewBatter,
  selectNewBowler,
  startInnings,
  STANDARD_RULES,
} from './index.js';

let k = 0;
const d = (p: Partial<DeliveryInput> & Pick<DeliveryInput, 'kind' | 'runs'>): DeliveryInput => ({
  idempotencyKey: `k${++k}`,
  ...p,
});
const fresh = () => startInnings('A', 'B', 'X');

describe('no-ball: No+N => team N+1, batter N, illegal', () => {
  for (let n = 1; n <= 6; n++) {
    it(`No+${n}`, () => {
      const { state, event } = applyDelivery(fresh(), d({ kind: 'noball', runs: n }), STANDARD_RULES);
      expect(event.batterRuns).toBe(n);
      expect(event.noBallExtras).toBe(1);
      expect(event.teamRuns).toBe(n + 1);
      expect(event.legal).toBe(false);
      expect(state.legalBalls).toBe(0);
      expect(state.runs).toBe(n + 1);
    });
  }
  it('boundary off no-ball does not rotate strike', () => {
    const { state } = applyDelivery(fresh(), d({ kind: 'noball', runs: 4 }), STANDARD_RULES);
    expect(state.striker).toBe('A');
  });
  it('No+1 off the bat rotates strike', () => {
    const { state } = applyDelivery(fresh(), d({ kind: 'noball', runs: 1 }), STANDARD_RULES);
    expect(state.striker).toBe('B');
  });
  it('byes off a no-ball are not credited to the batter', () => {
    const { event } = applyDelivery(fresh(), d({ kind: 'noball', runs: 2, noBallRunsType: 'bye' }), STANDARD_RULES);
    expect(event.batterRuns).toBe(0);
    expect(event.byes).toBe(2);
    expect(event.teamRuns).toBe(3);
  });
});

describe('wide: Wide+N => team N+1, batter 0, illegal', () => {
  for (let n = 1; n <= 6; n++) {
    it(`Wide+${n}`, () => {
      const { state, event } = applyDelivery(fresh(), d({ kind: 'wide', runs: n }), STANDARD_RULES);
      expect(event.batterRuns).toBe(0);
      expect(event.teamRuns).toBe(n + 1);
      expect(event.legal).toBe(false);
      expect(state.legalBalls).toBe(0);
    });
  }
});

describe('overs and legal balls', () => {
  it('no-balls and wides do not count; over ends on 6th legal ball', () => {
    let s = fresh();
    s = applyDelivery(s, d({ kind: 'normal', runs: 0 }), STANDARD_RULES).state;
    s = applyDelivery(s, d({ kind: 'noball', runs: 0 }), STANDARD_RULES).state;
    s = applyDelivery(s, d({ kind: 'wide', runs: 0 }), STANDARD_RULES).state;
    expect(s.legalBalls).toBe(1);
    for (let i = 0; i < 4; i++) s = applyDelivery(s, d({ kind: 'normal', runs: 0 }), STANDARD_RULES).state;
    expect(s.legalBalls).toBe(5);
    expect(s.needsNewBowler).toBe(false);
    const r = applyDelivery(s, d({ kind: 'normal', runs: 0 }), STANDARD_RULES);
    expect(r.event.overCompleted).toBe(true);
    expect(r.state.needsNewBowler).toBe(true);
    expect(r.state.deliveries).toBe(8);
    // end of over swaps strike
    expect(r.state.striker).toBe('B');
  });
  it('blocks the next ball until a new bowler is chosen, and no consecutive overs', () => {
    let s = fresh();
    for (let i = 0; i < 6; i++) s = applyDelivery(s, d({ kind: 'normal', runs: 0 }), STANDARD_RULES).state;
    expect(() => applyDelivery(s, d({ kind: 'normal', runs: 0 }), STANDARD_RULES)).toThrow(ScoringError);
    expect(() => selectNewBowler(s, 'X')).toThrow(/consecutive/);
    s = selectNewBowler(s, 'Y');
    expect(applyDelivery(s, d({ kind: 'normal', runs: 1 }), STANDARD_RULES).event.bowlerId).toBe('Y');
  });
  it('The Hundred uses 5-ball overs and swaps ends every 10 balls', () => {
    let s = fresh();
    for (let i = 0; i < 5; i++) s = applyDelivery(s, d({ kind: 'normal', runs: 0 }), HUNDRED_RULES).state;
    expect(s.needsNewBowler).toBe(true);
    expect(s.striker).toBe('A'); // no swap after the first 5
    s = selectNewBowler(s, 'Y');
    for (let i = 0; i < 5; i++) s = applyDelivery(s, d({ kind: 'normal', runs: 0 }), HUNDRED_RULES).state;
    expect(s.striker).toBe('B');
  });
});

describe('strike rotation', () => {
  it('odd completed runs swap strike; even do not', () => {
    expect(applyDelivery(fresh(), d({ kind: 'normal', runs: 1 }), STANDARD_RULES).state.striker).toBe('B');
    expect(applyDelivery(fresh(), d({ kind: 'normal', runs: 2 }), STANDARD_RULES).state.striker).toBe('A');
    expect(applyDelivery(fresh(), d({ kind: 'normal', runs: 3 }), STANDARD_RULES).state.striker).toBe('B');
  });
  it('wide penalty alone does not swap strike, Wide+1 does', () => {
    expect(applyDelivery(fresh(), d({ kind: 'wide', runs: 0 }), STANDARD_RULES).state.striker).toBe('A');
    expect(applyDelivery(fresh(), d({ kind: 'wide', runs: 1 }), STANDARD_RULES).state.striker).toBe('B');
  });
  it('overthrows can be corrected with completedRuns', () => {
    const r = applyDelivery(fresh(), d({ kind: 'normal', runs: 1, completedRuns: 2 }), STANDARD_RULES);
    expect(r.state.striker).toBe('A');
  });
  it('scorer can force a strike swap', () => {
    const r = applyDelivery(fresh(), d({ kind: 'normal', runs: 0, forceStrikeSwap: true }), STANDARD_RULES);
    expect(r.state.striker).toBe('B');
  });
});

describe('declared runs 1D/2D/3D', () => {
  for (const n of [1, 2, 3]) {
    it(`${n}D adds ${n} team runs, preserves strike, not batter runs`, () => {
      const { state, event } = applyDelivery(fresh(), d({ kind: 'declared', runs: n }), STANDARD_RULES);
      expect(state.runs).toBe(n);
      expect(state.striker).toBe('A');
      expect(state.nonStriker).toBe('B');
      expect(event.batterRuns).toBe(0);
      expect(event.declaredRuns).toBe(n);
      expect(event.legal).toBe(true); // a declared-run delivery is a ball bowled
      expect(state.legalBalls).toBe(1);
      expect(event.legalBallInOver).toBe(1);
    });
  }
  it('legal-ball treatment is configurable', () => {
    const rules = { ...STANDARD_RULES, declaredCountsAsLegalBall: false };
    expect(applyDelivery(fresh(), d({ kind: 'declared', runs: 2 }), rules).state.legalBalls).toBe(0);
  });
  it('six declared balls complete the over and force a new bowler', () => {
    let st = fresh();
    for (let i = 0; i < 6; i++) st = applyDelivery(st, d({ kind: 'declared', runs: 1 }), STANDARD_RULES).state;
    expect(st.legalBalls).toBe(6);
    expect(st.runs).toBe(6);
    expect(st.needsNewBowler).toBe(true);
    // end of over swaps the batters
    expect(st.striker).toBe('B');
  });
  it('a mix of normal and declared balls totals six to the over', () => {
    let st = fresh();
    st = applyDelivery(st, d({ kind: 'declared', runs: 2 }), STANDARD_RULES).state;
    for (let i = 0; i < 4; i++) st = applyDelivery(st, d({ kind: 'normal', runs: 0 }), STANDARD_RULES).state;
    expect(st.needsNewBowler).toBe(false);
    st = applyDelivery(st, d({ kind: 'normal', runs: 0 }), STANDARD_RULES).state;
    expect(st.needsNewBowler).toBe(true);
  });
});

describe('wickets', () => {
  it('bowled credits the bowler and requires a new batter', () => {
    const { state, event } = applyDelivery(fresh(), d({ kind: 'normal', runs: 0, wicket: { type: 'bowled' } }), STANDARD_RULES);
    expect(event.wicket?.bowlerCredited).toBe(true);
    expect(state.wickets).toBe(1);
    expect(state.striker).toBeNull();
    expect(state.needsNewBatter).toBe(true);
    expect(() => applyDelivery(state, d({ kind: 'normal', runs: 0 }), STANDARD_RULES)).toThrow(/incoming batter/);
    const s2 = selectNewBatter(state, 'C');
    expect(s2.striker).toBe('C');
    expect(s2.nonStriker).toBe('B');
  });
  it('caught & bowled: bowler is the catcher and gets credit', () => {
    const { event } = applyDelivery(fresh(), d({ kind: 'normal', runs: 0, wicket: { type: 'caught_and_bowled' } }), STANDARD_RULES);
    expect(event.wicket?.fielderId).toBe('X');
    expect(event.wicket?.bowlerCredited).toBe(true);
  });
  it('run out does not credit the bowler; can dismiss the non-striker', () => {
    const { event, state } = applyDelivery(
      fresh(),
      d({ kind: 'normal', runs: 1, completedRuns: 0, wicket: { type: 'run_out', dismissedPlayerId: 'B' } }),
      STANDARD_RULES,
    );
    expect(event.wicket?.bowlerCredited).toBe(false);
    expect(state.nonStriker).toBeNull();
    expect(state.striker).toBe('A');
  });
  it('rejects invalid dismissals on illegal deliveries', () => {
    expect(() => applyDelivery(fresh(), d({ kind: 'noball', runs: 0, wicket: { type: 'bowled' } }), STANDARD_RULES)).toThrow(/not permitted/);
    expect(() => applyDelivery(fresh(), d({ kind: 'wide', runs: 0, wicket: { type: 'lbw' } }), STANDARD_RULES)).toThrow(/not permitted/);
    const ok = applyDelivery(fresh(), d({ kind: 'wide', runs: 0, wicket: { type: 'stumped', fielderId: 'W' } }), STANDARD_RULES);
    expect(ok.event.legal).toBe(false);
    expect(ok.state.wickets).toBe(1);
  });
  it('rejects caught without a fielder', () => {
    expect(() => applyDelivery(fresh(), d({ kind: 'normal', runs: 0, wicket: { type: 'caught' } }), STANDARD_RULES)).toThrow(/fielder/);
  });
  it('innings completes when all out', () => {
    const rules = { ...STANDARD_RULES, maxWickets: 1 };
    const { state } = applyDelivery(fresh(), d({ kind: 'normal', runs: 0, wicket: { type: 'bowled' } }), rules);
    expect(state.completed).toBe(true);
  });
});

describe('idempotency & validation', () => {
  it('rejects a duplicate idempotency key', () => {
    const input = d({ kind: 'normal', runs: 1 });
    const { state } = applyDelivery(fresh(), input, STANDARD_RULES);
    expect(() => applyDelivery(state, input, STANDARD_RULES)).toThrow(/already recorded/);
  });
  it('requires different batters', () => {
    expect(() => startInnings('A', 'A', 'X')).toThrow(ScoringError);
  });
});
