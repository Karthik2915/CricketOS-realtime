import { canViewTournament } from './access.js';
import { AuthUser, isOrganizer } from './auth.js';
import { HttpError } from './http.js';
import { nextSeasonName } from './seasonName.js';
import { BallEventModel, HistoricalPerformance, League, Match, Player, Team, Tournament, User } from './models.js';
import { AWARD_TITLES, AwardWinner, computeAwards, impactPoints, LedgerRow, PlayerSeason, reduceSeason } from './seasonStats.js';
import { tournamentStandings } from './standingsService.js';

const id = (v: unknown) => String(v);

/** Ledger rows of every non-voided delivery in one tournament. */
export async function tournamentLedger(tournamentId: unknown): Promise<LedgerRow[]> {
  const matchIds = await Match.find({ tournamentId, status: { $nin: ['cancelled'] } }).distinct('_id');
  const rows: any[] = await BallEventModel.find({ matchId: { $in: matchIds }, voided: false, entry: 'delivery' }).select('matchId inningsNo computed').lean();
  return rows.map((r) => ({ matchId: id(r.matchId), inningsNo: r.inningsNo, computed: r.computed }));
}

export async function seasonStats(tournamentId: unknown): Promise<Map<string, PlayerSeason>> {
  const t: any = await Tournament.findById(tournamentId).select('format').lean();
  return reduceSeason(await tournamentLedger(tournamentId), t?.format === 'the_hundred' ? 5 : 6);
}

/** How many times each player was named man of the match in this tournament. */
export async function motmCounts(tournamentId: unknown): Promise<Map<string, number>> {
  const ms: any[] = await Match.find({ tournamentId, 'motm.playerId': { $exists: true } }).select('motm').lean();
  const out = new Map<string, number>();
  for (const m of ms) out.set(id(m.motm.playerId), (out.get(id(m.motm.playerId)) ?? 0) + 1);
  return out;
}

/** Decide the champion from a completed final, or failing that from the points table. Returns null while still undecided. */
export async function suggestChampion(tournamentId: unknown): Promise<null | { teamId: string; runnerUpTeamId: string; decidedBy: 'final' | 'table' }> {
  const final: any = await Match.findOne({ tournamentId, stage: 'final', status: { $ne: 'cancelled' } }).sort({ scheduledAt: -1 }).lean();
  if (final) {
    // A scheduled or live final means the title is still being played for.
    if (final.status !== 'completed' || !final.result?.winnerTeamId) return null;
    const win = id(final.result.winnerTeamId);
    return { teamId: win, runnerUpTeamId: win === id(final.teamA) ? id(final.teamB) : id(final.teamA), decidedBy: 'final' };
  }
  const table = await tournamentStandings(tournamentId);
  if (table.length < 2 || !table[0].played) return null;
  return { teamId: table[0].teamId, runnerUpTeamId: table[1].teamId, decidedBy: 'table' };
}

export interface AwardsView {
  awards: (AwardWinner & { name: string; team: string | null })[];
  playerOfTournament: null | { playerId: string; name: string; team: string | null; chosen: boolean; motm: number; points: number };
  motmLeaders: { playerId: string; name: string; count: number }[];
}

async function namesAndTeams(tournamentId: unknown, ids: string[]) {
  const [players, teams]: any[] = await Promise.all([
    Player.find({ _id: { $in: ids } }).select('fullName').lean(),
    Team.find({ tournamentId, squad: { $in: ids } }).select('name squad').lean(),
  ]);
  const name = new Map<string, string>(players.map((p: any) => [id(p._id), p.fullName]));
  const team = (pid: string) => teams.find((t: any) => t.squad.some((s: unknown) => id(s) === pid))?.name ?? null;
  return { name: (pid: string) => name.get(pid) ?? 'Unknown', team };
}

/** Computed awards plus the organizer's Player of the Tournament (or a suggestion when none is chosen yet). */
export async function tournamentAwards(tournamentId: unknown): Promise<AwardsView> {
  const [stats, motm, t]: any[] = await Promise.all([seasonStats(tournamentId), motmCounts(tournamentId), Tournament.findById(tournamentId).select('playerOfTournamentId').lean()]);
  const list: PlayerSeason[] = [...(stats as Map<string, PlayerSeason>).values()];
  const computed = computeAwards(list);
  // Suggestion: most man-of-the-match awards, then overall impact.
  const ranked = [...list].map((s) => ({ s, k: ((motm as Map<string, number>).get(s.playerId) ?? 0) * 1000 + impactPoints(s) })).sort((a, b) => b.k - a.k);
  const chosenId: string | null = t?.playerOfTournamentId ? id(t.playerOfTournamentId) : null;
  const potId = chosenId ?? ranked[0]?.s.playerId ?? null;
  const ids = new Set<string>([...computed.map((a) => a.playerId), ...(motm as Map<string, number>).keys()]);
  if (potId) ids.add(potId);
  const lookup = await namesAndTeams(tournamentId, [...ids]);
  const potStats = potId ? (stats as Map<string, PlayerSeason>).get(potId) : undefined;
  return {
    awards: computed.map((a) => ({ ...a, name: lookup.name(a.playerId), team: lookup.team(a.playerId) })),
    playerOfTournament: potId ? { playerId: potId, name: lookup.name(potId), team: lookup.team(potId), chosen: !!chosenId, motm: (motm as Map<string, number>).get(potId) ?? 0, points: potStats ? impactPoints(potStats) : 0 } : null,
    motmLeaders: [...(motm as Map<string, number>).entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([pid, count]) => ({ playerId: pid, name: lookup.name(pid), count })),
  };
}

/**
 * Freeze a season's numbers into HistoricalPerformance so the next season's auction can show them.
 * Safe to run again (it overwrites ledger-sourced rows). Rows that were imported by hand are never touched.
 */
export async function snapshotSeason(tournamentId: string): Promise<{ players: number; champion: boolean }> {
  const t: any = await Tournament.findById(tournamentId);
  if (!t) throw new HttpError(404, 'NOT_FOUND', 'Tournament not found');
  const [stats, motm, teams, matches]: any[] = await Promise.all([
    seasonStats(tournamentId), motmCounts(tournamentId),
    Team.find({ tournamentId }).select('name squad').lean(),
    Match.find({ tournamentId, status: 'completed' }).select('teamA teamB').lean(),
  ]);
  if (!(stats as Map<string, PlayerSeason>).size) return { players: 0, champion: false }; // nothing was scored: keep any imported rows as they are
  const season = stats as Map<string, PlayerSeason>;

  const champion = t.champion?.teamId ? id(t.champion.teamId) : (await suggestChampion(tournamentId))?.teamId ?? null;
  const awards = await tournamentAwards(tournamentId);
  const earned = new Map<string, string[]>();
  for (const a of awards.awards) earned.set(a.playerId, [...(earned.get(a.playerId) ?? []), a.key]);
  if (awards.playerOfTournament?.chosen) earned.set(awards.playerOfTournament.playerId, [...(earned.get(awards.playerOfTournament.playerId) ?? []), 'player_of_tournament']);

  const played = new Map<string, number>();
  for (const m of matches as any[]) for (const tid of [id(m.teamA), id(m.teamB)]) played.set(tid, (played.get(tid) ?? 0) + 1);

  const ops: any[] = [];
  for (const team of teams as any[]) {
    for (const raw of team.squad) {
      const pid = id(raw);
      const s = season.get(pid);
      ops.push({
        updateOne: {
          // Never overwrite a row the organizer imported by hand.
          filter: { tournamentId: t._id, playerId: raw, source: { $ne: 'import' } },
          update: {
            $set: {
              teamId: team._id, source: 'ledger',
              matches: played.get(id(team._id)) ?? 0,
              battingInnings: s?.battingInnings ?? 0, runs: s?.runs ?? 0, battingAverage: s?.battingAverage ?? 0, strikeRate: s?.strikeRate ?? 0,
              highScore: s?.highScore ?? 0, notOuts: s?.notOuts ?? 0, fours: s?.fours ?? 0, sixes: s?.sixes ?? 0, ballsFaced: s?.ballsFaced ?? 0,
              bowlingInnings: s?.bowlingInnings ?? 0, wickets: s?.wickets ?? 0, economy: s?.economy ?? 0, bowlingAverage: s?.bowlingAverage ?? 0,
              legalBalls: s?.legalBalls ?? 0, runsConceded: s?.runsConceded ?? 0, bestBowling: s?.bestBowling ?? { wickets: 0, runs: 0 },
              dismissals: s?.dismissals ?? 0, catches: s?.catches ?? 0,
              motm: (motm as Map<string, number>).get(pid) ?? 0, awards: earned.get(pid) ?? [], champion: champion === id(team._id),
            },
          },
          upsert: true,
        },
      });
    }
  }
  if (ops.length) {
    try { await HistoricalPerformance.bulkWrite(ops, { ordered: false }); } catch (e: any) {
      // An imported row blocks the upsert with a duplicate-key error: that is the "never overwrite" rule working.
      const errs: any[] = e?.writeErrors ?? [];
      const onlyDuplicates = errs.length ? errs.every((w) => (w.code ?? w.err?.code) === 11000) : e?.code === 11000;
      if (!onlyDuplicates) throw e;
    }
  }
  await Tournament.updateOne({ _id: t._id }, { $set: { statsSnapshotAt: new Date() } });
  return { players: ops.length, champion: !!champion };
}

/** Called when a season is marked completed: settle the champion (when it can be) and freeze the stats. */
export async function closeSeason(tournamentId: string) {
  const t: any = await Tournament.findById(tournamentId).select('champion');
  if (!t?.champion?.teamId) {
    const s = await suggestChampion(tournamentId);
    if (s) await Tournament.updateOne({ _id: tournamentId }, { $set: { champion: { teamId: s.teamId, runnerUpTeamId: s.runnerUpTeamId, decidedBy: s.decidedBy } } });
  }
  return snapshotSeason(tournamentId);
}

// ---------------------------------------------------------------- history views
export interface SeasonSummary {
  tournamentId: string; seasonNo: number | null; name: string; startDate?: Date; status: string;
  champion: null | { teamId: string; team: string; captain: string | null; decidedBy?: string };
  runnerUp: null | { teamId: string; team: string; captain: string | null };
  teams: number; matches: number;
  topRuns: null | { playerId: string; name: string; value: number };
  topWickets: null | { playerId: string; name: string; value: number };
  playerOfTournament: null | { playerId: string; name: string };
}

async function captainLabel(team: any): Promise<string | null> {
  if (team?.captainName) return team.captainName;
  if (!team?.captainUserId) return null;
  const u: any = await User.findById(team.captainUserId).select('name').lean();
  return u?.name ?? null;
}

export async function summarizeSeason(t: any): Promise<SeasonSummary> {
  const [teams, matches]: any[] = await Promise.all([Team.find({ tournamentId: t._id }).select('name captainName captainUserId').lean(), Match.countDocuments({ tournamentId: t._id, status: 'completed' })]);
  const byId = new Map<string, any>((teams as any[]).map((x) => [id(x._id), x]));
  const row = async (tid?: unknown) => { const tm = tid ? byId.get(id(tid)) : null; return tm ? { teamId: id(tm._id), team: tm.name as string, captain: await captainLabel(tm) } : null; };
  const champ = await row(t.champion?.teamId);
  // Top performers come from the frozen snapshot when there is one (works for imported seasons too).
  const rows: any[] = await HistoricalPerformance.find({ tournamentId: t._id }).select('playerId runs wickets economy').lean();
  const pick = (key: 'runs' | 'wickets') => [...rows].sort((a, b) => b[key] - a[key])[0];
  const topRuns = pick('runs'), topWk = pick('wickets');
  const ids = [topRuns?.runs ? id(topRuns.playerId) : null, topWk?.wickets ? id(topWk.playerId) : null, t.playerOfTournamentId ? id(t.playerOfTournamentId) : null].filter(Boolean) as string[];
  const names = new Map<string, string>(((await Player.find({ _id: { $in: ids } }).select('fullName').lean()) as any[]).map((p) => [id(p._id), p.fullName]));
  return {
    tournamentId: id(t._id), seasonNo: t.seasonNo ?? null, name: t.name, startDate: t.startDate, status: t.status,
    champion: champ && { ...champ, decidedBy: t.champion?.decidedBy },
    runnerUp: await row(t.champion?.runnerUpTeamId),
    teams: teams.length, matches,
    topRuns: topRuns?.runs ? { playerId: id(topRuns.playerId), name: names.get(id(topRuns.playerId)) ?? 'Unknown', value: topRuns.runs } : null,
    topWickets: topWk?.wickets ? { playerId: id(topWk.playerId), name: names.get(id(topWk.playerId)) ?? 'Unknown', value: topWk.wickets } : null,
    playerOfTournament: t.playerOfTournamentId ? { playerId: id(t.playerOfTournamentId), name: names.get(id(t.playerOfTournamentId)) ?? 'Unknown' } : null,
  };
}

/** Every season of the league this tournament belongs to, oldest first. A tournament with no league is its own single season. */
export async function leagueSeasons(t: any): Promise<any[]> {
  if (!t.leagueId) return [t];
  return Tournament.find({ leagueId: t.leagueId, status: { $ne: 'draft' }, visibility: { $ne: 'private' } }).sort({ seasonNo: 1, startDate: 1, createdAt: 1 }).lean();
}

export interface CareerSummary {
  seasons: number; matches: number; titles: number; motm: number; awards: string[];
  battingInnings: number; bowlingInnings: number; fours: number;
  runs: number; wickets: number; catches: number; highScore: number; sixes: number;
  battingAverage: number | null; strikeRate: number | null; economy: number | null;
  bestBowling: { wickets: number; runs: number } | null;
  /** True when some seasons were typed in by hand, so rate stats only cover the ledger-scored seasons. */
  partial: boolean;
}

/** Roll up a player's frozen seasons. Rates use only seasons that stored balls faced / balls bowled, so imports never distort them. */
export function summarizeCareer(rows: any[]): CareerSummary {
  const ledger = rows.filter((r) => (r.ballsFaced ?? 0) > 0 || (r.legalBalls ?? 0) > 0);
  const sum = (list: any[], k: string) => list.reduce((n, r) => n + (r[k] ?? 0), 0);
  const outs = ledger.reduce((n, r) => n + Math.max(0, (r.battingInnings ?? 0) - (r.notOuts ?? 0)), 0);
  const runsL = sum(ledger, 'runs'), balls = sum(ledger, 'ballsFaced'), legal = sum(ledger, 'legalBalls'), conceded = sum(ledger, 'runsConceded');
  let best: CareerSummary['bestBowling'] = null;
  for (const r of rows) {
    const b = r.bestBowling;
    if (b && b.wickets > 0 && (!best || b.wickets > best.wickets || (b.wickets === best.wickets && b.runs < best.runs))) best = { wickets: b.wickets, runs: b.runs };
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    seasons: rows.length, matches: sum(rows, 'matches'), titles: rows.filter((r) => r.champion).length, motm: sum(rows, 'motm'),
    awards: rows.flatMap((r) => r.awards ?? []),
    battingInnings: sum(rows, 'battingInnings'), bowlingInnings: sum(rows, 'bowlingInnings'), fours: sum(rows, 'fours'),
    runs: sum(rows, 'runs'), wickets: sum(rows, 'wickets'), catches: sum(rows, 'catches'), highScore: Math.max(0, ...rows.map((r) => r.highScore ?? 0)), sixes: sum(rows, 'sixes'),
    battingAverage: outs ? r2(runsL / outs) : null, strikeRate: balls ? r2((runsL / balls) * 100) : null, economy: legal ? r2(conceded / (legal / 6)) : null,
    bestBowling: best, partial: ledger.length !== rows.length,
  };
}

/** Per-season rows for a set of players, newest season first, with tournament and team names attached. */
export async function playerHistory(playerIds: unknown[]) {
  const rows: any[] = await HistoricalPerformance.find({ playerId: { $in: playerIds } })
    .populate({ path: 'tournamentId', select: 'name startDate seasonNo leagueId visibility status' })
    .populate({ path: 'teamId', select: 'name captainName captainUserId' }).lean();
  rows.sort((a, b) => +new Date(b.tournamentId?.startDate ?? 0) - +new Date(a.tournamentId?.startDate ?? 0));
  const byPlayer = new Map<string, any[]>();
  for (const r of rows) byPlayer.set(id(r.playerId), [...(byPlayer.get(id(r.playerId)) ?? []), r]);
  return byPlayer;
}

/**
 * Same as playerHistory, but a person's records are joined across duplicate Player documents. A full name (two or more
 * words) is one person everywhere, so records that were imported under a second Player document of the same name still
 * count; a single first name ("Nikhil") is never joined, because two teams' "Nikhil" are not necessarily one person.
 * The result is keyed by the ids that were asked for.
 */
export async function playerHistoryByName(playerIds: unknown[]): Promise<Map<string, any[]>> {
  const ids = playerIds.map(id);
  const players: any[] = await Player.find({ _id: { $in: ids } }).select('normalizedName').lean();
  const full = new Map<string, string>(players.filter((p) => /\s/.test(p.normalizedName)).map((p) => [id(p._id), p.normalizedName as string]));
  const twins: any[] = full.size ? await Player.find({ normalizedName: { $in: [...new Set(full.values())] }, mergedInto: { $exists: false } }).select('normalizedName').lean() : [];
  const group = (pid: string) => [pid, ...twins.filter((t) => full.get(pid) === t.normalizedName && id(t._id) !== pid).map((t) => id(t._id))];
  const hist = await playerHistory([...new Set(ids.flatMap(group))]);
  const out = new Map<string, any[]>();
  for (const pid of ids) {
    const seen = new Set<string>();
    const rows = group(pid).flatMap((g) => hist.get(g) ?? []).filter((r) => { const k = id(r._id); if (seen.has(k)) return false; seen.add(k); return true; });
    rows.sort((a, b) => +new Date(b.tournamentId?.startDate ?? 0) - +new Date(a.tournamentId?.startDate ?? 0));
    out.set(pid, rows);
  }
  return out;
}

/** History rows the viewer may see: public tournaments, plus private seasons of the league being asked about. */
export function visibleRows(rows: any[], leagueId?: unknown, exceptTournamentId?: unknown) {
  return rows.filter((r) => {
    const t = r.tournamentId;
    if (!t || (exceptTournamentId && id(t._id) === id(exceptTournamentId))) return false;
    if (t.visibility !== 'private' && t.status !== 'draft') return true;
    return !!leagueId && !!t.leagueId && id(t.leagueId) === id(leagueId);
  });
}

export async function captainNames(rows: any[]) {
  const uids = rows.map((r) => r.teamId?.captainUserId).filter(Boolean);
  const users: any[] = uids.length ? await User.find({ _id: { $in: uids } }).select('name').lean() : [];
  const byId = new Map<string, string>(users.map((u) => [id(u._id), u.name]));
  return (team: any) => team?.captainName || (team?.captainUserId ? byId.get(id(team.captainUserId)) : null) || null;
}

export const seasonRow = (r: any, captain: (t: any) => string | null) => ({
  tournamentId: id(r.tournamentId?._id), tournamentName: r.tournamentId?.name, season: r.tournamentId?.seasonNo ?? null, date: r.tournamentId?.startDate,
  previousTeam: r.teamId?.name ?? null, previousCaptain: captain(r.teamId),
  matches: r.matches ?? 0, battingInnings: r.battingInnings, runs: r.runs, battingAverage: r.battingAverage, strikeRate: r.strikeRate, highScore: r.highScore ?? 0, fours: r.fours ?? 0, sixes: r.sixes ?? 0,
  bowlingInnings: r.bowlingInnings, wickets: r.wickets, economy: r.economy, bowlingAverage: r.bowlingAverage, bestBowling: r.bestBowling?.wickets ? r.bestBowling : null,
  dismissals: r.dismissals, catches: r.catches, motm: r.motm ?? 0, awards: r.awards ?? [], champion: !!r.champion,
});


// ---------------------------------------------------------------- next season
export interface NextSeasonOptions { startDate?: Date; endDate?: Date; copyTeamNames?: boolean; name?: string; auctionEnabled?: boolean; captainCount?: number }

/** The season before and after this one, found through the chain links, or through league + season number when the links are missing. */
export async function findNeighbours(t: any): Promise<{ prev: any | null; next: any | null }> {
  const byNo = (n: number) => (t.leagueId && t.seasonNo ? Tournament.findOne({ leagueId: t.leagueId, seasonNo: n }).lean() : Promise.resolve(null));
  const [prevLinked, nextLinked]: any[] = await Promise.all([
    t.previousSeasonId ? Tournament.findById(t.previousSeasonId).lean() : null,
    Tournament.findOne({ previousSeasonId: t._id }).lean(),
  ]);
  return {
    prev: prevLinked ?? (t.seasonNo > 1 ? await byNo(t.seasonNo - 1) : null),
    next: nextLinked ?? (t.seasonNo ? await byNo(t.seasonNo + 1) : null),
  };
}

export interface SeasonNav {
  league: { id: string; name: string } | null; seasonNo: number | null; status: string;
  prev: null | { id: string; name: string; seasonNo: number | null };
  next: null | { id: string; name: string; seasonNo: number | null; status: string };
  /** Organizer only: this is the newest season, so a new one can be created from it. */
  canCreateNext: boolean; suggestedName: string; suggestedNo: number;
  /** Teams in this season, to pre-fill the next one. */
  teams: number;
}

/** What the "previous / next season" buttons need. Neighbours the viewer is not allowed to see are left out. */
export async function seasonNav(t: any, user: AuthUser | undefined | null): Promise<SeasonNav> {
  const [{ prev, next }, league, teams, organizer]: any[] = await Promise.all([
    findNeighbours(t), t.leagueId ? League.findById(t.leagueId).select('name').lean() : null,
    Team.countDocuments({ tournamentId: t._id }), user ? isOrganizer(user, id(t._id)) : false,
  ]);
  const show = async (x: any) => (x && (await canViewTournament(user, x)) ? x : null);
  const [p, n] = [await show(prev), await show(next)];
  const no = (t.seasonNo ?? 1) + 1;
  const lite = (x: any) => ({ id: id(x._id), name: x.name as string, seasonNo: (x.seasonNo ?? null) as number | null });
  return {
    league: league ? { id: id(league._id), name: league.name } : null, seasonNo: t.seasonNo ?? null, status: t.status,
    prev: p && lite(p), next: n && { ...lite(n), status: n.status },
    canCreateNext: !!organizer && !next, suggestedNo: no, suggestedName: nextSeasonName(t.name, t.seasonNo, no), teams,
  };
}

/** Create the next season of a completed tournament: same league, same settings, a clean slate of captains and squads. */
export async function createNextSeason(prevId: string, o: NextSeasonOptions = {}) {
  const prev: any = await Tournament.findById(prevId).select('+organizerContact');
  if (!prev) throw new HttpError(404, 'NOT_FOUND', 'Tournament not found');
  if (prev.status !== 'completed') throw new HttpError(409, 'NOT_COMPLETED', 'Mark this season completed first, so its results can be carried over');
  const existing: any = (await findNeighbours(prev)).next;
  if (existing) throw new HttpError(409, 'NEXT_SEASON_EXISTS', 'The next season has already been created', { tournamentId: id(existing._id) });

  let leagueId = prev.leagueId;
  if (!leagueId) {
    const league = await League.create({ name: prev.name, organizerUserId: prev.organizerUserId });
    leagueId = league._id;
    await Tournament.updateOne({ _id: prev._id }, { $set: { leagueId, seasonNo: 1 } });
  }
  const seasonNo = (prev.seasonNo ?? 1) + 1;
  // Make sure last season's numbers are frozen before anyone bids on them.
  if (!prev.statsSnapshotAt) await closeSeason(prevId);

  const oldTeams: any[] = await Team.find({ tournamentId: prev._id }).select('name shortName').lean();
  const captainCount = o.captainCount ?? prev.captainCount ?? (oldTeams.length >= 2 ? oldTeams.length : undefined);
  const next = await Tournament.create({
    name: o.name ?? nextSeasonName(prev.name, prev.seasonNo, seasonNo), description: prev.description, city: prev.city, ground: prev.ground,
    organizerUserId: prev.organizerUserId, organizerName: prev.organizerName, organizerContact: prev.organizerContact,
    category: prev.category, ballType: prev.ballType, pitchType: prev.pitchType, oversPerInnings: prev.oversPerInnings, format: prev.format,
    timezone: prev.timezone, visibility: prev.visibility, auctionEnabled: o.auctionEnabled ?? prev.auctionEnabled, freeHitOnNoBall: prev.freeHitOnNoBall, captainCount,
    startDate: o.startDate, endDate: o.endDate, status: 'draft', leagueId, seasonNo, previousSeasonId: prev._id,
  });
  if (o.copyTeamNames) {
    // Captains change every season, so teams start empty and unclaimed.
    await Team.insertMany(oldTeams.map((t) => ({ tournamentId: next._id, name: t.name, shortName: t.shortName })));
  }
  return next;
}

/** Players from earlier seasons of this league, with their last-season numbers, to help the organizer build the auction sheet. */
export async function returningPlayers(t: any) {
  if (!t.leagueId) return [];
  const earlier: any[] = await Tournament.find({ leagueId: t.leagueId, _id: { $ne: t._id }, status: 'completed' }).select('_id seasonNo').lean();
  if (!earlier.length) return [];
  const rows: any[] = await HistoricalPerformance.find({ tournamentId: { $in: earlier.map((e) => e._id) } }).lean();
  const byPlayer = new Map<string, any[]>();
  for (const r of rows) byPlayer.set(id(r.playerId), [...(byPlayer.get(id(r.playerId)) ?? []), r]);
  const players: any[] = await Player.find({ _id: { $in: [...byPlayer.keys()] }, mergedInto: { $exists: false } }).select('fullName role').lean();
  const list = players.map((p) => {
    const mine = byPlayer.get(id(p._id))!;
    return { playerId: id(p._id), name: p.fullName as string, role: p.role as string | undefined, career: summarizeCareer(mine), points: mine.reduce((n, r) => n + impactPoints({ runs: r.runs ?? 0, wickets: r.wickets ?? 0, dismissals: r.dismissals ?? 0, sixes: r.sixes ?? 0, fours: r.fours ?? 0 }), 0) };
  }).sort((a, b) => b.points - a.points);
  // Suggested auction category by rank: the top fifth is marquee, the next three-tenths set 1, the rest set 2.
  return list.map((p, i) => ({ ...p, suggestedCategory: i < Math.ceil(list.length * 0.2) ? 'marquee' : i < Math.ceil(list.length * 0.5) ? 'set1' : 'set2' }));
}

export { AWARD_TITLES };
