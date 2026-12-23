import { Router } from 'express';
import { z } from 'zod';
import { assertOrganizer, assertScorer, optionalAuth, requireAuth, sha } from './auth.js';
import { loadViewableAuction, loadViewableTournament } from './access.js';
import { HttpError, objectIdParam, validate, wrap } from './http.js';
import { semiFinals, roundRobin, schedule } from './fixtures.js';
import { Auction, AuditLog, Innings, Match, Player, Team, Tournament, User } from './models.js';
import { emitHome, emitMatch } from './realtime.js';
import { cached } from './stats.js';
import { suggestMotm } from './seasonStats.js';
import { tournamentStandings } from './standingsService.js';
import {
  captainNames, closeSeason, createNextSeason, findNeighbours, leagueSeasons, playerHistoryByName, returningPlayers, seasonNav, seasonRow, snapshotSeason, suggestChampion,
  summarizeCareer, summarizeSeason, tournamentAwards, tournamentLedger, visibleRows,
} from './seasonService.js';

export const seasons = Router();
seasons.param('id', objectIdParam);
seasons.param('playerId', objectIdParam);
const oid = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const id = (v: unknown) => String(v);

const NOT_STARTED = ['draft', 'scheduled', 'ready', 'postponed'];
const MAX_FIXTURES = 500;

async function assertEditable(tournamentId: string) {
  const t: any = await Tournament.findById(tournamentId).select('status oversPerInnings ground timezone');
  if (!t) throw new HttpError(404, 'NOT_FOUND', 'Tournament not found');
  if (t.status === 'completed') throw new HttpError(409, 'TOURNAMENT_COMPLETED', 'This tournament is completed');
  return t;
}

/** A completed season's numbers are frozen; when something that feeds them changes afterwards, refreeze quietly. */
async function refreezeIfClosed(tournamentId: string) {
  const t: any = await Tournament.findById(tournamentId).select('status statsSnapshotAt');
  if (t?.status === 'completed' && t.statsSnapshotAt) await snapshotSeason(tournamentId).catch(() => undefined);
}

// ---------------------------------------------------------------- auto fixtures
const generateBody = z.object({
  legs: z.union([z.literal(1), z.literal(2)]).default(1),
  startAt: z.coerce.date(),
  matchesPerDay: z.number().int().min(1).max(12).default(2),
  slotMinutes: z.number().int().min(15).max(600).default(90),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  ground: z.string().trim().max(120).optional(),
  overs: z.number().int().min(1).max(100).optional(),
  /** Preview only: nothing is saved. */
  dryRun: z.boolean().default(false),
  /** Replace fixtures that have not started yet. */
  replace: z.boolean().default(false),
});

seasons.post('/tournaments/:id/fixtures/generate', requireAuth, wrap(async (req, res) => {
  const tid = String(req.params.id);
  await assertOrganizer(req.user!, tid);
  const b = validate(generateBody, req.body);
  const tour = await assertEditable(tid);
  if (!b.dryRun && b.startAt.getTime() < Date.now() - 5 * 60_000) throw new HttpError(422, 'IN_THE_PAST', 'The first match cannot be in the past');
  const teams: any[] = await Team.find({ tournamentId: tid }).select('name shortName captainUserId').sort({ createdAt: 1 }).lean();
  if (teams.length < 2) throw new HttpError(409, 'NOT_ENOUGH_TEAMS', 'Add at least two teams first');

  const existing: any[] = await Match.find({ tournamentId: tid, stage: { $in: ['league', null] }, status: { $ne: 'cancelled' } }).select('status').lean();
  const started = existing.filter((m) => !NOT_STARTED.includes(m.status));
  if (started.length) throw new HttpError(409, 'MATCHES_PLAYED', 'Some league matches have already started, so the schedule cannot be regenerated');
  if (existing.length && !b.replace && !b.dryRun) throw new HttpError(409, 'FIXTURES_EXIST', `${existing.length} league fixture(s) already exist. Choose “replace” to regenerate them.`, { count: existing.length });

  const pairings = roundRobin(teams.map((t) => id(t._id)), b.legs);
  if (pairings.length > MAX_FIXTURES) throw new HttpError(422, 'TOO_MANY', `That would create ${pairings.length} matches. The limit is ${MAX_FIXTURES}.`);
  const { fixtures, warnings } = schedule(pairings, { startAt: b.startAt, matchesPerDay: b.matchesPerDay, slotMinutes: b.slotMinutes, daysOfWeek: b.daysOfWeek, timezone: tour.timezone });
  const name = new Map<string, string>(teams.map((t) => [id(t._id), t.name]));
  const preview = fixtures.map((f) => ({ round: f.round, day: f.day, scheduledAt: f.scheduledAt, teamA: { id: f.a, name: name.get(f.a) }, teamB: { id: f.b, name: name.get(f.b) } }));
  if (teams.some((t) => !t.captainUserId)) warnings.push('Some teams do not have a captain yet. You can still schedule the matches.');
  if (b.dryRun) return res.json({ data: { matches: preview.length, preview, warnings } });

  if (existing.length) await Match.updateMany({ tournamentId: tid, stage: { $in: ['league', null] }, status: { $in: NOT_STARTED } }, { $set: { status: 'cancelled' }, $unset: { fixtureKey: 1 }, $inc: { version: 1 } });
  const docs = fixtures.map((f) => ({
    tournamentId: tid, teamA: f.a, teamB: f.b, scheduledAt: f.scheduledAt, ground: b.ground || tour.ground, overs: b.overs ?? tour.oversPerInnings ?? 20,
    stage: 'league', label: `Match ${fixtures.indexOf(f) + 1}`, fixtureKey: sha(`${tid}|${[f.a, f.b].sort().join('|')}|${f.scheduledAt.toISOString()}`),
  }));
  await Match.insertMany(docs);
  await AuditLog.create({ actorId: req.user!.id, action: 'fixtures.generate', entity: 'Tournament', entityId: tid, after: { matches: docs.length, legs: b.legs, replaced: existing.length } });
  emitHome('home:refresh');
  res.status(201).json({ data: { matches: docs.length, replaced: existing.length, warnings } });
}));

const playoffBody = z.object({
  stage: z.enum(['semis', 'final']),
  scheduledAt: z.coerce.date(),
  slotMinutes: z.number().int().min(15).max(600).default(120),
  ground: z.string().trim().max(120).optional(),
  overs: z.number().int().min(1).max(100).optional(),
});

seasons.post('/tournaments/:id/fixtures/playoffs', requireAuth, wrap(async (req, res) => {
  const tid = String(req.params.id);
  await assertOrganizer(req.user!, tid);
  const b = validate(playoffBody, req.body);
  const tour = await assertEditable(tid);
  const league: any[] = await Match.find({ tournamentId: tid, stage: { $in: ['league', null] }, status: { $ne: 'cancelled' } }).select('status').lean();
  if (!league.length) throw new HttpError(409, 'NO_LEAGUE', 'Schedule the league matches first');
  if (league.some((m) => !['completed', 'abandoned'].includes(m.status))) throw new HttpError(409, 'LEAGUE_NOT_DONE', 'Finish every league match before creating the playoffs');
  const table = await tournamentStandings(tid);
  const ranked = table.map((r) => r.teamId);
  const live: any[] = await Match.find({ tournamentId: tid, stage: { $in: ['semi', 'final'] }, status: { $ne: 'cancelled' } }).lean();
  const common = { tournamentId: tid, ground: b.ground || tour.ground, overs: b.overs ?? tour.oversPerInnings ?? 20 };
  const make = (a: string, c: string, at: Date, stage: 'semi' | 'final', label: string) => ({
    ...common, teamA: a, teamB: c, scheduledAt: at, stage, label, fixtureKey: sha(`${tid}|${stage}|${[a, c].sort().join('|')}|${at.toISOString()}`),
  });

  let docs: any[];
  if (b.stage === 'semis') {
    if (live.some((m) => m.stage === 'semi')) throw new HttpError(409, 'SEMIS_EXIST', 'Semi-finals are already scheduled');
    if (ranked.length < 4) throw new HttpError(409, 'NOT_ENOUGH_TEAMS', 'Semi-finals need at least 4 teams');
    docs = semiFinals(ranked).map((s, i) => make(s.a, s.b, new Date(b.scheduledAt.getTime() + i * b.slotMinutes * 60_000), 'semi', s.label));
  } else {
    if (live.some((m) => m.stage === 'final')) throw new HttpError(409, 'FINAL_EXISTS', 'The final is already scheduled');
    const semis = live.filter((m) => m.stage === 'semi');
    if (semis.length) {
      if (semis.some((m) => m.status !== 'completed' || !m.result?.winnerTeamId)) throw new HttpError(409, 'SEMIS_NOT_DONE', 'Both semi-finals need a result first');
      docs = [make(id(semis[0].result.winnerTeamId), id(semis[1].result.winnerTeamId), b.scheduledAt, 'final', 'Final')];
    } else {
      if (ranked.length < 2) throw new HttpError(409, 'NOT_ENOUGH_TEAMS', 'A final needs two teams');
      docs = [make(ranked[0], ranked[1], b.scheduledAt, 'final', 'Final')];
    }
  }
  await Match.insertMany(docs);
  await AuditLog.create({ actorId: req.user!.id, action: `fixtures.${b.stage}`, entity: 'Tournament', entityId: tid, after: { matches: docs.length } });
  emitHome('home:refresh');
  res.status(201).json({ data: { matches: docs.length } });
}));

// ---------------------------------------------------------------- man of the match
async function matchParticipants(m: any) {
  const teams: any[] = await Team.find({ _id: { $in: [m.teamA, m.teamB] } }).select('name squad').lean();
  return teams;
}

seasons.get('/matches/:id/motm-suggestions', requireAuth, wrap(async (req, res) => {
  const m = await assertScorer(req.user!, String(req.params.id));
  const [teams, inns, rows, tour]: any[] = await Promise.all([
    matchParticipants(m), Innings.find({ matchId: m._id }).select('rules').lean(),
    (async () => (await tournamentLedger(m.tournamentId)).filter((r) => r.matchId === id(m._id)))(),
    Tournament.findById(m.tournamentId).select('format').lean(),
  ]);
  const winnerSquad = new Set<string>(m.result?.winnerTeamId ? ((teams as any[]).find((t) => id(t._id) === id(m.result.winnerTeamId))?.squad ?? []).map(id) : []);
  const bpo = (inns as any[])[0]?.rules?.ballsPerOver ?? ((tour as any)?.format === 'the_hundred' ? 5 : 6);
  const cands = suggestMotm(rows, winnerSquad, bpo, 5);
  const names = new Map<string, string>(((await Player.find({ _id: { $in: cands.map((c) => c.playerId) } }).select('fullName').lean()) as any[]).map((p) => [id(p._id), p.fullName]));
  const teamOf = (pid: string) => (teams as any[]).find((t) => t.squad.some((s: unknown) => id(s) === pid))?.name ?? null;
  res.json({ data: { current: m.motm?.playerId ? id(m.motm.playerId) : null, candidates: cands.map((c) => ({ ...c, name: names.get(c.playerId) ?? 'Unknown', team: teamOf(c.playerId) })) } });
}));

seasons.put('/matches/:id/motm', requireAuth, wrap(async (req, res) => {
  const m = await assertScorer(req.user!, String(req.params.id));
  const { playerId } = validate(z.object({ playerId: oid.nullable() }), req.body);
  if (m.status !== 'completed') throw new HttpError(409, 'NOT_COMPLETED', 'Man of the match can be chosen once the match is completed');
  if (playerId === null) {
    await Match.updateOne({ _id: m._id }, { $unset: { motm: 1 }, $inc: { version: 1 } });
  } else {
    const teams = await matchParticipants(m);
    if (!teams.some((t) => t.squad.some((s: unknown) => id(s) === playerId))) throw new HttpError(400, 'NOT_IN_MATCH', 'That player is not in either team');
    await Match.updateOne({ _id: m._id }, { $set: { motm: { playerId, by: req.user!.id, at: new Date() } }, $inc: { version: 1 } });
  }
  await AuditLog.create({ actorId: req.user!.id, action: 'match.motm', entity: 'Match', entityId: id(m._id), after: { playerId } });
  const fresh: any = await Match.findById(m._id).select('version');
  emitMatch(id(m._id), { type: 'motm.set', version: fresh.version });
  await refreezeIfClosed(id(m.tournamentId));
  res.json({ data: { playerId } });
}));

// ---------------------------------------------------------------- champion, awards, season
seasons.put('/tournaments/:id/champion', requireAuth, wrap(async (req, res) => {
  const tid = String(req.params.id);
  await assertOrganizer(req.user!, tid);
  const b = validate(z.object({ teamId: oid, runnerUpTeamId: oid.optional() }), req.body);
  if (b.runnerUpTeamId === b.teamId) throw new HttpError(400, 'SAME_TEAM', 'The champion and runner-up must be different teams');
  const ids = [b.teamId, ...(b.runnerUpTeamId ? [b.runnerUpTeamId] : [])];
  if ((await Team.countDocuments({ _id: { $in: ids }, tournamentId: tid })) !== ids.length) throw new HttpError(400, 'BAD_TEAM', 'Both teams must belong to this tournament');
  await Tournament.updateOne({ _id: tid }, { $set: { champion: { teamId: b.teamId, ...(b.runnerUpTeamId ? { runnerUpTeamId: b.runnerUpTeamId } : {}), decidedBy: 'organizer' } } });
  await refreezeIfClosed(tid);
  res.json({ data: { teamId: b.teamId, runnerUpTeamId: b.runnerUpTeamId ?? null } });
}));

seasons.get('/tournaments/:id/awards', optionalAuth, wrap(async (req, res) => {
  const t = await loadViewableTournament(req, String(req.params.id));
  res.json({ data: await cached(`awards:${id(t._id)}`, 15_000, () => tournamentAwards(t._id)) });
}));

seasons.put('/tournaments/:id/awards/player-of-tournament', requireAuth, wrap(async (req, res) => {
  const tid = String(req.params.id);
  await assertOrganizer(req.user!, tid);
  const { playerId } = validate(z.object({ playerId: oid.nullable() }), req.body);
  if (playerId === null) await Tournament.updateOne({ _id: tid }, { $unset: { playerOfTournamentId: 1 } });
  else {
    if (!(await Team.exists({ tournamentId: tid, squad: playerId }))) throw new HttpError(400, 'NOT_IN_TOURNAMENT', 'That player is not in any squad of this tournament');
    await Tournament.updateOne({ _id: tid }, { $set: { playerOfTournamentId: playerId } });
  }
  await refreezeIfClosed(tid);
  res.json({ data: { playerId } });
}));

/** Everything the organizer needs on the season screen, in one read. */
seasons.get('/tournaments/:id/season', requireAuth, wrap(async (req, res) => {
  const tid = String(req.params.id);
  await assertOrganizer(req.user!, tid);
  const t: any = await Tournament.findById(tid).lean();
  const [{ next }, suggestion, teams, finalMatch] = await Promise.all([
    findNeighbours(t),
    suggestChampion(tid), Team.find({ tournamentId: tid }).select('name').lean(),
    Match.findOne({ tournamentId: tid, stage: 'final', status: { $ne: 'cancelled' } }).select('status').lean(),
  ]);
  const nm = new Map<string, string>((teams as any[]).map((x) => [id(x._id), x.name]));
  const view = (cid?: unknown) => (cid ? { teamId: id(cid), name: nm.get(id(cid)) ?? 'Unknown' } : null);
  res.json({ data: {
    seasonNo: t.seasonNo ?? null, leagueId: t.leagueId ? id(t.leagueId) : null, status: t.status, statsSnapshotAt: t.statsSnapshotAt ?? null,
    previousSeasonId: t.previousSeasonId ? id(t.previousSeasonId) : null, nextSeasonId: next ? id((next as any)._id) : null,
    champion: view(t.champion?.teamId) && { ...view(t.champion.teamId), runnerUp: view(t.champion.runnerUpTeamId), decidedBy: t.champion.decidedBy },
    suggestedChampion: suggestion && { ...view(suggestion.teamId), runnerUp: view(suggestion.runnerUpTeamId), decidedBy: suggestion.decidedBy },
    finalPending: !!finalMatch && (finalMatch as any).status !== 'completed',
  } });
}));

seasons.post('/tournaments/:id/season/snapshot', requireAuth, wrap(async (req, res) => {
  const tid = String(req.params.id);
  await assertOrganizer(req.user!, tid);
  const t: any = await Tournament.findById(tid).select('status');
  if (t.status !== 'completed') throw new HttpError(409, 'NOT_COMPLETED', 'Mark the season completed first');
  res.json({ data: await closeSeason(tid) });
}));

seasons.post('/tournaments/:id/next-season', requireAuth, wrap(async (req, res) => {
  const tid = String(req.params.id);
  await assertOrganizer(req.user!, tid);
  const b = validate(z.object({
    startDate: z.coerce.date().optional(), endDate: z.coerce.date().optional(), copyTeamNames: z.boolean().default(false), name: z.string().trim().min(1).max(120).optional(),
    auctionEnabled: z.boolean().optional(), captainCount: z.number().int().min(2).max(32).optional(),
  }).refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, { message: 'End date precedes start date', path: ['endDate'] }), req.body ?? {});
  const next = await createNextSeason(tid, b);
  await AuditLog.create({ actorId: req.user!.id, action: 'season.create_next', entity: 'Tournament', entityId: tid, after: { next: id(next._id), seasonNo: next.seasonNo } });
  res.status(201).json({ data: { tournamentId: id(next._id), seasonNo: next.seasonNo } });
}));

seasons.get('/tournaments/:id/returning-players', requireAuth, wrap(async (req, res) => {
  const tid = String(req.params.id);
  await assertOrganizer(req.user!, tid);
  const t: any = await Tournament.findById(tid).lean();
  res.json({ data: await returningPlayers(t) });
}));

/** The "previous season" / "next season" buttons on a tournament page. Public; only the organizer is told whether a new season can be created. */
seasons.get('/tournaments/:id/season-nav', optionalAuth, wrap(async (req, res) => {
  const t = await loadViewableTournament(req, String(req.params.id));
  res.json({ data: await seasonNav(t, req.user) });
}));

// ---------------------------------------------------------------- history views
seasons.get('/tournaments/:id/history', optionalAuth, wrap(async (req, res) => {
  const t = await loadViewableTournament(req, String(req.params.id));
  const list = await leagueSeasons(t);
  const data = await Promise.all(list.map((s: any) => summarizeSeason(s)));
  res.json({ data: { leagueId: t.leagueId ? id(t.leagueId) : null, seasons: data } });
}));

seasons.get('/players/:playerId/career', optionalAuth, wrap(async (req, res) => {
  const pid = String(req.params.playerId);
  const player: any = await Player.findById(pid).select('fullName role mergedInto').lean();
  if (!player) throw new HttpError(404, 'NOT_FOUND', 'Player not found');
  const rows = visibleRows((await playerHistoryByName([pid])).get(pid) ?? []);
  const captain = await captainNames(rows);
  res.json({ data: { player: { id: pid, fullName: player.fullName, role: player.role }, career: summarizeCareer(rows), seasons: rows.map((r) => seasonRow(r, captain)) } });
}));

/** Past records of every player in the auction pool, so captains can scout before and during bidding. */
seasons.get('/auctions/:id/scouting', requireAuth, wrap(async (req, res) => {
  const a: any = await loadViewableAuction(req.user, String(req.params.id), 'pool.playerId');
  const t: any = await Tournament.findById(a.tournamentId).select('leagueId').lean();
  const ids = a.pool.map((p: any) => p.playerId);
  const hist = await playerHistoryByName(ids);
  const all = [...hist.values()].flat();
  const captain = await captainNames(all);
  const out: Record<string, unknown> = {};
  for (const pid of ids) {
    const rows = visibleRows(hist.get(id(pid)) ?? [], t?.leagueId, a.tournamentId);
    if (!rows.length) continue;
    out[id(pid)] = { career: summarizeCareer(rows), last: seasonRow(rows[0], captain) };
  }
  res.json({ data: out });
}));
