import {
  applyDelivery, buildInningsCard, chaseInfo, chaseText, endInnings, InningsCard, InningsState, LedgerEntry, retireBatter,
  RulesConfig, ScoringError, selectNewBatter, selectNewBowler, startInnings,
} from '@cricketos/scoring-engine';
import type { Queued } from '../offlineQueue';

export interface ServerInnings {
  inningsNo: number;
  battingTeamId: string;
  bowlingTeamId: string;
  opening: { striker: string; nonStriker: string; bowler: string };
  rules: RulesConfig;
  entries: (LedgerEntry & { seq?: number })[];
}

export interface Derived {
  state: InningsState;
  card: InningsCard;
  /** Ledger including unsynced events, with engine output filled in. */
  ledger: LedgerEntry[];
  /** Unsynced events the engine refuses on top of the server state (should be rare). */
  invalid: { id: string; message: string }[];
}

/** Apply one ledger entry to the state. Throws ScoringError when the engine refuses it. */
export function applyEntry(state: InningsState, e: { entry: string; payload: any }, rules: RulesConfig): { state: InningsState; computed: any } {
  switch (e.entry) {
    case 'delivery': { const r = applyDelivery(state, e.payload, rules); return { state: r.state, computed: r.event }; }
    case 'new_batter': return { state: selectNewBatter(state, e.payload.playerId, e.payload.end), computed: null };
    case 'new_bowler': return { state: selectNewBowler(state, e.payload.bowlerId), computed: null };
    case 'retire': return { state: retireBatter(state, e.payload.playerId), computed: null };
    case 'end_innings': return { state: endInnings(state, e.payload.reason ?? 'ended'), computed: null };
    default: throw new ScoringError('UNKNOWN', 'Unknown entry');
  }
}

/**
 * Server ledger + this device's unsynced events -> current innings, using the same engine the server runs.
 * This is what lets a scorer keep going with no signal.
 */
export function deriveInnings(inn: ServerInnings, pending: Queued[], names: Record<string, string>, battingSquad: string[]): Derived {
  let state = startInnings(inn.opening.striker, inn.opening.nonStriker, inn.opening.bowler);
  const ledger: LedgerEntry[] = [];
  for (const e of inn.entries) {
    try {
      const r = applyEntry(state, e, inn.rules);
      state = r.state;
      ledger.push({ entry: e.entry, payload: e.payload, computed: e.computed ?? r.computed });
    } catch { /* server entries are authoritative; a mismatch would only mean a newer engine, so skip */ }
  }
  const invalid: Derived['invalid'] = [];
  for (const q of pending) {
    if (q.status !== 'pending' || q.inningsNo !== inn.inningsNo) continue;
    try {
      const r = applyEntry(state, q.body, inn.rules);
      state = r.state;
      ledger.push({ entry: q.body.entry, payload: q.body.payload, computed: r.computed });
    } catch (e) { invalid.push({ id: q.id, message: (e as Error).message }); }
  }
  const card = buildInningsCard({ rules: inn.rules, opening: inn.opening, entries: ledger, battingSquad, names, state });
  return { state, card, ledger, invalid };
}

export function chaseFor(first: Derived | null, second: Derived, rules: RulesConfig) {
  if (!first) return null;
  const bpo = rules.ballsPerOver;
  const info = chaseInfo({ runs: first.card.runs }, { runs: second.card.runs, legalBalls: second.card.legalBalls }, (rules.maxOvers ?? 20) * bpo, bpo);
  return { ...info, text: chaseText(info, bpo) };
}

export const uid = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
