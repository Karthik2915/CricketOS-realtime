import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { assertOrganizer, isOrganizer, optionalAuth, requireAuth } from './auth.js';
import { isPublic, loadViewableAuction, loadViewableTournament } from './access.js';
import { HttpError, objectIdParam, validate, wrap } from './http.js';
import { Auction, AuditLog, Bid, HistoricalPerformance, Player, PlayerPhoto, Team, Tournament } from './models.js';
import { captainNames, playerHistoryByName, seasonRow, summarizeCareer, visibleRows } from './seasonService.js';
import { emitAuction } from './realtime.js';
import { captainStatus, ensureSetupAuction, goLive } from './auctionLifecycle.js';
import { activeCategory, CATEGORY_ORDER, evaluateLot, maxAllowedBid, parseCategory, settleLot } from './auctionEngine.js';
import { returnUnsold } from './auctionRules.js';
import { normalize } from './util.js';
import { CARD_THEME_KEYS } from './cardThemes.js';

export const auctions = Router();
auctions.param('id', objectIdParam);
const oid = z.string().regex(/^[a-f\d]{24}$/i);

// Captain progress + the auction's schedule, readable by anyone who can see the tournament.
auctions.get('/tournaments/:id/auction-status', optionalAuth, wrap(async (req, res) => {
  const t: any = await loadViewableTournament(req, String(req.params.id), 'auctionEnabled captainCount');
  const a: any = await Auction.findOne({ tournamentId: req.params.id }).sort({ createdAt: -1 }).select('name status scheduledAt startedAt pool.category config.baseBids config.initialPurse');
  const byCategory: Record<string, number> = { marquee: 0, set1: 0, set2: 0 };
  for (const p of a?.pool ?? []) byCategory[p.category] = (byCategory[p.category] ?? 0) + 1;
  res.json({ data: {
    auctionEnabled: t.auctionEnabled, captains: await captainStatus(req.params.id),
    auction: a && { id: a.id, name: a.name, status: a.status, scheduledAt: a.scheduledAt, startedAt: a.startedAt },
    players: { total: a?.pool?.length ?? 0, byCategory, baseBids: a?.config?.baseBids ?? { marquee: 100, set1: 50, set2: 20 }, initialPurse: a?.config?.initialPurse ?? 1000 },
    serverTime: new Date(),
  } });
}));

const scheduleBody = z.object({ scheduledAt: z.coerce.date() });

// Schedule: only once every captain has joined, and never in the past.
auctions.post('/tournaments/:id/auction/schedule', requireAuth, wrap(async (req, res) => {
  await assertOrganizer(req.user!, String(req.params.id));
  const { scheduledAt } = validate(scheduleBody, req.body);
  if (scheduledAt.getTime() < Date.now() - 30_000) throw new HttpError(422, 'IN_THE_PAST', 'The auction cannot be scheduled in the past');
  const c = await captainStatus(req.params.id);
  if (!c.ready) throw new HttpError(409, 'CAPTAINS_PENDING', `${c.joined} of ${c.expected} captains have joined. Wait for all captains before scheduling.`);
  const a = await ensureSetupAuction(String(req.params.id));
  if (!a.pool.length) throw new HttpError(409, 'NO_PLAYERS', 'Upload the player sheet before scheduling the auction');
  a.scheduledAt = scheduledAt;
  await a.save();
  emitAuction(a.id, { type: 'auction.scheduled', scheduledAt });
  res.json({ data: { id: a.id, status: a.status, scheduledAt } });
}));

auctions.post('/tournaments/:id/auction/start', requireAuth, wrap(async (req, res) => {
  await assertOrganizer(req.user!, String(req.params.id));
  const c = await captainStatus(req.params.id);
  if (!c.ready) throw new HttpError(409, 'CAPTAINS_PENDING', `${c.joined} of ${c.expected} captains have joined. Wait for all captains before starting.`);
  const a = await ensureSetupAuction(String(req.params.id));
  if (!a.pool.length) throw new HttpError(409, 'NO_PLAYERS', 'Upload the player sheet before starting the auction');
  if (!(await goLive(a.id))) throw new HttpError(409, 'NOT_STARTABLE', 'The auction could not be started');
  res.json({ data: { id: a.id, status: 'live' } });
}));

// The organizer shares the player list (parsed from the Excel sheet in the browser): name, age, category.
const sheetBody = z.object({
  players: z.array(z.object({ name: z.string().trim().min(1).max(80), age: z.number().int().min(5).max(80), category: z.string() })).min(1).max(500),
  baseBids: z.object({ marquee: z.number().int().positive(), set1: z.number().int().positive(), set2: z.number().int().positive() }),
  initialPurse: z.number().int().positive().optional(),
});

auctions.post('/tournaments/:id/auction/players', requireAuth, wrap(async (req, res) => {
  await assertOrganizer(req.user!, String(req.params.id));
  const b = validate(sheetBody, req.body);
  const problems: string[] = [];
  const seen = new Set<string>();
  const rows = b.players.map((p, i) => {
    const category = parseCategory(p.category);
    if (!category) problems.push(`Row ${i + 1} (${p.name}): category must be Marquee, Set 1 or Set 2`);
    const key = `${normalize(p.name)}|${p.age}`;
    if (seen.has(key)) problems.push(`Row ${i + 1}: ${p.name} (${p.age}) appears twice`);
    seen.add(key);
    return { ...p, category: category as string };
  });
  if (problems.length) throw new HttpError(400, 'BAD_SHEET', problems.slice(0, 5).join('; ') + (problems.length > 5 ? ` (+${problems.length - 5} more)` : ''), problems);
  const a = await ensureSetupAuction(String(req.params.id));
  // Re-uploading replaces the list; the previous sheet's players were never in a squad (the auction has not started).
  // Reuse canonical player records so historical stats remain linked across tournaments.
  const { players: created, ambiguous } = await resolvePoolPlayers(rows.map((r) => r.name));
  a.pool = rows.map((r, i) => ({ playerId: created[i]._id, age: r.age, category: r.category, basePrice: b.baseBids[r.category as 'marquee'], state: 'pending' }));
  a.config.baseBids = b.baseBids;
  if (b.initialPurse) a.config.initialPurse = b.initialPurse;
  await a.save();
  emitAuction(a.id, { type: 'pool.updated' });
  // Which of these players already have records from earlier seasons (matched by name, so the organizer can sanity-check).
  const hist = await playerHistoryByName(created.map((p) => p._id));
  const withoutHistory = rows.filter((_, i) => !(hist.get(String(created[i]._id))?.length)).map((r) => r.name);
  res.status(201).json({ data: { total: rows.length, withHistory: rows.length - withoutHistory.length, withoutHistory, ambiguous } });
}));

/**
 * Link each sheet name to a Player. When several players share a name, the one with the most earlier seasons wins, and a
 * second sheet row with the same name gets the next candidate (or a new player), so two rows never become one player.
 * First-name-only matches are reported as ambiguous: the organizer should check that the right person was linked.
 */
async function resolvePoolPlayers(names: string[]): Promise<{ players: any[]; ambiguous: string[] }> {
  const keys = [...new Set(names.map(normalize))];
  const all: any[] = await Player.find({ normalizedName: { $in: keys }, mergedInto: { $exists: false } }).sort({ createdAt: 1 }).lean();
  const counts = new Map<string, number>((await HistoricalPerformance.aggregate([{ $match: { playerId: { $in: all.map((p) => p._id) } } }, { $group: { _id: '$playerId', n: { $sum: 1 } } }])).map((c: any) => [String(c._id), c.n]));
  const pool = new Map<string, any[]>();
  for (const k of keys) pool.set(k, all.filter((p) => p.normalizedName === k).sort((x, y) => (counts.get(String(y._id)) ?? 0) - (counts.get(String(x._id)) ?? 0)));
  const players: any[] = []; const ambiguous = new Set<string>();
  for (const name of names) {
    const key = normalize(name);
    const left = pool.get(key)!;
    let p = left.shift();
    if (!p) p = await Player.create({ fullName: name, normalizedName: key });
    else if (!/\s/.test(key) && (counts.get(String(p._id)) ?? 0) > 0 && all.filter((x) => x.normalizedName === key).length > 1) ambiguous.add(name);
    players.push(p);
  }
  return { players, ambiguous: [...ambiguous] };
}

auctions.post('/tournaments/:id/auction/unschedule', requireAuth, wrap(async (req, res) => {
  await assertOrganizer(req.user!, String(req.params.id));
  await Auction.updateOne({ tournamentId: req.params.id, status: 'setup' }, { $unset: { scheduledAt: 1 } });
  res.json({ data: { ok: true } });
}));

auctions.post('/tournaments/:id/auctions', requireAuth, wrap(async (req, res) => {
  await assertOrganizer(req.user!, String(req.params.id));
  const b = validate(z.object({ name: z.string(), config: z.object({ initialPurse: z.number().positive(), minBid: z.number().positive(), increment: z.number().positive(), maxSquad: z.number().int(), minSquad: z.number().int() }).partial().optional(), pool: z.array(z.object({ playerId: oid, basePrice: z.number().positive() })).default([]) }), req.body);
  if (await Auction.exists({ tournamentId: req.params.id })) throw new HttpError(409, 'AUCTION_EXISTS', 'This tournament already has an auction');
  const a = await Auction.create({ tournamentId: req.params.id, ...b });
  await Team.updateMany({ tournamentId: req.params.id }, { $set: { purse: a.config!.initialPurse } });
  res.status(201).json({ data: a });
}));

/** Save with Mongoose's version check: if another request changed the pool meanwhile the save fails instead of overwriting it. */
async function saveGuarded(doc: any, message: string) {
  try { await doc.save(); } catch (e: any) {
    if (e?.name === 'VersionError') throw new HttpError(409, 'CONFLICT', message);
    throw e;
  }
}

/** When the current round for this player opened; a re-auctioned player must not show last round's bids. */
const openedAt = (a: any, playerId: unknown): Date =>
  [...(a.selectionHistory ?? [])].reverse().find((s: any) => String(s.playerId) === String(playerId))?.at ?? new Date(0);

const nameMap = async (ids: unknown[]) => {
  const players: any[] = await Player.find({ _id: { $in: ids } }).select('fullName').lean();
  return new Map(players.map((p) => [String(p._id), p.fullName as string]));
};

// Cheap change detector: clients reload the full room only when this differs. Covers missed socket events and hosts without sockets.
auctions.get('/auctions/:id/version', requireAuth, wrap(async (req, res) => {
  const a: any = await loadViewableAuction(req.user, String(req.params.id), 'status scheduledAt currentLot updatedAt');
  const [teams, bid]: any[] = await Promise.all([
    Team.find({ tournamentId: a.tournamentId }).select('name captainUserId squad purse cardTheme').sort({ _id: 1 }).lean(),
    Bid.findOne({ auctionId: a._id }).sort({ createdAt: -1 }).select('_id').lean(),
  ]);
  const state = JSON.stringify([a.status, a.scheduledAt, a.updatedAt, a.currentLot, teams, bid?._id]);
  res.json({ data: { version: crypto.createHash('sha1').update(state).digest('base64url') } });
}));

// Everything a participant needs to follow the auction room, in one read.
auctions.get('/auctions/:id', requireAuth, wrap(async (req, res) => {
  const a: any = await loadViewableAuction(req.user, String(req.params.id));
  const [tour, teams]: any[] = await Promise.all([Tournament.findById(a.tournamentId).select('organizerUserId name'), Team.find({ tournamentId: a.tournamentId })]);
  const isOrganizer = req.user!.platformRole === 'admin' || String(tour.organizerUserId) === req.user!.id;
  const myTeam = teams.find((t: any) => String(t.captainUserId) === req.user!.id);
  const showPurse = isOrganizer || !!myTeam;
  const teamName = new Map(teams.map((t: any) => [String(t._id), t.name]));
  const lotId = a.currentLot?.playerId;
  const names = await nameMap([...a.pool.map((p: any) => p.playerId), ...teams.flatMap((t: any) => t.squad), ...(lotId ? [lotId] : [])]);
  const poolById = new Map(a.pool.map((p: any) => [String(p.playerId), p]));
  const photoIds = new Set((await PlayerPhoto.find({ playerId: { $in: a.pool.map((p: any) => p.playerId) } }).select('playerId').lean()).map((x: any) => String(x.playerId)));

  const resolved = a.pool.filter((p: any) => p.state === 'sold' || p.state === 'unsold').sort((x: any, y: any) => +new Date(y.resolvedAt ?? 0) - +new Date(x.resolvedAt ?? 0)).slice(0, 40);
  const progress: Record<string, { total: number; sold: number; unsold: number; pending: number }> = {};
  for (const c of CATEGORY_ORDER) { const items = a.pool.filter((p: any) => p.category === c); progress[c] = { total: items.length, sold: items.filter((p: any) => p.state === 'sold').length, unsold: items.filter((p: any) => p.state === 'unsold').length, pending: items.filter((p: any) => p.state === 'pending').length }; }
  let lot: any = null;
  let bids: any[] = [];
  const teamState: Record<string, string> = {};
  if (lotId) {
    const ev = evaluateLot(a, teams);
    const [history, bidRows, tourLeague]: any[] = await Promise.all([
      playerHistoryByName([lotId]),
      // Only this round's bids, ordered by amount (strictly increasing within a lot), so everyone sees the same order.
      Bid.find({ auctionId: a._id, playerId: lotId, createdAt: { $gte: openedAt(a, lotId) } }).sort({ amount: -1 }).limit(200).lean(),
      Tournament.findById(a.tournamentId).select('leagueId').lean(),
    ]);
    const pastRows = visibleRows(history.get(String(lotId)) ?? [], tourLeague?.leagueId, a.tournamentId);
    const captainOf = await captainNames(pastRows);
    const historicalStats = pastRows.map((r: any) => seasonRow(r, captainOf));
    const career = pastRows.length ? summarizeCareer(pastRows) : null;
    bids = bidRows.map((b: any) => ({ teamId: String(b.teamId), teamName: teamName.get(String(b.teamId)), amount: b.amount, at: b.createdAt }));
    lot = { playerId: String(lotId), name: names.get(String(lotId)), age: ev.item.age, category: ev.item.category, basePrice: ev.item.basePrice, historicalStats, career, highBid: a.currentLot.highBid ?? 0, leaderTeamId: ev.leader, leaderName: ev.leader ? teamName.get(ev.leader) : null, nextBid: ev.next, bidVersion: a.currentLot.bidVersion };
    for (const t of ev.participants) {
      const id = String(t._id);
      teamState[id] = id === ev.leader ? 'leading' : ev.backed.has(id) ? 'backed_off' : ev.waiting.some((w: any) => String(w._id) === id) ? 'deciding' : 'cannot_bid';
    }
  }

  const sold = a.pool.filter((p: any) => p.state === 'sold');
  const top = sold.reduce((m: any, p: any) => (!m || p.soldPrice > m.soldPrice ? p : m), null);
  const spentBy = new Map<string, number>();
  for (const p of sold) spentBy.set(String(p.soldTeamId), (spentBy.get(String(p.soldTeamId)) ?? 0) + p.soldPrice);

  res.json({ data: {
    id: a.id, tournamentId: String(a.tournamentId), tournamentName: tour.name, name: a.name, status: a.status, scheduledAt: a.scheduledAt,
    config: { increment: a.config.increment, baseBids: a.config.baseBids, maxSquad: a.config.maxSquad, minSquad: a.config.minSquad, initialPurse: a.config.initialPurse },
    isOrganizer, myTeamId: myTeam ? String(myTeam._id) : null,
    activeCategory: activeCategory(a.pool), progress, lot, bids,
    stats: {
      sold: sold.length, unsold: a.pool.filter((p: any) => p.state === 'unsold').length, pending: a.pool.filter((p: any) => p.state === 'pending').length, withdrawn: a.pool.filter((p: any) => p.state === 'withdrawn').length,
      totalSpent: sold.reduce((n: number, p: any) => n + p.soldPrice, 0),
      averagePrice: sold.length ? Math.round(sold.reduce((n: number, p: any) => n + p.soldPrice, 0) / sold.length) : 0,
      topSale: top ? { name: names.get(String(top.playerId)), price: top.soldPrice, teamName: teamName.get(String(top.soldTeamId)) } : null,
    },
    teams: teams.map((t: any) => ({ id: String(t._id), name: t.name, hasCaptain: !!t.captainUserId, squadCount: t.squad.length, purse: showPurse ? t.purse : null, spent: spentBy.get(String(t._id)) ?? 0, state: teamState[String(t._id)] ?? null, cardTheme: t.cardTheme ?? null })),
    // The squad table: who each team holds, with the price paid for auction buys.
    squads: teams.map((t: any) => ({
      teamId: String(t._id), name: t.name, captain: !!t.captainUserId,
      players: t.squad.map((pid: any) => {
        const item: any = poolById.get(String(pid));
        const bought = item?.state === 'sold' && String(item.soldTeamId) === String(t._id);
        return { playerId: String(pid), name: names.get(String(pid)) ?? 'Unknown', price: bought ? item.soldPrice : null, category: bought ? item.category : null };
      }),
    })),
    // The player table: every player in the sheet and where they stand.
    pool: a.pool.map((p: any) => ({
      playerId: String(p.playerId), name: names.get(String(p.playerId)) ?? 'Unknown', age: p.age, category: p.category, state: p.state, basePrice: p.basePrice,
      teamId: p.soldTeamId ? String(p.soldTeamId) : null, teamName: p.soldTeamId ? teamName.get(String(p.soldTeamId)) : null, price: p.soldPrice ?? null,
      onBlock: !!lotId && String(lotId) === String(p.playerId),
      hasPhoto: photoIds.has(String(p.playerId)),
    })),
    results: resolved.map((p: any) => ({ playerId: String(p.playerId), name: names.get(String(p.playerId)), age: p.age, category: p.category, outcome: p.state, teamName: p.soldTeamId ? teamName.get(String(p.soldTeamId)) : null, price: p.soldPrice ?? null })),
  } });
}));

/**
 * Everything one player card needs: identity, auction status, photo and career numbers. Same visibility as the auction room.
 * Photos are returned inline as a small data URL, so the browser can draw the card on a canvas (and share it) without a second request.
 */
auctions.get('/auctions/:id/cards/:playerId', requireAuth, wrap(async (req, res) => {
  const a: any = await loadViewableAuction(req.user, String(req.params.id));
  const playerId = validate(oid, req.params.playerId);
  const item: any = a.pool.find((p: any) => String(p.playerId) === playerId);
  if (!item) throw new HttpError(404, 'NOT_FOUND', 'Player is not in this auction');
  const [player, photo, tour, history, team]: any[] = await Promise.all([
    Player.findById(playerId).select('fullName role').lean(),
    PlayerPhoto.findOne({ playerId }).select('data').lean(),
    Tournament.findById(a.tournamentId).select('name leagueId').lean(),
    playerHistoryByName([playerId]),
    item.soldTeamId ? Team.findById(item.soldTeamId).select('name cardTheme').lean() : null,
  ]);
  const rows = visibleRows(history.get(playerId) ?? [], tour?.leagueId, a.tournamentId);
  const career = rows.length ? summarizeCareer(rows) : null;
  res.set('Cache-Control', 'private, no-cache');
  res.json({ data: {
    playerId, name: player?.fullName ?? 'Unknown', role: player?.role ?? null, age: item.age, category: item.category, basePrice: item.basePrice,
    state: item.state, teamName: team?.name ?? null, teamTheme: team?.cardTheme ?? null, price: item.soldPrice ?? null, tournamentName: tour?.name ?? '',
    photo: photo?.data ?? null, career, lastTeam: rows[0]?.teamId?.name ?? null,
  } });
}));

// A captain picks the look of their team's cards; no two teams in a tournament may share one. A bought player's card takes this look.
auctions.put('/auctions/:id/teams/:teamId/card-theme', requireAuth, wrap(async (req, res) => {
  const a: any = await loadViewableAuction(req.user, String(req.params.id), 'name');
  const teamId = validate(oid, req.params.teamId);
  const { theme } = validate(z.object({ theme: z.enum(CARD_THEME_KEYS).nullable() }), req.body);
  const team: any = await Team.findOne({ _id: teamId, tournamentId: a.tournamentId }).select('captainUserId');
  if (!team) throw new HttpError(404, 'NOT_FOUND', 'Team not found');
  const isCaptain = !!team.captainUserId && String(team.captainUserId) === req.user!.id;
  if (!isCaptain && !(await isOrganizer(req.user!, String(a.tournamentId)))) throw new HttpError(403, 'FORBIDDEN', 'Only this team\u2019s captain or the organizer can choose its card');
  if (theme) {
    const taken: any = await Team.findOne({ tournamentId: a.tournamentId, cardTheme: theme, _id: { $ne: teamId } }).select('name');
    if (taken) throw new HttpError(409, 'THEME_TAKEN', `${taken.name} already has that card. Pick another.`);
  }
  try {
    await Team.updateOne({ _id: teamId }, theme ? { $set: { cardTheme: theme } } : { $unset: { cardTheme: 1 } });
  } catch (e: any) {
    if (e?.code === 11000) throw new HttpError(409, 'THEME_TAKEN', 'Another team just took that card. Pick another.'); // two captains picking at once
    throw e;
  }
  emitAuction(String(a._id), { type: 'team.card', teamId, theme });
  res.json({ data: { teamId, theme } });
}));

const photoBody = z.object({ data: z.string().max(150_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/, 'Photo must be a JPEG') });

// Organizer only: attach (or replace) the picture shown on a player's card.
auctions.put('/auctions/:id/players/:playerId/photo', requireAuth, wrap(async (req, res) => {
  const a: any = await Auction.findById(req.params.id).select('tournamentId pool.playerId');
  if (!a) throw new HttpError(404, 'NOT_FOUND', 'Auction not found');
  await assertOrganizer(req.user!, String(a.tournamentId));
  const playerId = validate(oid, req.params.playerId);
  if (!a.pool.some((p: any) => String(p.playerId) === playerId)) throw new HttpError(404, 'NOT_FOUND', 'Player is not in this auction');
  const { data } = validate(photoBody, req.body);
  await PlayerPhoto.findOneAndUpdate({ playerId }, { $set: { data, uploadedBy: req.user!.id } }, { upsert: true });
  res.json({ data: { ok: true } });
}));

auctions.delete('/auctions/:id/players/:playerId/photo', requireAuth, wrap(async (req, res) => {
  const a: any = await Auction.findById(req.params.id).select('tournamentId pool.playerId');
  if (!a) throw new HttpError(404, 'NOT_FOUND', 'Auction not found');
  await assertOrganizer(req.user!, String(a.tournamentId));
  const playerId = validate(oid, req.params.playerId);
  if (!a.pool.some((p: any) => String(p.playerId) === playerId)) throw new HttpError(404, 'NOT_FOUND', 'Player is not in this auction');
  await PlayerPhoto.deleteOne({ playerId });
  res.json({ data: { ok: true } });
}));

/**
 * Read-only feed for a live-stream overlay (OBS browser source). It cannot sign in, so it only serves auctions of
 * public tournaments, and it leaves out everything private: purses, who may bid, who backed off.
 */
auctions.get('/overlay/auctions/:id', wrap(async (req, res) => {
  const a: any = await Auction.findById(req.params.id);
  const tour: any = a && (await Tournament.findById(a.tournamentId).select('name leagueId seasonNo visibility status'));
  if (!a || !tour || !isPublic(tour)) throw new HttpError(404, 'NOT_FOUND', 'Auction not found');
  const teams: any[] = await Team.find({ tournamentId: a.tournamentId }).select('name shortName squad captainUserId purse').lean();
  const teamName = new Map<string, string>(teams.map((t) => [String(t._id), t.name]));
  const lotId = a.currentLot?.playerId;
  const resolved = a.pool.filter((p: any) => p.state === 'sold' || p.state === 'unsold').sort((x: any, y: any) => +new Date(y.resolvedAt ?? 0) - +new Date(x.resolvedAt ?? 0));
  const sold = a.pool.filter((p: any) => p.state === 'sold');
  const top = sold.reduce((m: any, p: any) => (!m || p.soldPrice > m.soldPrice ? p : m), null);
  const names = await nameMap([...(lotId ? [lotId] : []), ...resolved.slice(0, 5).map((p: any) => p.playerId), ...(top ? [top.playerId] : [])]);
  let lot: any = null;
  let bids: any[] = [];
  if (lotId) {
    const ev = evaluateLot(a, await Team.find({ tournamentId: a.tournamentId }));
    const [history, bidRows]: any[] = await Promise.all([playerHistoryByName([lotId]), Bid.find({ auctionId: a._id, playerId: lotId, createdAt: { $gte: openedAt(a, lotId) } }).sort({ amount: -1 }).limit(5).lean()]);
    const rows = visibleRows(history.get(String(lotId)) ?? [], tour.leagueId, a.tournamentId);
    const career = rows.length ? summarizeCareer(rows) : null;
    const captainOf = await captainNames(rows);
    lot = {
      name: names.get(String(lotId)), age: ev.item.age, category: ev.item.category, basePrice: ev.item.basePrice,
      highBid: a.currentLot.highBid ?? 0, leaderName: ev.leader ? teamName.get(ev.leader) : null, nextBid: ev.next,
      career, last: rows[0] ? { tournamentName: rows[0].tournamentId?.name, team: rows[0].teamId?.name, captain: captainOf(rows[0].teamId), runs: rows[0].runs, wickets: rows[0].wickets, strikeRate: rows[0].strikeRate, economy: rows[0].economy, champion: !!rows[0].champion } : null,
    };
    bids = bidRows.map((b: any) => ({ teamName: teamName.get(String(b.teamId)), amount: b.amount }));
  }
  res.set('Cache-Control', 'no-store');
  res.json({ data: {
    tournamentName: tour.name, seasonNo: tour.seasonNo ?? null, status: a.status, lot, bids,
    lastResults: resolved.slice(0, 5).map((p: any) => ({ name: names.get(String(p.playerId)), outcome: p.state, teamName: p.soldTeamId ? teamName.get(String(p.soldTeamId)) : null, price: p.soldPrice ?? null })),
    stats: { sold: sold.length, unsold: a.pool.filter((p: any) => p.state === 'unsold').length, pending: a.pool.filter((p: any) => p.state === 'pending').length, topSale: top ? { name: names.get(String(top.playerId)), price: top.soldPrice, teamName: teamName.get(String(top.soldTeamId)) } : null },
    teams: teams.map((t) => ({ name: t.name, shortName: t.shortName, squadCount: t.squad.length, maxSquad: a.config.maxSquad })),
  } });
}));

/** CSV of the full player table, organizer only. Cells that could be read as formulas are neutralised. */
auctions.get('/auctions/:id/export.csv', requireAuth, wrap(async (req, res) => {
  const a: any = await Auction.findById(req.params.id);
  if (!a) throw new HttpError(404, 'NOT_FOUND', 'Auction not found');
  await assertOrganizer(req.user!, String(a.tournamentId));
  const [teams, names]: any[] = await Promise.all([Team.find({ tournamentId: a.tournamentId }).select('name').lean(), nameMap(a.pool.map((p: any) => p.playerId))]);
  const teamName = new Map(teams.map((t: any) => [String(t._id), t.name]));
  const cell = (v: unknown) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [['Player', 'Age', 'Category', 'Base bid', 'Status', 'Team', 'Price'].join(',')];
  const order = [...a.pool].sort((x: any, y: any) => CATEGORY_ORDER.indexOf(x.category) - CATEGORY_ORDER.indexOf(y.category));
  for (const p of order) lines.push([names.get(String(p.playerId)), p.age, p.category, p.basePrice, p.state, p.soldTeamId ? teamName.get(String(p.soldTeamId)) : '', p.soldPrice ?? ''].map(cell).join(','));
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="auction-${a.id}.csv"` });
  res.send('﻿' + lines.join('\r\n') + '\r\n');
}));

// Draw the next player: random, but only from the first category that still has pending players.
auctions.post('/auctions/:id/next', requireAuth, wrap(async (req, res) => {
  const a: any = await Auction.findById(req.params.id);
  if (!a) throw new HttpError(404, 'NOT_FOUND', 'Auction not found');
  await assertOrganizer(req.user!, String(a.tournamentId));
  if (a.status === 'paused') throw new HttpError(409, 'PAUSED', 'The auction is paused. Resume it to draw the next player.');
  if (a.status !== 'live') throw new HttpError(409, 'NOT_LIVE', 'The auction has not started yet');
  if (a.currentLot?.playerId) throw new HttpError(409, 'LOT_ACTIVE', 'Resolve the current lot first');
  const cat = activeCategory(a.pool);
  if (!cat) throw new HttpError(409, 'POOL_EMPTY', 'No eligible players remain');
  const eligible = a.pool.filter((p: any) => p.category === cat && p.state === 'pending');
  const pick = eligible[crypto.randomInt(eligible.length)];
  // Compare-and-set so a double click cannot open two lots.
  const opened = await Auction.findOneAndUpdate(
    { _id: a.id, status: 'live', 'currentLot.playerId': { $exists: false } },
    { $set: { currentLot: { playerId: pick.playerId, highBid: 0, bidVersion: 0, backedOff: [] } }, $push: { selectionHistory: { playerId: pick.playerId, at: new Date() } } },
    { new: true },
  );
  if (!opened) throw new HttpError(409, 'LOT_ACTIVE', 'Resolve the current lot first');
  emitAuction(a.id, { type: 'lot.started', playerId: pick.playerId, category: cat, basePrice: pick.basePrice });
  const autoSettled = await settleLot(a.id, true); // if no captain can afford the base bid, close cleanly instead of stalling
  res.json({ data: { playerId: pick.playerId, category: cat, basePrice: pick.basePrice, autoUnsold: !!autoSettled } });
}));

// A bid is always the next step: the category base price first, then +increment. Captains never type an amount.
auctions.post('/auctions/:id/bids', requireAuth, wrap(async (req, res) => {
  const { amount, playerId } = validate(z.object({ amount: z.number().positive().optional(), playerId: oid.optional() }), req.body ?? {});
  const a: any = await Auction.findById(req.params.id);
  if (!a || a.status !== 'live' || !a.currentLot?.playerId) throw new HttpError(409, 'NOT_LIVE', a?.status === 'paused' ? 'The auction is paused' : 'No live lot');
  const teams: any[] = await Team.find({ tournamentId: a.tournamentId });
  const team = teams.find((t) => String(t.captainUserId) === req.user!.id); // captains bid only for their own team
  if (!team) throw new HttpError(403, 'FORBIDDEN', 'Only a team captain can bid');
  // A click made for the previous player must never land on the next one.
  if (playerId && playerId !== String(a.currentLot.playerId)) throw new HttpError(409, 'LOT_CHANGED', 'That player is no longer on the block');
  const cfg = a.config;
  const ev = evaluateLot(a, teams);
  const cur: number = a.currentLot.highBid ?? 0;
  if (ev.backed.has(String(team._id))) throw new HttpError(422, 'BACKED_OFF', 'You backed off from this player');
  if (ev.leader === String(team._id)) throw new HttpError(422, 'ALREADY_LEADING', 'You already lead this lot');
  if (amount !== undefined && amount !== ev.next) throw new HttpError(422, 'BAD_AMOUNT', `The next bid is ${ev.next}`);
  if (ev.next > maxAllowedBid(team, cfg)) throw new HttpError(422, 'INSUFFICIENT_PURSE', team.purse < ev.next ? 'Not enough purse' : 'Must keep enough purse to complete the minimum squad');
  if (team.squad.length >= cfg.maxSquad) throw new HttpError(422, 'SQUAD_FULL', 'Squad is full');
  // Compare-and-set on the observed high bid; a captain who backed off can never win this write.
  const won = await Auction.findOneAndUpdate(
    { _id: a.id, status: 'live', 'currentLot.playerId': a.currentLot.playerId, 'currentLot.highBid': cur, 'currentLot.backedOff': { $ne: team._id } },
    { $set: { 'currentLot.highBid': ev.next, 'currentLot.highTeamId': team._id }, $inc: { 'currentLot.bidVersion': 1 } },
    { new: true },
  );
  if (!won) throw new HttpError(409, 'OUTBID', 'Another bid landed first, try again');
  await Bid.create({ auctionId: a.id, playerId: a.currentLot.playerId, teamId: team._id, amount: ev.next, userId: req.user!.id });
  emitAuction(a.id, { type: 'bid.placed', teamId: String(team._id), amount: ev.next, bidVersion: won.currentLot!.bidVersion });
  const settled = await settleLot(a.id, true); // others may no longer be able to afford the next step
  res.status(201).json({ data: { highBid: ev.next, teamId: String(team._id), sold: !!settled } });
}));

// "Back off": this captain is out of the current lot. When every other captain is out, the leader wins it.
auctions.post('/auctions/:id/back-off', requireAuth, wrap(async (req, res) => {
  const a: any = await Auction.findById(req.params.id);
  if (!a || a.status !== 'live' || !a.currentLot?.playerId) throw new HttpError(409, 'NOT_LIVE', a?.status === 'paused' ? 'The auction is paused' : 'No live lot');
  const team: any = await Team.findOne({ tournamentId: a.tournamentId, captainUserId: req.user!.id });
  if (!team) throw new HttpError(403, 'FORBIDDEN', 'Only a team captain can back off');
  if (String(a.currentLot.highTeamId) === String(team._id)) throw new HttpError(422, 'LEADING', 'You are the highest bidder, you cannot back off');
  const updated = await Auction.findOneAndUpdate(
    { _id: a.id, status: 'live', 'currentLot.playerId': a.currentLot.playerId, 'currentLot.highTeamId': { $ne: team._id } },
    { $addToSet: { 'currentLot.backedOff': team._id } },
    { new: true },
  );
  if (!updated) throw new HttpError(409, 'LOT_CHANGED', 'The lot changed, please check the screen');
  emitAuction(a.id, { type: 'captain.backed_off', teamId: String(team._id) });
  const settled = await settleLot(a.id, true);
  res.json({ data: { backedOff: true, settled: settled ? { outcome: settled.outcome, teamId: settled.teamId, amount: settled.amount } : null } });
}));

// Organizer action: assign the player to the current highest bidder now, without waiting for the other captains.
// (The lot also settles on its own as soon as every other captain has backed off.) There is no way to close a lot
// without a winner: a lot with no bids resolves as unsold only when every captain backs off.
auctions.post('/auctions/:id/assign-lot', requireAuth, wrap(async (req, res) => {
  const a: any = await Auction.findById(req.params.id);
  if (!a?.currentLot?.playerId) throw new HttpError(409, 'NO_LOT', 'No active lot');
  await assertOrganizer(req.user!, String(a.tournamentId));
  if (!a.currentLot.highTeamId || !a.currentLot.highBid) throw new HttpError(409, 'NO_BIDS', 'There is no highest bidder yet');
  const r = await settleLot(a.id, false);
  if (!r) throw new HttpError(409, 'NO_LOT', 'No active lot');
  res.json({ data: { outcome: r.outcome, playerId: r.playerId, teamId: r.teamId, amount: r.amount } });
}));

// Organizer action: pass on the player. Any bids are discarded. The player is put back in the pool once,
// when every other player in their set has been resolved.
auctions.post('/auctions/:id/unsold-lot', requireAuth, wrap(async (req, res) => {
  const a: any = await Auction.findById(req.params.id);
  if (!a?.currentLot?.playerId) throw new HttpError(409, 'NO_LOT', 'No active lot');
  await assertOrganizer(req.user!, String(a.tournamentId));
  const r = await settleLot(a.id, false, true);
  if (!r) throw new HttpError(409, 'NO_LOT', 'No active lot');
  res.json({ data: { outcome: r.outcome, playerId: r.playerId } });
}));

// ---- organizer controls: pause / resume / re-auction unsold / withdraw
auctions.post('/auctions/:id/pause', requireAuth, wrap(async (req, res) => {
  const a: any = await Auction.findById(req.params.id).select('tournamentId');
  if (!a) throw new HttpError(404, 'NOT_FOUND', 'Auction not found');
  await assertOrganizer(req.user!, String(a.tournamentId));
  const r = await Auction.updateOne({ _id: a._id, status: 'live' }, { $set: { status: 'paused' } });
  if (!r.modifiedCount) throw new HttpError(409, 'NOT_LIVE', 'Only a live auction can be paused');
  emitAuction(a.id, { type: 'auction.paused' });
  res.json({ data: { status: 'paused' } });
}));

auctions.post('/auctions/:id/resume', requireAuth, wrap(async (req, res) => {
  const a: any = await Auction.findById(req.params.id).select('tournamentId');
  if (!a) throw new HttpError(404, 'NOT_FOUND', 'Auction not found');
  await assertOrganizer(req.user!, String(a.tournamentId));
  const r = await Auction.updateOne({ _id: a._id, status: 'paused' }, { $set: { status: 'live' } });
  if (!r.modifiedCount) throw new HttpError(409, 'NOT_PAUSED', 'The auction is not paused');
  emitAuction(a.id, { type: 'auction.resumed' });
  res.json({ data: { status: 'live' } });
}));

/** Put every unsold player back in the pool (they are drawn again in category order). Reopens a completed auction. */
auctions.post('/auctions/:id/reauction-unsold', requireAuth, wrap(async (req, res) => {
  const a: any = await Auction.findById(req.params.id);
  if (!a) throw new HttpError(404, 'NOT_FOUND', 'Auction not found');
  await assertOrganizer(req.user!, String(a.tournamentId));
  if (!['live', 'paused', 'completed'].includes(a.status)) throw new HttpError(409, 'NOT_STARTED', 'The auction has not started');
  if (a.currentLot?.playerId) throw new HttpError(409, 'LOT_ACTIVE', 'Resolve the current lot first');
  const unsold = a.pool.filter((p: any) => p.state === 'unsold');
  if (!unsold.length) throw new HttpError(409, 'NOTHING_UNSOLD', 'There are no unsold players');
  for (const p of unsold) { p.state = 'pending'; p.soldTeamId = undefined; p.soldPrice = undefined; p.resolvedAt = undefined; }
  if (a.status === 'completed') a.status = 'live';
  await saveGuarded(a, 'Resolve the current lot first');
  await AuditLog.create({ actorId: req.user!.id, action: 'auction.reauction_unsold', entity: 'Auction', entityId: a.id, after: { players: unsold.length } });
  emitAuction(a.id, { type: 'auction.reopened', players: unsold.length });
  res.json({ data: { requeued: unsold.length } });
}));

/** Remove a pending player from the pool (injury, no-show). */
auctions.post('/auctions/:id/withdraw', requireAuth, wrap(async (req, res) => {
  const a: any = await Auction.findById(req.params.id).select('tournamentId');
  if (!a) throw new HttpError(404, 'NOT_FOUND', 'Auction not found');
  await assertOrganizer(req.user!, String(a.tournamentId));
  const { playerId } = validate(z.object({ playerId: oid }), req.body);
  const doc: any = await Auction.findById(a._id);
  const item = doc.pool.find((p: any) => String(p.playerId) === playerId && p.state === 'pending');
  if (!item || String(doc.currentLot?.playerId) === playerId) throw new HttpError(409, 'NOT_WITHDRAWABLE', 'Only a pending player who is not on the block can be withdrawn');
  item.state = 'withdrawn';
  returnUnsold(doc.pool, item.category); // withdrawing the last pending player of a set also releases its unsold players
  if (doc.status === 'live' && !doc.currentLot?.playerId && !doc.pool.some((p: any) => p.state === 'pending')) doc.status = 'completed';
  await saveGuarded(doc, 'The auction changed, please try again');
  await AuditLog.create({ actorId: req.user!.id, action: 'auction.withdraw', entity: 'Auction', entityId: a.id, after: { playerId } });
  emitAuction(a.id, { type: 'player.withdrawn', playerId });
  res.json({ data: { ok: true } });
}));
