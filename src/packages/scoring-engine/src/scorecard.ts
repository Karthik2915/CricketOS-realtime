import { ballLabel, dismissalText, oversText, round, runRate } from './format.js';
import type { BallEvent, DismissalType, InningsState, RulesConfig } from './types.js';

/** One row of the append-only ledger, as stored by the server. */
export interface LedgerEntry {
  entry: 'delivery' | 'new_batter' | 'new_bowler' | 'retire' | 'end_innings';
  payload: any;
  /** Engine output for deliveries. */
  computed?: BallEvent | null;
}

export interface BattingLine {
  playerId: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number | null;
  /** 'out' | 'not out' | 'retired hurt' | 'yet to bat' */
  status: 'out' | 'not_out' | 'retired_hurt';
  dismissal: string;
  dismissalType?: DismissalType;
  /** At the crease right now. */
  atCrease: boolean;
  onStrike: boolean;
}

export interface BowlingLine {
  playerId: string;
  name: string;
  legalBalls: number;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  wides: number;
  noBalls: number;
  dots: number;
  economy: number | null;
  current: boolean;
}

export interface Extras {
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  penalty: number;
  total: number;
}

export interface FallOfWicket {
  wicketNo: number;
  runs: number;
  overs: string;
  playerId: string;
  name: string;
}

export interface Partnership {
  /** Wicket that ended the partnership, or null while unbroken. */
  endedByWicket: number | null;
  runs: number;
  balls: number;
  batters: { playerId: string; name: string; runs: number; balls: number }[];
}

export interface OverSummary {
  over: number; // 1-based
  bowlerId: string | null;
  bowler: string;
  runs: number;
  wickets: number;
  balls: string[];
  maiden: boolean;
  complete: boolean;
}

export interface InningsCard {
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number | null;
  extras: Extras;
  batting: BattingLine[];
  yetToBat: { playerId: string; name: string }[];
  bowling: BowlingLine[];
  fallOfWickets: FallOfWicket[];
  partnerships: Partnership[];
  overList: OverSummary[];
  thisOver: string[];
  completed: boolean;
  endedReason?: string;
}

export interface InningsCardInput {
  rules: RulesConfig;
  opening: { striker: string; nonStriker: string; bowler: string };
  entries: LedgerEntry[];
  /** Everyone eligible to bat, in batting order of the squad (used for "yet to bat"). */
  battingSquad: string[];
  names: Record<string, string>;
  /** Final innings state, used to flag who is at the crease. */
  state?: Pick<InningsState, 'striker' | 'nonStriker' | 'bowler' | 'retiredHurt' | 'completed' | 'endedReason'> | null;
}

const FACED = new Set(['normal', 'noball', 'bye', 'legbye']);

/**
 * Derive the full scorecard of one innings from its ledger. Pure: the server and the scorer's
 * browser both call it, so an offline scorer sees the same numbers the server will compute.
 */
export function buildInningsCard(input: InningsCardInput): InningsCard {
  const { rules, opening, entries, names } = input;
  const bpo = rules.ballsPerOver;
  const nm = (id?: string | null) => (id ? names[id] ?? 'Unknown' : '');

  const bat = new Map<string, BattingLine>();
  const order: string[] = [];
  const ensureBatter = (id: string) => {
    let l = bat.get(id);
    if (!l) {
      l = { playerId: id, name: nm(id), runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: null, status: 'not_out', dismissal: 'not out', atCrease: false, onStrike: false };
      bat.set(id, l);
      order.push(id);
    }
    return l;
  };
  ensureBatter(opening.striker);
  ensureBatter(opening.nonStriker);

  const bowl = new Map<string, BowlingLine>();
  const overRuns = new Map<string, { legal: number; runs: number }>(); // bowler|over -> maiden bookkeeping
  const ensureBowler = (id: string) => {
    let l = bowl.get(id);
    if (!l) {
      l = { playerId: id, name: nm(id), legalBalls: 0, overs: '0.0', maidens: 0, runs: 0, wickets: 0, wides: 0, noBalls: 0, dots: 0, economy: null, current: false };
      bowl.set(id, l);
    }
    return l;
  };
  ensureBowler(opening.bowler);

  const extras: Extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalty: 0, total: 0 };
  const fow: FallOfWicket[] = [];
  const overs = new Map<number, OverSummary>();
  const partnerships: Partnership[] = [];

  let runs = 0, wickets = 0, legalBalls = 0;
  let pair: { a: string; b: string; runs: number; balls: number; ra: number; rb: number; ba: number; bb: number } | null = {
    a: opening.striker, b: opening.nonStriker, runs: 0, balls: 0, ra: 0, rb: 0, ba: 0, bb: 0,
  };
  const closePair = (wicketNo: number | null) => {
    if (!pair) return;
    partnerships.push({
      endedByWicket: wicketNo,
      runs: pair.runs,
      balls: pair.balls,
      batters: [
        { playerId: pair.a, name: nm(pair.a), runs: pair.ra, balls: pair.ba },
        { playerId: pair.b, name: nm(pair.b), runs: pair.rb, balls: pair.bb },
      ],
    });
    pair = null;
  };
  const retired: string[] = [];
  const crease = new Set<string>([opening.striker, opening.nonStriker]);

  for (const e of entries) {
    if (e.entry === 'new_batter') {
      const id = e.payload.playerId as string;
      ensureBatter(id);
      crease.add(id);
      const idx = retired.indexOf(id);
      if (idx >= 0) {
        retired.splice(idx, 1);
        bat.get(id)!.status = 'not_out';
        bat.get(id)!.dismissal = 'not out';
      }
      if (!pair) pair = { a: id, b: '', runs: 0, balls: 0, ra: 0, rb: 0, ba: 0, bb: 0 };
      else if (!pair.b) pair.b = id;
      continue;
    }
    if (e.entry === 'new_bowler') {
      ensureBowler(e.payload.bowlerId as string);
      continue;
    }
    if (e.entry === 'retire') {
      const id = e.payload.playerId as string;
      const l = ensureBatter(id);
      l.status = 'retired_hurt';
      l.dismissal = 'retired hurt';
      retired.push(id);
      closePair(null);
      crease.delete(id);
      // the surviving batter stays; a new pair forms when the replacement arrives
      const survivor = [...crease][0];
      pair = survivor ? { a: survivor, b: '', runs: 0, balls: 0, ra: 0, rb: 0, ba: 0, bb: 0 } : null;
      continue;
    }
    if (e.entry !== 'delivery' || !e.computed) continue;
    const c = e.computed;

    // --- team totals
    runs += c.teamRuns;
    if (c.legal) legalBalls += 1;
    extras.wides += c.wideExtras;
    extras.noBalls += c.noBallExtras;
    extras.byes += c.byes;
    extras.legByes += c.legByes;
    extras.penalty += c.penaltyRuns;

    // --- batter
    const striker = ensureBatter(c.strikerBefore ?? opening.striker);
    striker.runs += c.batterRuns;
    if (FACED.has(c.kind)) striker.balls += 1;
    if (c.boundaryRuns && c.batterRuns === 4) striker.fours += 1;
    if (c.boundaryRuns && c.batterRuns === 6) striker.sixes += 1;

    // --- bowler
    const bw = ensureBowler(c.bowlerId ?? opening.bowler);
    bw.runs += c.bowlerRuns;
    if (c.legal) bw.legalBalls += 1;
    if (c.kind === 'wide') bw.wides += 1;
    if (c.kind === 'noball') bw.noBalls += 1;
    if (c.legal && c.bowlerRuns === 0 && c.kind !== 'declared') bw.dots += 1;
    if (c.wicket?.bowlerCredited) bw.wickets += 1;
    const key = `${bw.playerId}|${c.overIndex}`;
    const o = overRuns.get(key) ?? { legal: 0, runs: 0 };
    o.runs += c.bowlerRuns;
    if (c.legal) o.legal += 1;
    overRuns.set(key, o);

    // --- over strip
    let ov = overs.get(c.overIndex);
    if (!ov) {
      ov = { over: c.overIndex + 1, bowlerId: bw.playerId, bowler: bw.name, runs: 0, wickets: 0, balls: [], maiden: false, complete: false };
      overs.set(c.overIndex, ov);
    }
    ov.runs += c.teamRuns;
    if (c.wicket) ov.wickets += 1;
    ov.balls.push(ballLabel(c));
    if (c.overCompleted) ov.complete = true;

    // --- partnership
    if (pair) {
      pair.runs += c.teamRuns;
      pair.balls += FACED.has(c.kind) ? 1 : 0;
      const sid = c.strikerBefore;
      if (sid === pair.a) { pair.ra += c.batterRuns; pair.ba += FACED.has(c.kind) ? 1 : 0; }
      else if (sid === pair.b) { pair.rb += c.batterRuns; pair.bb += FACED.has(c.kind) ? 1 : 0; }
    }

    // --- wicket
    if (c.wicket) {
      wickets += 1;
      const out = ensureBatter(c.wicket.dismissedPlayerId);
      out.status = 'out';
      out.dismissalType = c.wicket.type;
      out.dismissal = dismissalText(c.wicket, c.bowlerId, names);
      fow.push({ wicketNo: c.wicket.wicketNumber, runs, overs: oversText(legalBalls, bpo), playerId: out.playerId, name: out.name });
      const remaining = pair && pair.a === out.playerId ? pair.b : pair?.b === out.playerId ? pair.a : '';
      crease.delete(out.playerId);
      closePair(c.wicket.wicketNumber);
      pair = remaining ? { a: remaining, b: '', runs: 0, balls: 0, ra: 0, rb: 0, ba: 0, bb: 0 } : null;
    }
  }
  if (pair && pair.a && (pair.b || pair.runs || pair.balls)) closePairUnbroken();
  function closePairUnbroken() {
    if (!pair) return;
    const p = pair;
    partnerships.push({
      endedByWicket: null,
      runs: p.runs,
      balls: p.balls,
      batters: [
        { playerId: p.a, name: nm(p.a), runs: p.ra, balls: p.ba },
        ...(p.b ? [{ playerId: p.b, name: nm(p.b), runs: p.rb, balls: p.bb }] : []),
      ],
    });
  }

  extras.total = extras.wides + extras.noBalls + extras.byes + extras.legByes + extras.penalty;

  // --- finish batting lines
  const st = input.state;
  const batting = order.map((id) => {
    const l = bat.get(id)!;
    l.strikeRate = l.balls ? round((l.runs / l.balls) * 100, 1) : null;
    l.atCrease = !!st && (st.striker === id || st.nonStriker === id);
    l.onStrike = !!st && st.striker === id;
    if (l.status === 'not_out' && st?.completed && !l.atCrease) l.dismissal = 'not out';
    return l;
  });
  const appeared = new Set(order);
  const yetToBat = input.battingSquad.filter((id) => !appeared.has(id)).map((id) => ({ playerId: id, name: nm(id) }));

  // --- finish bowling lines
  const bowling = [...bowl.values()].map((l) => {
    l.overs = oversText(l.legalBalls, bpo);
    l.economy = runRate(l.runs, l.legalBalls, bpo);
    l.current = !!st && st.bowler === l.playerId;
    let maidens = 0;
    for (const [k, v] of overRuns) if (k.startsWith(`${l.playerId}|`) && v.legal === bpo && v.runs === 0) maidens += 1;
    l.maidens = maidens;
    return l;
  }).filter((l) => l.legalBalls > 0 || l.runs > 0 || l.current);

  const overList = [...overs.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => {
    const m = overRuns.get(`${v.bowlerId}|${v.over - 1}`);
    v.maiden = !!m && m.legal === bpo && m.runs === 0;
    return v;
  });
  const last = overList[overList.length - 1];
  const thisOver = last && !last.complete ? last.balls : [];

  return {
    runs, wickets, legalBalls,
    overs: oversText(legalBalls, bpo),
    runRate: runRate(runs, legalBalls, bpo),
    extras, batting, yetToBat, bowling,
    fallOfWickets: fow, partnerships, overList, thisOver,
    completed: !!st?.completed,
    endedReason: st?.endedReason,
  };
}
