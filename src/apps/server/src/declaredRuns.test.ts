import { describe, expect, it } from 'vitest';
import { applyDelivery, buildInningsCard, startInnings, STANDARD_RULES, type DeliveryInput, type LedgerEntry } from '@cricketos/scoring-engine';
import { inningsRules, refreshComputed, replay } from './matchService.js';

const opening = { striker: 'A', nonStriker: 'B', bowler: 'X' };
const del = (i: number, kind: DeliveryInput['kind'], runs: number): LedgerEntry => ({ entry: 'delivery', payload: { idempotencyKey: `k${i}-xxxxxxxx`, kind, runs } });

/** A ledger written under the OLD rule: declared runs did not use a ball, so the stored `computed` says legal:false. */
function legacyLedger(): LedgerEntry[] {
  const oldRules = { ...STANDARD_RULES, declaredCountsAsLegalBall: false };
  let st = startInnings('A', 'B', 'X');
  return [del(1, 'declared', 2), ...[2, 3, 4, 5, 6].map((i) => del(i, 'normal', 0))].map((e) => {
    const r = applyDelivery(st, e.payload, oldRules); st = r.state; return { ...e, computed: r.event };
  });
}

describe('declared runs count as a ball', () => {
  it('frozen "not a ball" rules are corrected for an innings still in progress', () => {
    const inn = { rules: { ...STANDARD_RULES, declaredCountsAsLegalBall: false }, state: { completed: false } };
    expect(inningsRules(inn, {}, {}).declaredCountsAsLegalBall).toBe(true);
  });
  it('a finished innings keeps the rules it was played under', () => {
    const inn = { rules: { ...STANDARD_RULES, declaredCountsAsLegalBall: false }, state: { completed: true } };
    expect(inningsRules(inn, {}, {}).declaredCountsAsLegalBall).toBe(false);
  });
  it('new innings use the new default', () => {
    expect(inningsRules(null, {}, {}).declaredCountsAsLegalBall).toBe(true);
  });
  it('old ledger rows are recomputed: the declared ball now fills the over', () => {
    const entries = legacyLedger();
    expect(entries.filter((e) => e.computed?.legal).length).toBe(5); // as stored: 5 legal balls
    const rules = { ...STANDARD_RULES, declaredCountsAsLegalBall: true };
    const fresh = refreshComputed(opening, entries.slice(0, 5), rules); // 1 declared + 4 normal balls = 5 balls so far
    expect(fresh.every((e) => e.computed?.legal)).toBe(true);
    const state = replay(opening, entries.slice(0, 5), rules);
    expect(state.legalBalls).toBe(5);
    const card = buildInningsCard({ rules, opening, entries: fresh, battingSquad: ['A', 'B'], names: {}, state });
    expect(card.legalBalls).toBe(5);
    expect(card.overs).toBe('0.5');
    // the sixth ball now ends the over, not the seventh
    const done = replay(opening, [...entries.slice(0, 5), entries[5]], rules);
    expect(done.needsNewBowler).toBe(true);
  });
});
