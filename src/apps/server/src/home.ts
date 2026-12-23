import { Router } from 'express';
import { z } from 'zod';
import { chaseInfo, chaseText } from '@cricketos/scoring-engine';
import { loadViewableTournament } from './access.js';
import { optionalAuth, requireAuth } from './auth.js';
import { HttpError, validate, wrap } from './http.js';
import { Auction, BallEventModel, Innings, Match, Player, Team, Tournament, User } from './models.js';
import { cached, leaderboard, publicMatchIds } from './stats.js';
import { searchTournamentIds } from './tournamentSearch.js';
import { escapeRe, normalize } from './util.js';

export const home = Router();

const PUBLIC = { visibility: { $ne: 'private' }, status: { $ne: 'draft' } };
const publicTournamentIds = () => cached('publicTournamentIds', 5_000, () => Tournament.find(PUBLIC).distinct('_id'));

/** Score line for a match from its innings docs, with chase info when the second innings is on. */
function scoreOf(inns: any[]) {
  const last = inns[inns.length - 1];
  if (!last) return null;
  const s = last.state ?? {};
  const bpo = last.rules?.ballsPerOver ?? 6;
  let chase: string | null = null;
  if (last.inningsNo === 2 && inns[0]?.state && !s.completed) {
    const info = chaseInfo({ runs: inns[0].state.runs }, { runs: s.runs ?? 0, legalBalls: s.legalBalls ?? 0 }, (last.rules?.maxOvers ?? 20) * bpo, bpo);
    chase = chaseText(info, bpo);
  }
  return {
    inningsNo: last.inningsNo, battingTeamId: String(last.battingTeam), runs: s.runs ?? 0, wickets: s.wickets ?? 0, legalBalls: s.legalBalls ?? 0, ballsPerOver: bpo,
    innings: inns.map((i) => ({ teamId: String(i.battingTeam), runs: i.state?.runs ?? 0, wickets: i.state?.wickets ?? 0, legalBalls: i.state?.legalBalls ?? 0 })), chase,
  };
}

const teamLite = (t: any) => (t ? { id: String(t._id), name: t.name, shortName: t.shortName } : null);

/** Hydrate matches with teams, tournament and score. Matches of hidden tournaments are dropped. */
async function hydrate(matches: any[]) {
  if (!matches.length) return [];
  const [tournaments, teams, innings]: any[] = await Promise.all([
    Tournament.find({ _id: { $in: [...new Set(matches.map((m) => String(m.tournamentId)))] }, ...PUBLIC }).select('name city').lean(),
    Team.find({ _id: { $in: matches.flatMap((m) => [m.teamA, m.teamB]) } }).select('name shortName').lean(),
    Innings.find({ matchId: { $in: matches.map((m) => m._id) } }).sort({ inningsNo: 1 }).lean(),
  ]);
  const tMap = new Map(tournaments.map((t: any) => [String(t._id), t]));
  const teamMap = new Map(teams.map((t: any) => [String(t._id), t]));
  return matches.filter((m) => tMap.has(String(m.tournamentId))).map((m) => ({
    id: String(m._id), status: m.status, overs: m.overs, ground: m.ground, scheduledAt: m.scheduledAt,
    tournament: { id: String(m.tournamentId), name: (tMap.get(String(m.tournamentId)) as any).name, city: (tMap.get(String(m.tournamentId)) as any).city },
    teamA: teamLite(teamMap.get(String(m.teamA))), teamB: teamLite(teamMap.get(String(m.teamB))),
    score: scoreOf(innings.filter((i: any) => String(i.matchId) === String(m._id))),
    result: m.result?.text ?? null, winnerTeamId: m.result?.winnerTeamId ? String(m.result.winnerTeamId) : null,
  }));
}

const liveMatches = async () => hydrate(await Match.find({ status: { $in: ['in_progress', 'innings_break'] } }).sort({ updatedAt: -1 }).limit(24).lean());
const recentResults = async () => hydrate(await Match.find({ status: 'completed', updatedAt: { $gte: new Date(Date.now() - 14 * 86_400_000) } }).sort({ updatedAt: -1 }).limit(8).lean());
const nextFixtures = async () => hydrate(await Match.find({ status: { $in: ['scheduled', 'ready'] }, scheduledAt: { $gte: new Date(Date.now() - 3 * 3_600_000), $lte: new Date(Date.now() + 14 * 86_400_000) } }).sort({ scheduledAt: 1 }).limit(8).lean());

async function tournamentCards(filter: any, sort: any, limit: number) {
  const items: any[] = await Tournament.find({ ...PUBLIC, ...filter }).sort(sort).limit(limit).lean();
  const counts = await Team.aggregate([{ $match: { tournamentId: { $in: items.map((t) => t._id) } } }, { $group: { _id: '$tournamentId', n: { $sum: 1 } } }]);
  const cm = new Map(counts.map((c: any) => [String(c._id), c.n]));
  return items.map((t) => ({
    id: String(t._id), name: t.name, city: t.city, ground: t.ground, category: t.category, format: t.format, ballType: t.ballType, oversPerInnings: t.oversPerInnings,
    startDate: t.startDate, endDate: t.endDate, auctionEnabled: t.auctionEnabled, seasonNo: t.seasonNo ?? null, teams: cm.get(String(t._id)) ?? 0, organizerUserId: String(t.organizerUserId),
  }));
}

async function publicFeed() {
  const now = new Date();
  const startOfDay = new Date(now); startOfDay.setHours(0, 0, 0, 0);
  const [live, recent, fixtures, ongoing, upcoming, auctionRows, pubMatches, tIds] = await Promise.all([
    liveMatches(), recentResults(), nextFixtures(),
    tournamentCards({ status: 'active', startDate: { $lte: now }, $or: [{ endDate: { $gte: startOfDay } }, { endDate: null }, { endDate: { $exists: false } }] }, { startDate: -1 }, 12),
    tournamentCards({ status: 'active', $or: [{ startDate: { $gt: now } }, { startDate: null }, { startDate: { $exists: false } }] }, { startDate: 1, createdAt: -1 }, 48),
    Auction.find({ $or: [{ status: { $in: ['live', 'paused'] } }, { status: 'setup', scheduledAt: { $gte: now } }] }).select('name status scheduledAt tournamentId').sort({ scheduledAt: 1 }).limit(12).lean(),
    publicMatchIds(), publicTournamentIds(),
  ]);
  const aTournaments: any[] = await Tournament.find({ _id: { $in: auctionRows.map((a: any) => a.tournamentId) }, ...PUBLIC }).select('name').lean();
  const aName = new Map(aTournaments.map((t) => [String(t._id), t.name]));
  const [runs, wickets, sixes] = await Promise.all((['runs', 'wickets', 'sixes'] as const).map((k) => leaderboard(k, pubMatches, 3)));
  const [players, teams, played] = await Promise.all([Player.estimatedDocumentCount(), Team.countDocuments({ tournamentId: { $in: tIds } }), Match.countDocuments({ status: 'completed', tournamentId: { $in: tIds } })]);
  return {
    stats: { tournaments: tIds.length, matchesPlayed: played, matchesLive: live.length, teams, players },
    live, recent, fixtures, ongoing, upcoming,
    auctions: auctionRows.filter((a: any) => aName.has(String(a.tournamentId))).slice(0, 6).map((a: any) => ({ id: String(a._id), name: a.name, status: a.status, scheduledAt: a.scheduledAt, tournamentId: String(a.tournamentId), tournamentName: aName.get(String(a.tournamentId)) })),
    leaders: { runs, wickets, sixes },
  };
}

/** What matters to the signed-in user right now: matches to score, their next game, their tournaments. */
async function personal(userId: string) {
  const user: any = await User.findById(userId).select('name playerId').lean();
  if (!user) return null;
  const mine: any[] = await Tournament.find({ organizerUserId: userId }).select('name status').lean();
  const officialIn: any[] = await Tournament.find({ 'officials.userId': userId, 'officials.role': 'scorer' }).select('_id').lean();
  const live = ['scheduled', 'ready', 'in_progress', 'innings_break'];
  const scoreable: any[] = await Match.find({
    status: { $in: live },
    $or: [{ scorers: userId }, { tournamentId: { $in: [...mine.map((t) => t._id), ...officialIn.map((t) => t._id)] } }],
    scheduledAt: { $lte: new Date(Date.now() + 7 * 86_400_000) },
  }).sort({ scheduledAt: 1 }).limit(6).lean();
  const teams: any[] = await Team.find({ $or: [{ captainUserId: userId }, ...(user.playerId ? [{ squad: user.playerId }] : [])] }).select('_id').lean();
  const next: any[] = teams.length ? await Match.find({ status: { $in: live }, $or: [{ teamA: { $in: teams.map((t) => t._id) } }, { teamB: { $in: teams.map((t) => t._id) } }] }).sort({ scheduledAt: 1 }).limit(1).lean() : [];
  const view = async (ms: any[]) => {
    const ts: any[] = await Tournament.find({ _id: { $in: ms.map((m) => m.tournamentId) } }).select('name').lean();
    const tn = new Map(ts.map((t) => [String(t._id), t.name]));
    const tm: any[] = await Team.find({ _id: { $in: ms.flatMap((m) => [m.teamA, m.teamB]) } }).select('name shortName').lean();
    const tmm = new Map(tm.map((t) => [String(t._id), t]));
    return ms.map((m) => ({ id: String(m._id), status: m.status, scheduledAt: m.scheduledAt, tournament: { id: String(m.tournamentId), name: tn.get(String(m.tournamentId)) }, teamA: teamLite(tmm.get(String(m.teamA))), teamB: teamLite(tmm.get(String(m.teamB))) }));
  };
  return { name: user.name, hasPlayerProfile: !!user.playerId, organizing: mine.length, toScore: await view(scoreable), nextMatch: (await view(next))[0] ?? null };
}

/** One call for the whole home page. The public part is cached for a few seconds and invalidated by live events. */
home.get('/home/feed', optionalAuth, wrap(async (req, res) => {
  const feed = await cached('homeFeed', 5_000, publicFeed);
  const me = req.user?.id ?? null;
  res.set('Cache-Control', 'no-cache');
  res.json({
    data: {
      serverTime: new Date(), ...feed,
      upcoming: feed.upcoming.filter((t) => t.organizerUserId !== me).slice(0, 12).map(({ organizerUserId, ...t }) => (void organizerUserId, t)),
      ongoing: feed.ongoing.map(({ organizerUserId, ...t }) => (void organizerUserId, t)),
      me: me ? await personal(me) : null,
    },
  });
}));

home.get('/home/live', wrap(async (_req, res) => res.json({ data: await liveMatches() })));

// Upcoming public tournaments by other organizers (all of them when logged out).
home.get('/home/upcoming', optionalAuth, wrap(async (req, res) => {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const items = await tournamentCards({ status: 'active', $or: [{ endDate: { $gte: today } }, { endDate: null }, { endDate: { $exists: false } }] }, { startDate: 1, createdAt: -1 }, 48);
  res.json({ data: items.filter((t) => t.organizerUserId !== req.user?.id).slice(0, 24).map(({ organizerUserId, ...t }) => (void organizerUserId, t)) });
}));

/** Type-ahead for the home search: tournaments by name, city or ground. */
home.get('/home/search', wrap(async (req, res) => {
  const { q } = validate(z.object({ q: z.string().trim().min(2).max(60) }), req.query);
  const re = { $regex: escapeRe(q), $options: 'i' };
  const found = await searchTournamentIds(q);
  const items: any[] = await Tournament.find({ ...PUBLIC, $or: [{ _id: { $in: found } }, { name: re }, { city: re }, { ground: re }] }).sort({ startDate: -1 }).limit(8).select('name city ground format startDate endDate seasonNo').lean();
  res.json({ data: items.map((t) => ({ id: String(t._id), name: t.name, seasonNo: t.seasonNo ?? null, city: t.city, ground: t.ground, format: t.format, startDate: t.startDate, endDate: t.endDate })) });
}));

home.get('/me/tournaments', requireAuth, wrap(async (req, res) => {
  res.json({ data: await Tournament.find({ organizerUserId: req.user!.id }).sort({ createdAt: -1 }) });
}));

// ---------------------------------------------------------------- statistics (derived from the ledger)
const BAT_FACED = ['normal', 'noball', 'bye', 'legbye'];

async function battingFor(playerId: string) {
  const ev: any[] = await BallEventModel.find({ voided: false, entry: 'delivery', 'computed.strikerBefore': playerId }).select('matchId inningsNo computed').lean();
  const innings = new Set<string>();
  let runs = 0, balls = 0, fours = 0, sixes = 0, high = 0;
  const perInnings = new Map<string, number>();
  for (const e of ev) {
    const c = e.computed;
    const k = `${e.matchId}:${e.inningsNo}`;
    innings.add(k);
    runs += c.batterRuns;
    perInnings.set(k, (perInnings.get(k) ?? 0) + c.batterRuns);
    if (BAT_FACED.includes(c.kind)) balls += 1;
    if (c.boundaryRuns && c.batterRuns === 4) fours += 1;
    if (c.boundaryRuns && c.batterRuns === 6) sixes += 1;
  }
  for (const v of perInnings.values()) high = Math.max(high, v);
  const outs: any[] = await BallEventModel.find({ voided: false, entry: 'delivery', 'computed.wicket.dismissedPlayerId': playerId }).select('matchId inningsNo').lean();
  const dismissals = new Set(outs.map((o) => `${o.matchId}:${o.inningsNo}`)).size;
  return { innings: innings.size, runs, balls, fours, sixes, highScore: high, notOuts: Math.max(0, innings.size - dismissals), average: dismissals ? +(runs / dismissals).toFixed(2) : null, strikeRate: balls ? +((runs / balls) * 100).toFixed(1) : null };
}

async function bowlingFor(playerId: string) {
  const ev: any[] = await BallEventModel.find({ voided: false, entry: 'delivery', 'computed.bowlerId': playerId }).select('matchId inningsNo computed').lean();
  const innings = new Set<string>();
  let legalBalls = 0, runs = 0, wickets = 0, wides = 0, noBalls = 0;
  for (const e of ev) {
    const c = e.computed;
    innings.add(`${e.matchId}:${e.inningsNo}`);
    if (c.legal) legalBalls += 1;
    runs += c.bowlerRuns;
    if (c.wicket?.bowlerCredited) wickets += 1;
    if (c.kind === 'wide') wides += 1;
    if (c.kind === 'noball') noBalls += 1;
  }
  return { innings: innings.size, legalBalls, runs, wickets, wides, noBalls, economy: legalBalls ? +((runs / legalBalls) * 6).toFixed(2) : null, average: wickets ? +(runs / wickets).toFixed(2) : null };
}

home.get('/me/performance', requireAuth, wrap(async (req, res) => {
  const user: any = await User.findById(req.user!.id);
  if (!user?.playerId) return res.json({ data: null });
  const player: any = await Player.findById(user.playerId);
  const [batting, bowling] = await Promise.all([battingFor(String(user.playerId)), bowlingFor(String(user.playerId))]);
  const teams: any[] = await Team.find({ squad: user.playerId }).select('name tournamentId');
  const tournaments: any[] = await Tournament.find({ _id: { $in: teams.map((t) => t.tournamentId) } }).select('name');
  res.json({ data: { player: { id: player.id, fullName: player.fullName, role: player.role }, batting, bowling, teams: teams.map((t) => ({ team: t.name, tournament: tournaments.find((x) => String(x._id) === String(t.tournamentId))?.name })) } });
}));

// Create (or link) the signed-in user's player profile. Never silently merges with an existing player.
home.post('/me/player', requireAuth, wrap(async (req, res) => {
  const b = validate(z.object({ fullName: z.string().trim().min(1).max(80), role: z.enum(['batter', 'bowler', 'allrounder', 'keeper']).optional(), linkPlayerId: z.string().regex(/^[a-f\d]{24}$/i).optional() }), req.body);
  const user: any = await User.findById(req.user!.id);
  if (user.playerId) throw new HttpError(409, 'ALREADY_LINKED', 'You already have a player profile');
  let player: any;
  if (b.linkPlayerId) {
    player = await Player.findById(b.linkPlayerId);
    if (!player) throw new HttpError(404, 'NOT_FOUND', 'Player not found');
    if (await User.exists({ playerId: player._id })) throw new HttpError(409, 'CLAIMED', 'That player is already linked to another account');
  } else {
    player = await Player.create({ fullName: b.fullName, normalizedName: normalize(b.fullName), role: b.role });
  }
  await User.updateOne({ _id: user._id }, { $set: { playerId: player._id } });
  res.status(201).json({ data: { id: player.id } });
}));

// Candidate players the user might be (for linking instead of duplicating).
home.get('/me/player-candidates', requireAuth, wrap(async (req, res) => {
  const name = normalize(String(req.query.name ?? ''));
  if (name.length < 2) return res.json({ data: [] });
  const rows: any[] = await Player.find({ normalizedName: new RegExp('^' + escapeRe(name)), mergedInto: { $exists: false } }).limit(8);
  const claimed = new Set((await User.find({ playerId: { $in: rows.map((r) => r._id) } }).select('playerId')).map((u: any) => String(u.playerId)));
  res.json({ data: rows.filter((r) => !claimed.has(String(r._id))).map((r) => ({ id: r.id, fullName: r.fullName, role: r.role })) });
}));

home.get('/leaderboard', optionalAuth, wrap(async (req, res) => {
  const q = validate(z.object({ type: z.enum(['runs', 'wickets', 'sixes']).default('runs'), tournamentId: z.string().regex(/^[a-f\d]{24}$/i).optional() }), req.query);
  let ids;
  if (q.tournamentId) {
    const t = await loadViewableTournament(req, q.tournamentId);
    ids = await Match.find({ tournamentId: t._id }).distinct('_id');
  } else ids = await publicMatchIds();
  const data = await cached(`lb:${q.type}:${q.tournamentId ?? 'all'}`, 15_000, () => leaderboard(q.type, ids, 25, q.tournamentId));
  res.json({ data, type: q.type });
}));
