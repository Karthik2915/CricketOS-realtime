import { searchTournamentIds } from './tournamentSearch.js';
import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { assertOrganizer, isOrganizer, optionalAuth, requireAuth, sha } from './auth.js';
import { canViewTournament, loadViewableTournament } from './access.js';
import { HttpError, objectIdParam, validate, wrap } from './http.js';
import { Auction, BallEventModel, Innings, Invitation, Match, Player, PurseLedger, Team, Tournament, User } from './models.js';
import { emitHome } from './realtime.js';
import { cached, leaderboard } from './stats.js';
import { tournamentStandings } from './standingsService.js';
import { closeSeason } from './seasonService.js';
import { logger } from './logger.js';
import { escapeRe, normalize } from './util.js';

export const api = Router();
api.param('id', objectIdParam);
api.param('playerId', objectIdParam);
const oid = z.string().regex(/^[a-f\d]{24}$/i);

/** Today's calendar date (YYYY-MM-DD) in the given IANA timezone. */
function todayIn(tz = 'Asia/Kolkata'): string {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
}

/** A captain's own player profile (created on first use) so they count as part of the squad. */
async function ensureUserPlayer(userId: string) {
  const user: any = await User.findById(userId);
  if (user.playerId) return user.playerId;
  const p = await Player.create({ fullName: user.name, normalizedName: normalize(user.name) });
  await User.updateOne({ _id: user._id }, { $set: { playerId: p._id } });
  return p._id;
}

async function maxSquadFor(tournamentId: unknown): Promise<number> {
  const a: any = await Auction.findOne({ tournamentId }).sort({ createdAt: -1 }).select('config.maxSquad');
  return a?.config?.maxSquad ?? 15;
}

/** Captain of this team, its tournament organizer, or admin. */
async function assertTeamManager(user: { id: string; platformRole: string }, teamId: string): Promise<any> {
  const team: any = await Team.findById(teamId);
  if (!team) throw new HttpError(404, 'NOT_FOUND', 'Team not found');
  if (user.platformRole === 'admin' || String(team.captainUserId) === user.id) return team;
  await assertOrganizer(user as any, String(team.tournamentId));
  return team;
}

// ---------------------------------------------------------------- tournaments
const FORMATS = ['limited_overs', 'box_cricket', 'pair_cricket', 'test', 'the_hundred'] as const;
const CATEGORIES = ['open', 'corporate', 'community', 'school', 'other', 'series', 'college', 'university'] as const;
const tournamentFields = {
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional(),
  city: z.string().trim().min(1).max(80),
  ground: z.string().trim().min(1).max(120),
  organizerName: z.string().trim().min(1).max(80),
  organizerContact: z.string().trim().min(5).max(80),
  category: z.enum(CATEGORIES).optional(),
  ballType: z.enum(['tennis', 'leather', 'other']).optional(),
  pitchType: z.enum(['rough', 'cement', 'turf', 'astroturf', 'matting']).optional(),
  format: z.enum(FORMATS).optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  timezone: z.string().max(60).optional(),
  visibility: z.enum(['public', 'private']).optional(),
  auctionEnabled: z.boolean().optional(),
  freeHitOnNoBall: z.boolean().optional(),
  captainCount: z.number().int().min(2, 'At least 2 captains are needed').max(32).optional(),
  oversPerInnings: z.number().int().min(1).max(100).optional(),
};
const tournamentBody = z.object({ ...tournamentFields, status: z.enum(['draft', 'active']).optional() }) // 'active' = published
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, { message: 'End date precedes start date', path: ['endDate'] })
  .refine((v) => !v.startDate || v.startDate.toISOString().slice(0, 10) >= todayIn(v.timezone), { message: 'Start date cannot be before today', path: ['startDate'] })
  .refine((v) => !v.endDate || v.endDate.toISOString().slice(0, 10) >= todayIn(v.timezone), { message: 'End date cannot be before today', path: ['endDate'] })
  .refine((v) => !v.auctionEnabled || !!v.captainCount, { message: 'Enter the number of captains for the auction', path: ['captainCount'] });

api.post('/tournaments', requireAuth, wrap(async (req, res) => {
  const body = validate(tournamentBody, req.body);
  const t = await Tournament.create({ ...body, organizerUserId: req.user!.id });
  if (t.status === 'active') emitHome('home:refresh');
  res.status(201).json({ data: t });
}));

const PAGE = 20;
// Public list: private and draft tournaments and organizer contacts are never exposed here.
api.get('/tournaments', wrap(async (req, res) => {
  const q = validate(z.object({
    page: z.coerce.number().int().min(1).max(500).default(1),
    search: z.string().trim().max(80).default(''),
    city: z.string().trim().max(80).default(''),
    format: z.enum(FORMATS).optional(),
    category: z.enum(CATEGORIES).optional(),
    when: z.enum(['upcoming', 'ongoing', 'completed']).optional(),
  }), req.query);
  const filter: any = { visibility: { $ne: 'private' }, status: { $ne: 'draft' } };
  // Name, league name, league initials and "league + season number" ("ppl 3") all find a season.
  if (q.search.length >= 2) filter._id = { $in: await searchTournamentIds(q.search) };
  else if (q.search) filter.name = { $regex: escapeRe(q.search), $options: 'i' };
  if (q.city) filter.city = { $regex: `^${escapeRe(q.city)}$`, $options: 'i' };
  if (q.format) filter.format = q.format;
  if (q.category) filter.category = q.category;
  const now = new Date();
  if (q.when === 'upcoming') filter.startDate = { $gt: now };
  if (q.when === 'ongoing') { filter.startDate = { $lte: now }; filter.$or = [{ endDate: { $gte: now } }, { endDate: null }, { endDate: { $exists: false } }]; filter.status = 'active'; }
  if (q.when === 'completed') filter.$or = [{ status: 'completed' }, { endDate: { $lt: now } }];
  const items = await Tournament.find(filter).sort({ startDate: -1, createdAt: -1 }).skip((q.page - 1) * PAGE).limit(PAGE + 1);
  // The home page links cards by `id`; raw documents only carry `_id`, which made every search result open /tournaments/undefined.
  res.json({ data: items.slice(0, PAGE).map((t) => ({ ...t.toObject(), id: String(t._id) })), page: q.page, hasMore: items.length > PAGE });
}));

/** Distinct cities of public tournaments, for the filter on the home page. */
api.get('/tournaments/cities', wrap(async (_req, res) => {
  const cities = await cached('cities', 60_000, async () => (await Tournament.distinct('city', { visibility: { $ne: 'private' }, status: { $ne: 'draft' } })).filter(Boolean).sort());
  res.json({ data: cities });
}));

api.get('/tournaments/:id', optionalAuth, wrap(async (req, res) => {
  const t = await loadViewableTournament(req, String(req.params.id));
  res.json({ data: t, permissions: { isOrganizer: await isOrganizer(req.user, t.id) } });
}));

const tournamentPatch = z.object({
  name: tournamentFields.name, description: z.string().trim().max(2000), city: tournamentFields.city, ground: tournamentFields.ground,
  organizerName: tournamentFields.organizerName, organizerContact: tournamentFields.organizerContact,
  startDate: z.coerce.date().nullable(), endDate: z.coerce.date().nullable(),
  visibility: z.enum(['public', 'private']), status: z.enum(['draft', 'active', 'completed']),
  freeHitOnNoBall: z.boolean(), oversPerInnings: z.number().int().min(1).max(100),
}).partial().refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, { message: 'End date precedes start date', path: ['endDate'] });

api.patch('/tournaments/:id', requireAuth, wrap(async (req, res) => {
  const id = String(req.params.id);
  await assertOrganizer(req.user!, id);
  const b = validate(tournamentPatch, req.body);
  const t: any = await Tournament.findById(id);
  if ((b.freeHitOnNoBall !== undefined || b.oversPerInnings !== undefined) && (await Match.exists({ tournamentId: id, status: { $nin: ['scheduled', 'draft', 'cancelled', 'postponed'] } }))) {
    throw new HttpError(409, 'MATCHES_STARTED', 'Scoring rules cannot change after a match has started');
  }
  if (b.status && b.status !== t.status) {
    if (t.status !== 'draft' && b.status === 'draft') throw new HttpError(409, 'BAD_STATUS', 'A published tournament cannot go back to draft');
    if (b.status === 'completed' && (await Match.exists({ tournamentId: id, status: { $in: ['in_progress', 'innings_break'] } }))) throw new HttpError(409, 'MATCH_LIVE', 'Finish or abandon the live match first');
  }
  const set: any = {}, unset: any = {};
  for (const [k, v] of Object.entries(b)) (v === null ? unset : set)[k] = v === null ? 1 : v;
  // Reopening a season voids the frozen stats and any champion we worked out ourselves (an organizer's pick stays).
  if (b.status && b.status !== 'completed' && t.status === 'completed') {
    unset.statsSnapshotAt = 1;
    if (t.champion?.decidedBy !== 'organizer') unset.champion = 1;
  }
  await Tournament.updateOne({ _id: id }, { ...(Object.keys(set).length && { $set: set }), ...(Object.keys(unset).length && { $unset: unset }) });
  // Completing a season settles its champion and freezes every player's numbers for the next auction.
  if (b.status === 'completed' && t.status !== 'completed') {
    try { await closeSeason(id); } catch (e) { logger.error({ err: e, tournamentId: id }, 'season snapshot failed'); }
  }
  emitHome('home:refresh');
  res.json({ data: await Tournament.findById(id) });
}));

api.delete('/tournaments/:id', requireAuth, wrap(async (req, res) => {
  const id = String(req.params.id);
  await assertOrganizer(req.user!, id);
  const t: any = await Tournament.findById(id).select('status');
  if (t.status !== 'draft' && (await Match.exists({ tournamentId: id, status: { $nin: ['cancelled', 'scheduled'] } }))) throw new HttpError(409, 'HAS_RESULTS', 'A tournament with played matches cannot be deleted');
  if (await Auction.exists({ tournamentId: id, status: { $in: ['live', 'paused', 'completed'] } })) throw new HttpError(409, 'HAS_AUCTION', 'A tournament with an auction cannot be deleted');
  await Promise.all([Team.deleteMany({ tournamentId: id }), Match.deleteMany({ tournamentId: id }), Invitation.deleteMany({ tournamentId: id }), Auction.deleteMany({ tournamentId: id }), Tournament.deleteOne({ _id: id })]);
  emitHome('home:refresh');
  res.status(204).end();
}));

api.get('/tournaments/:id/matches', optionalAuth, wrap(async (req, res) => {
  const t = await loadViewableTournament(req, String(req.params.id));
  const organizer = await isOrganizer(req.user, t.id);
  const officialScorer = !!req.user && (t.officials ?? []).some((o: any) => o.role === 'scorer' && String(o.userId) === req.user!.id);
  const rows: any[] = await Match.find({ tournamentId: t._id, status: { $ne: 'cancelled' } })
    .populate('teamA', 'name shortName').populate('teamB', 'name shortName').sort({ scheduledAt: 1, createdAt: 1 }).lean();
  const innings: any[] = await Innings.find({ matchId: { $in: rows.map((m) => m._id) } }).sort({ inningsNo: 1 }).lean();
  const data = rows.map((m) => {
    const mine = innings.filter((i) => String(i.matchId) === String(m._id));
    return {
      id: String(m._id), status: m.status, stage: m.stage ?? 'league', label: m.label ?? null, scheduledAt: m.scheduledAt, ground: m.ground || '', overs: m.overs, playersPerSide: m.playersPerSide ?? null,
      teamA: { id: String(m.teamA._id), name: m.teamA.name, shortName: m.teamA.shortName },
      teamB: { id: String(m.teamB._id), name: m.teamB.name, shortName: m.teamB.shortName },
      tossRecorded: !!m.toss?.winner,
      result: m.result?.text ? { text: m.result.text, winnerTeamId: m.result.winnerTeamId ? String(m.result.winnerTeamId) : null } : null,
      canScore: organizer || officialScorer || (!!req.user && (m.scorers ?? []).some((s: unknown) => String(s) === req.user!.id)),
      innings: mine.map((i) => ({ inningsNo: i.inningsNo, battingTeam: String(i.battingTeam), runs: i.state?.runs ?? 0, wickets: i.state?.wickets ?? 0, legalBalls: i.state?.legalBalls ?? 0, ballsPerOver: i.rules?.ballsPerOver ?? 6, completed: !!i.state?.completed })),
    };
  });
  res.json({ data });
}));

/** Points table: 2 for a win, 1 each for a tie or no result, ranked by points then net run rate. */
api.get('/tournaments/:id/standings', optionalAuth, wrap(async (req, res) => {
  const t = await loadViewableTournament(req, String(req.params.id));
  res.json({ data: await tournamentStandings(t._id) });
}));

/** Top batters, bowlers and six-hitters of one tournament. */
api.get('/tournaments/:id/stats', optionalAuth, wrap(async (req, res) => {
  const t = await loadViewableTournament(req, String(req.params.id));
  const ids = await Match.find({ tournamentId: t._id }).distinct('_id');
  const [runs, wickets, sixes] = await Promise.all((['runs', 'wickets', 'sixes'] as const).map((k) => leaderboard(k, ids, 10, t.id)));
  res.json({ data: { runs, wickets, sixes } });
}));

api.get('/tournaments/:id/private', requireAuth, wrap(async (req, res) => {
  await assertOrganizer(req.user!, String(req.params.id));
  res.json({ data: await Tournament.findById(req.params.id).select('+organizerContact') });
}));

// ---------------------------------------------------------------- teams & invitations
api.post('/tournaments/:id/teams', requireAuth, wrap(async (req, res) => {
  await assertOrganizer(req.user!, String(req.params.id));
  const body = validate(z.object({ name: z.string().trim().min(1).max(60), shortName: z.string().trim().max(5).optional() }), req.body);
  const t: any = await Tournament.findById(req.params.id).select('captainCount');
  if (t?.captainCount && (await Team.countDocuments({ tournamentId: req.params.id })) >= t.captainCount) {
    throw new HttpError(409, 'TEAM_LIMIT', `This tournament has ${t.captainCount} captains, so it can have ${t.captainCount} teams`);
  }
  res.status(201).json({ data: await Team.create({ ...body, tournamentId: req.params.id }) });
}));

api.get('/tournaments/:id/teams', optionalAuth, wrap(async (req, res) => {
  const t = await loadViewableTournament(req, String(req.params.id));
  res.json({ data: await Team.find({ tournamentId: t._id }).select('-purse').lean() });
}));

api.patch('/teams/:id', requireAuth, wrap(async (req, res) => {
  const team = await assertTeamManager(req.user!, String(req.params.id));
  const b = validate(z.object({ name: z.string().trim().min(1).max(60), shortName: z.string().trim().max(5) }).partial(), req.body);
  Object.assign(team, b);
  await team.save();
  res.json({ data: team });
}));

api.delete('/teams/:id', requireAuth, wrap(async (req, res) => {
  const team = await assertTeamManager(req.user!, String(req.params.id));
  await assertOrganizer(req.user!, String(team.tournamentId));
  if (await Match.exists({ tournamentId: team.tournamentId, status: { $ne: 'cancelled' }, $or: [{ teamA: team._id }, { teamB: team._id }] })) throw new HttpError(409, 'HAS_MATCHES', 'This team has fixtures. Cancel them first.');
  if (await PurseLedger.exists({ teamId: team._id })) throw new HttpError(409, 'HAS_PURCHASES', 'This team bought players in the auction');
  await team.deleteOne();
  res.status(204).end();
}));

api.post('/tournaments/:id/invitations', requireAuth, wrap(async (req, res) => {
  await assertOrganizer(req.user!, String(req.params.id));
  const body = validate(z.object({ role: z.enum(['captain', 'scorer', 'umpire']), teamId: oid.optional(), recipientEmail: z.string().email().optional(), days: z.number().int().min(1).max(60).default(7) }), req.body);
  if (body.role === 'captain' && !body.teamId) throw new HttpError(400, 'NO_TEAM', 'A captain invitation needs a team');
  if (body.teamId && !(await Team.exists({ _id: body.teamId, tournamentId: req.params.id }))) throw new HttpError(400, 'BAD_TEAM', 'That team is not in this tournament');
  const token = crypto.randomBytes(32).toString('base64url');
  await Invitation.create({
    tournamentId: req.params.id, teamId: body.teamId, role: body.role, recipientEmail: body.recipientEmail,
    tokenHash: sha(token), expiresAt: new Date(Date.now() + body.days * 86_400_000),
  });
  // The raw token is shown once; only its hash is stored.
  res.status(201).json({ data: { token } });
}));

api.post('/invitations/accept', requireAuth, wrap(async (req, res) => {
  const { token } = validate(z.object({ token: z.string().min(20).max(200) }), req.body);
  const inv: any = await Invitation.findOneAndUpdate(
    { tokenHash: sha(token), status: 'pending', expiresAt: { $gt: new Date() } },
    { $set: { status: 'accepted' } },
  );
  if (!inv) throw new HttpError(410, 'INVITE_INVALID', 'Invitation is invalid, expired or already used');
  const reopen = () => Invitation.updateOne({ _id: inv._id }, { $set: { status: 'pending' } }); // a failed claim must not burn the link
  if (inv.role === 'captain') {
    if (!inv.teamId) { await reopen(); throw new HttpError(400, 'NO_TEAM', 'This captain invitation is not linked to a team'); }
    const claimed = await Team.updateOne({ _id: inv.teamId, captainUserId: { $exists: false } }, { $set: { captainUserId: req.user!.id } });
    if (!claimed.modifiedCount) throw new HttpError(409, 'TEAM_CLAIMED', 'Team already has a captain');
    // The captain is a player too: put them in the squad so the player count goes up on joining.
    const playerId = await ensureUserPlayer(req.user!.id);
    await Team.updateOne({ _id: inv.teamId }, { $addToSet: { squad: playerId } });
  } else {
    await Tournament.updateOne({ _id: inv.tournamentId, 'officials.userId': { $ne: req.user!.id } }, { $push: { officials: { userId: req.user!.id, role: inv.role } } });
  }
  res.json({ data: { tournamentId: inv.tournamentId, role: inv.role } });
}));

// ---------------------------------------------------------------- players
api.post('/players', requireAuth, wrap(async (req, res) => {
  const body = validate(z.object({ fullName: z.string().trim().min(1).max(80), dob: z.coerce.date().optional(), role: z.enum(['batter', 'bowler', 'allrounder', 'keeper']).optional(), confirmNew: z.boolean().default(false) }), req.body);
  const candidates = await Player.find({ normalizedName: normalize(body.fullName), mergedInto: { $exists: false } }).limit(5);
  // Never auto-merge on name similarity: surface candidates for review.
  if (candidates.length && !body.confirmNew) return res.status(409).json({ error: { code: 'POSSIBLE_MATCH', message: 'Possible existing players found', details: candidates.map((c: any) => ({ id: c.id, fullName: c.fullName, role: c.role })) } });
  const { confirmNew, ...rest } = body;
  void confirmNew;
  const p = await Player.create({ ...rest, normalizedName: normalize(body.fullName) });
  res.status(201).json({ data: p, note: 'New Player — No historical records available in CricketOS' });
}));

// ---------------------------------------------------------------- squads (captain-managed)
api.get('/teams/:id/players', optionalAuth, wrap(async (req, res) => {
  const team: any = await Team.findById(req.params.id).select('squad captainUserId tournamentId');
  if (!team) throw new HttpError(404, 'NOT_FOUND', 'Team not found');
  const t: any = await Tournament.findById(team.tournamentId).select('visibility status officials');
  if (!t || !(await canViewTournament(req.user, t))) throw new HttpError(404, 'NOT_FOUND', 'Team not found');
  const players: any[] = await Player.find({ _id: { $in: team.squad } }).select('fullName role');
  const order = new Map(team.squad.map((id: any, i: number) => [String(id), i]));
  players.sort((a, b) => (order.get(String(a._id)) as number) - (order.get(String(b._id)) as number));
  res.json({ data: players.map((p) => ({ id: p.id, fullName: p.fullName, role: p.role })) });
}));

api.post('/teams/:id/players', requireAuth, wrap(async (req, res) => {
  const team = await assertTeamManager(req.user!, String(req.params.id));
  const b = validate(z.object({
    playerId: oid.optional(), fullName: z.string().trim().min(1).max(80).optional(),
    role: z.enum(['batter', 'bowler', 'allrounder', 'keeper']).optional(), confirmNew: z.boolean().default(false),
  }).refine((v) => v.playerId || v.fullName, { message: 'Provide a player name' }), req.body);
  const max = await maxSquadFor(team.tournamentId);
  if (team.squad.length >= max) throw new HttpError(422, 'SQUAD_FULL', `Squad is full (${max} players)`);
  let playerId: any = b.playerId;
  if (!playerId) {
    const candidates = await Player.find({ normalizedName: normalize(b.fullName!), mergedInto: { $exists: false } }).limit(5);
    // Same rule as /players: never auto-merge on a name match.
    if (candidates.length && !b.confirmNew) return res.status(409).json({ error: { code: 'POSSIBLE_MATCH', message: 'A player with this name already exists', details: candidates.map((c: any) => ({ id: c.id, fullName: c.fullName, role: c.role })) } });
    playerId = (await Player.create({ fullName: b.fullName, normalizedName: normalize(b.fullName!), role: b.role }))._id;
  } else if (!(await Player.exists({ _id: playerId }))) throw new HttpError(404, 'NOT_FOUND', 'Player not found');
  const elsewhere = await Team.findOne({ tournamentId: team.tournamentId, squad: playerId });
  if (elsewhere) throw new HttpError(409, 'ALREADY_IN_SQUAD', elsewhere.id === team.id ? 'Player is already in this squad' : `Player already plays for ${elsewhere.name}`);
  // Guarded $push: the length check is part of the filter so concurrent adds cannot overshoot the cap.
  const r = await Team.updateOne({ _id: team._id, [`squad.${max - 1}`]: { $exists: false } }, { $addToSet: { squad: playerId } });
  if (!r.modifiedCount) throw new HttpError(422, 'SQUAD_FULL', `Squad is full (${max} players)`);
  const updated: any = await Team.findById(team._id).select('squad');
  res.status(201).json({ data: { playerId: String(playerId), count: updated.squad.length, max } });
}));

api.delete('/teams/:id/players/:playerId', requireAuth, wrap(async (req, res) => {
  const team = await assertTeamManager(req.user!, String(req.params.id));
  if (await PurseLedger.exists({ teamId: team._id, playerId: req.params.playerId })) throw new HttpError(409, 'BOUGHT_IN_AUCTION', 'Players bought in the auction cannot be removed');
  if (team.captainUserId && (await User.exists({ _id: team.captainUserId, playerId: req.params.playerId }))) throw new HttpError(409, 'IS_CAPTAIN', 'The captain cannot be removed from their own squad');
  const ledger = await BallEventModel.exists({ voided: false, $or: [{ 'computed.strikerBefore': req.params.playerId }, { 'computed.bowlerId': req.params.playerId }] });
  if (ledger) throw new HttpError(409, 'HAS_PLAYED', 'This player has already played in a scored match');
  await Team.updateOne({ _id: team._id }, { $pull: { squad: req.params.playerId } });
  res.status(204).end();
}));
