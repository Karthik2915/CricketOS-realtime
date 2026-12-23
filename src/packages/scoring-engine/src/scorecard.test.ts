import { describe, expect, it } from 'vitest';
import {
  applyDelivery, buildInningsCard, DeliveryInput, endInnings, InningsState, LedgerEntry, retireBatter,
  selectNewBatter, selectNewBowler, startInnings, STANDARD_RULES, RulesConfig,
} from './index.js';

const names: Record<string, string> = { A: 'Asha', B: 'Bala', C: 'Chitra', D: 'Dev', X: 'Xavier', Y: 'Yash', F: 'Farid' };
let k = 0;
const d = (p: Partial<DeliveryInput> & Pick<DeliveryInput, 'kind' | 'runs'>): DeliveryInput => ({ idempotencyKey: `s${++k}`, ...p });

/** Drives the engine like the server does and records the ledger. */
function innings(rules: RulesConfig = { ...STANDARD_RULES, maxOvers: 20 }) {
  let state: InningsState = startInnings('A', 'B', 'X');
  const entries: LedgerEntry[] = [];
  return {
    get state() { return state; },
    entries,
    ball(input: Parameters<typeof d>[0]) {
      const payload = d(input);
      const r = applyDelivery(state, payload, rules);
      state = r.state;
      entries.push({ entry: 'delivery', payload, computed: r.event });
    },
    batter(id: string) { state = selectNewBatter(state, id); entries.push({ entry: 'new_batter', payload: { playerId: id } }); },
    bowler(id: string) { state = selectNewBowler(state, id); entries.push({ entry: 'new_bowler', payload: { bowlerId: id } }); },
    retire(id: string) { state = retireBatter(state, id); entries.push({ entry: 'retire', payload: { playerId: id } }); },
    card() {
      return buildInningsCard({ rules, opening: { striker: 'A', nonStriker: 'B', bowler: 'X' }, entries, battingSquad: ['A', 'B', 'C', 'D'], names, state });
    },
  };
}

describe('scorecard', () => {
  it('credits batter, bowler and extras correctly', () => {
    const i = innings();
    i.ball({ kind: 'normal', runs: 1 });          // A 1, strike -> B
    i.ball({ kind: 'normal', runs: 4 });          // B 4
    i.ball({ kind: 'wide', runs: 0 });            // 1 wide, no strike change
    i.ball({ kind: 'noball', runs: 2 });          // bat 2 + nb 1
    i.ball({ kind: 'bye', runs: 1 });
    i.ball({ kind: 'legbye', runs: 2 });
    const c = i.card();
    expect(c.runs).toBe(1 + 4 + 1 + 3 + 1 + 2);
    expect(c.extras).toMatchObject({ wides: 1, noBalls: 1, byes: 1, legByes: 2, total: 5 });
    const b = c.batting.find((x) => x.playerId === 'B')!;
    expect(b.runs).toBe(6);           // 4 + 2 off the no-ball
    expect(b.balls).toBe(3);          // the four, the no-ball and the bye (a wide is never faced)
    const x = c.bowling.find((l) => l.playerId === 'X')!;
    expect(x.runs).toBe(1 + 4 + 1 + 3);  // byes/leg-byes are not charged to the bowler
    expect(x.wides).toBe(1);
    expect(x.noBalls).toBe(1);
    expect(x.legalBalls).toBe(4);
  });

  it('counts boundaries, strike rate and maidens', () => {
    const i = innings();
    for (let n = 0; n < 6; n++) i.ball({ kind: 'normal', runs: 0 });
    i.bowler('Y');
    i.ball({ kind: 'normal', runs: 6 });
    i.ball({ kind: 'normal', runs: 4 });
    const c = i.card();
    const x = c.bowling.find((l) => l.playerId === 'X')!;
    expect(x.maidens).toBe(1);
    expect(x.overs).toBe('1.0');
    expect(x.economy).toBe(0);
    const b = c.batting.find((l) => l.playerId === 'B')!; // after the over, B is on strike
    expect(b.sixes).toBe(1);
    expect(b.fours).toBe(1);
    expect(c.overList[0]).toMatchObject({ over: 1, maiden: true, runs: 0, complete: true });
    expect(c.thisOver).toEqual(['6', '4']);
  });

  it('records dismissals, fall of wickets and partnerships', () => {
    const i = innings();
    i.ball({ kind: 'normal', runs: 2 });
    i.ball({ kind: 'normal', runs: 1 });
    i.ball({ kind: 'normal', runs: 0, wicket: { type: 'caught', fielderId: 'Y' } }); // A (on strike after 2+1?) see below
    const mid = i.card();
    expect(mid.wickets).toBe(1);
    expect(mid.fallOfWickets).toHaveLength(1);
    const out = mid.batting.find((l) => l.status === 'out')!;
    expect(out.dismissal).toBe(`c Yash b Xavier`);
    expect(mid.partnerships[0]).toMatchObject({ endedByWicket: 1, runs: 3 });
    i.batter('C');
    i.ball({ kind: 'normal', runs: 4 });
    const c = i.card();
    expect(c.yetToBat.map((p) => p.playerId)).toEqual(['D']);
    const last = c.partnerships[c.partnerships.length - 1];
    expect(last.endedByWicket).toBeNull();
    expect(last.runs).toBe(4);
  });

  it('retired hurt is not a wicket and the batter can return', () => {
    const i = innings();
    i.ball({ kind: 'normal', runs: 3 }); // A scores 3, strike moves to B
    i.retire('A');
    expect(i.state.wickets).toBe(0);
    i.batter('C');
    i.ball({ kind: 'normal', runs: 1 });
    let c = i.card();
    expect(c.batting.find((l) => l.playerId === 'A')!.status).toBe('retired_hurt');
    expect(c.wickets).toBe(0);
    i.state.needsNewBatter; // no further selection needed
    // A returns after someone is dismissed
    i.ball({ kind: 'normal', runs: 0, wicket: { type: 'bowled' } });
    i.batter('A');
    c = i.card();
    expect(c.batting.find((l) => l.playerId === 'A')!.status).toBe('not_out');
    expect(c.batting.find((l) => l.playerId === 'A')!.runs).toBe(3);
  });

  it('endInnings closes the innings by hand', () => {
    const i = innings();
    i.ball({ kind: 'normal', runs: 1 });
    const s = endInnings(i.state, 'declared');
    expect(s.completed).toBe(true);
    expect(() => applyDelivery(s, d({ kind: 'normal', runs: 1 }), STANDARD_RULES)).toThrow();
  });
});
