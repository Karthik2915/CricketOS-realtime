import {
  applyDelivery, buildInningsCard, chaseInfo, chaseText, endInnings, HUNDRED_RULES, InningsCard, InningsState, LedgerEntry,
  matchOutcome, retireBatter, RulesConfig, selectNewBatter, selectNewBowler, startInnings, STANDARD_RULES, ChaseInfo,
} from '@cricketos/scoring-engine';
import { BallEventModel, Innings, Match, Player, Team } from './models.js';
import { buildManualInningsCard, manualPlayerIds } from './manualCard.js';
import { HttpError } from './http.js';

/** Rules profile for a tournament's format, before per-innings details (wickets available, target) are applied. */
export function baseRules(t: any, match: any): RulesConfig {
  const base = t?.format === 'the_hundred' ? HUNDRED_RULES : STANDARD_RULES;
  return { ...base, freeHitOnNoBall: !!t?.freeHitOnNoBall, maxOvers: base.maxOvers ?? match?.overs ?? t?.oversPerInnings ?? 20 };
}

/** The rules frozen on the innings, or a reconstruction for innings created before rules were stored. */
export function inningsRules(inn: any, t: any, match: any): RulesConfig {
  const rules = inn?.rules ? ({ ...baseRules(t, match), ...inn.rules } as RulesConfig) : baseRules(t, match);
  // 1D/2D/3D always count as a ball bowled. Innings that were frozen with the old "declared runs are not a ball" rule are
  // corrected while they are still being scored; finished innings keep the rules they were played under, so history is stable.
  if (!inn?.state?.completed) rules.declaredCountsAsLegalBall = true;
  return rules;
}

export interface OpeningIds { striker: string; nonStriker: string; bowler: string }

/**
 * Re-run the engine over a ledger so every delivery's computed fields (legal ball, over number, ball-in-over) follow the
 * current rules, not the rules in force when the row was written. Falls back to the stored rows if the replay fails.
 */
export function refreshComputed(opening: OpeningIds, entries: LedgerEntry[], rules: RulesConfig): LedgerEntry[] {
  try {
    let state = startInnings(opening.striker, opening.nonStriker, opening.bowler);
    return entries.map((e) => {
      if (e.entry === 'delivery') { const r = applyDelivery(state, e.payload, rules); state = r.state; return { ...e, computed: r.event }; }
      if (e.entry === 'new_batter') state = selectNewBatter(state, e.payload.playerId, e.payload.end);
      else if (e.entry === 'new_bowler') state = selectNewBowler(state, e.payload.bowlerId);
      else if (e.entry === 'retire') state = retireBatter(state, e.payload.playerId);
      else if (e.entry === 'end_innings') state = endInnings(state, e.payload.reason ?? 'ended');
      return e;
    });
  } catch { return entries; }
}

/** Rebuild innings state from ledger rows (voided entries must already be excluded). */
export function replay(opening: OpeningIds, entries: LedgerEntry[], rules: RulesConfig): InningsState {
  let state = startInnings(opening.striker, opening.nonStriker, opening.bowler);
  for (const e of entries) {
    if (e.entry === 'delivery') state = applyDelivery(state, e.payload, rules).state;
    else if (e.entry === 'new_batter') state = selectNewBatter(state, e.payload.playerId, e.payload.end);
    else if (e.entry === 'new_bowler') state = selectNewBowler(state, e.payload.bowlerId);
    else if (e.entry === 'retire') state = retireBatter(state, e.payload.playerId);
    else if (e.entry === 'end_innings') state = endInnings(state, e.payload.reason ?? 'ended');
  }
  return state;
}

export async function loadEntries(matchId: unknown, inningsNo: number): Promise<(LedgerEntry & { seq: number })[]> {
  const rows: any[] = await BallEventModel.find({ matchId, inningsNo, voided: false }).sort({ seq: 1 }).select('seq entry payload computed').lean();
  return rows.map((r) => ({ seq: r.seq, entry: r.entry, payload: r.payload, computed: r.computed }));
}

export const publicState = (s: InningsState) => {
  const { seen, ...rest } = s;
  void seen;
  return rest;
};

// ---------------------------------------------------------------------------
// Match view (scorecard) with a small version-keyed cache.
// ---------------------------------------------------------------------------
export interface TeamRef { id: string; name: string; shortName?: string }

export interface InningsView {
  inningsNo: number;
  battingTeam: TeamRef;
  bowlingTeam: TeamRef;
  rules: Pick<RulesConfig, 'ballsPerOver' | 'maxOvers' | 'maxWickets' | 'freeHitOnNoBall'> & { target?: number };
  card: InningsCard;
  state: Omit<InningsState, 'seen'>;
  chase: (ChaseInfo & { text: string }) | null;
}

export interface MatchView {
  id: string;
  version: number;
  status: string;
  scheduledAt?: Date;
  ground?: string;
  overs: number;
  format: string;
  tournament: { id: string; name: string; visibility: string };
  teamA: TeamRef;
  teamB: TeamRef;
  toss: { winner: TeamRef; decision: 'bat' | 'bowl' } | null;
  result: any;
  stage: string;
  label?: string;
  motm: null | { playerId: string; name: string; team: string | null };
  innings: InningsView[];
  /** One line for cards: "Lions 120/4 (14.2 ov)". */
  headline: string;
}

const cache = new Map<string, MatchView>();
const CACHE_MAX = 300;

const ref = (t: any): TeamRef => ({ id: String(t._id), name: t.name, shortName: t.shortName });

function collectIds(entries: LedgerEntry[], opening: any, into: Set<string>) {
  for (const v of Object.values(opening ?? {})) if (typeof v === 'string') into.add(v);
  for (const e of entries) {
    const p = e.payload ?? {};
    if (p.playerId) into.add(String(p.playerId));
    if (p.bowlerId) into.add(String(p.bowlerId));
    const c = e.computed;
    if (c) {
      for (const v of [c.strikerBefore, c.nonStrikerBefore, c.bowlerId, c.wicket?.dismissedPlayerId, c.wicket?.fielderId]) if (v) into.add(String(v));
    }
  }
}

export async function playerNames(ids: Iterable<string>): Promise<Record<string, string>> {
  const list = [...new Set(ids)];
  if (!list.length) return {};
  const rows: any[] = await Player.find({ _id: { $in: list } }).select('fullName').lean();
  return Object.fromEntries(rows.map((p) => [String(p._id), p.fullName]));
}

export async function buildMatchView(match: any, tournament: any): Promise<MatchView> {
  const key = `${match._id}:${match.version}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const [teams, inningsDocs]: any[] = await Promise.all([
    Team.find({ _id: { $in: [match.teamA, match.teamB] } }).select('name shortName squad').lean(),
    Innings.find({ matchId: match._id }).sort({ inningsNo: 1 }).lean(),
  ]);
  const teamById = new Map<string, any>(teams.map((t: any) => [String(t._id), t]));
  const tA = teamById.get(String(match.teamA)), tB = teamById.get(String(match.teamB));
  if (!tA || !tB) throw new HttpError(404, 'NOT_FOUND', 'Match teams are missing');

  const entriesByInnings = await Promise.all(inningsDocs.map((i: any) => loadEntries(match._id, i.inningsNo)));
  const ids = new Set<string>();
  teams.forEach((t: any) => t.squad.forEach((p: any) => ids.add(String(p))));
  inningsDocs.forEach((i: any, n: number) => { collectIds(entriesByInnings[n], i.opening, ids); if (i.manual) manualPlayerIds(i.manual).forEach((p) => ids.add(p)); });
  if (match.motm?.playerId) ids.add(String(match.motm.playerId));
  const names = await playerNames(ids);

  const innings: InningsView[] = inningsDocs.map((inn: any, n: number) => {
    const rules = inningsRules(inn, tournament, match);
    const entries = inn.manual ? entriesByInnings[n] : refreshComputed(inn.opening, entriesByInnings[n], rules);
    // A scorecard typed in after the match has no ledger to replay: its card comes from the stored lines.
    const state = inn.manual ? inn.state : replay(inn.opening, entries, rules);
    const batting = teamById.get(String(inn.battingTeam))!;
    const bowling = teamById.get(String(inn.bowlingTeam))!;
    const card = inn.manual
      ? buildManualInningsCard(inn.manual, (id) => names[id] ?? 'Unknown', rules.ballsPerOver)
      : buildInningsCard({ rules, opening: inn.opening, entries, names, state, battingSquad: batting.squad.map(String) });
    let chase: InningsView['chase'] = null;
    if (inn.inningsNo === 2 && inningsDocs[0]?.state) {
      const info = chaseInfo({ runs: inningsDocs[0].state.runs }, { runs: state.runs, legalBalls: state.legalBalls }, (rules.maxOvers ?? 20) * rules.ballsPerOver, rules.ballsPerOver);
      chase = { ...info, text: chaseText(info, rules.ballsPerOver) };
    }
    return {
      inningsNo: inn.inningsNo, battingTeam: ref(batting), bowlingTeam: ref(bowling),
      rules: { ballsPerOver: rules.ballsPerOver, maxOvers: rules.maxOvers, maxWickets: rules.maxWickets, freeHitOnNoBall: rules.freeHitOnNoBall, target: rules.target },
      card, state: publicState(state), chase,
    };
  });

  const last = innings[innings.length - 1];
  const view: MatchView = {
    id: String(match._id), version: match.version ?? 0, status: match.status, scheduledAt: match.scheduledAt, ground: match.ground, overs: match.overs,
    format: tournament.format,
    tournament: { id: String(tournament._id), name: tournament.name, visibility: tournament.visibility },
    teamA: ref(tA), teamB: ref(tB),
    toss: match.toss?.winner ? { winner: ref(teamById.get(String(match.toss.winner)) ?? tA), decision: match.toss.decision } : null,
    stage: match.stage ?? 'league', label: match.label,
    motm: match.motm?.playerId ? { playerId: String(match.motm.playerId), name: names[String(match.motm.playerId)] ?? 'Unknown', team: teams.find((t: any) => t.squad.some((p: any) => String(p) === String(match.motm.playerId)))?.name ?? null } : null,
    result: match.result?.text || match.result?.reason ? { ...match.result, winnerTeamId: match.result.winnerTeamId ? String(match.result.winnerTeamId) : null } : null,
    innings,
    headline: last ? `${last.battingTeam.name} ${last.card.runs}/${last.card.wickets} (${last.card.overs} ov)` : '',
  };
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(key, view);
  return view;
}

/** Compact payload pushed to the match room and the home ticker after every change. */
export function liveSummary(view: MatchView) {
  const last = view.innings[view.innings.length - 1];
  return {
    matchId: view.id, version: view.version, status: view.status,
    inningsNo: last?.inningsNo ?? null,
    battingTeamId: last?.battingTeam.id ?? null,
    runs: last?.card.runs ?? 0, wickets: last?.card.wickets ?? 0, legalBalls: last?.card.legalBalls ?? 0,
    ballsPerOver: last?.rules.ballsPerOver ?? 6, overs: view.overs,
    chase: last?.chase?.text ?? null, result: view.result?.text ?? null,
  };
}

/** Status/result bookkeeping after any change to an innings. Returns the fields to write on the match. */
export async function statusAfterChange(match: any, inningsNo: number, state: InningsState, rules: RulesConfig) {
  const set: Record<string, unknown> = {};
  const unset: Record<string, 1> = {};
  if (state.completed) {
    if (inningsNo === 1) {
      set.status = 'innings_break';
    } else {
      const inns: any[] = await Innings.find({ matchId: match._id, inningsNo: { $in: [1, 2] } }).sort({ inningsNo: 1 }).lean();
      const first = inns.find((i) => i.inningsNo === 1);
      const teams: any[] = await Team.find({ _id: { $in: [match.teamA, match.teamB] } }).select('name').lean();
      const nameOf = Object.fromEntries(teams.map((t) => [String(t._id), t.name]));
      const outcome = matchOutcome(
        { teamId: String(first.battingTeam), runs: first.state.runs, wickets: first.state.wickets, legalBalls: first.state.legalBalls, completed: true },
        { teamId: String(inns.find((i) => i.inningsNo === 2)!.battingTeam), runs: state.runs, wickets: state.wickets, legalBalls: state.legalBalls, completed: true },
        nameOf, (rules.maxOvers ?? 20) * rules.ballsPerOver, rules.maxWickets, rules.ballsPerOver,
      );
      set.status = 'completed';
      set.result = { winnerTeamId: outcome.winnerTeamId ?? undefined, tie: outcome.tie, marginType: outcome.marginType ?? undefined, margin: outcome.margin ?? undefined, ballsLeft: outcome.ballsLeft ?? undefined, text: outcome.text };
      if (!outcome.winnerTeamId) unset['result.winnerTeamId'] = 1;
    }
  } else if (['innings_break', 'completed'].includes(match.status)) {
    set.status = 'in_progress';
    unset.result = 1;
  }
  return { set, unset };
}

/** Write status changes and bump the version in one update. */
export async function commitMatchChange(match: any, inningsNo: number, state: InningsState, rules: RulesConfig) {
  const { set, unset } = await statusAfterChange(match, inningsNo, state, rules);
  const update: any = { $inc: { version: 1 } };
  if (Object.keys(set).length) update.$set = set;
  if (Object.keys(unset).length) update.$unset = unset;
  const fresh: any = await Match.findByIdAndUpdate(match._id, update, { new: true });
  return { match: fresh, statusChanged: !!set.status && set.status !== match.status };
}
