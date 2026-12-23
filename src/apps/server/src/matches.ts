import { Router } from 'express';
import { z } from 'zod';
import { applyDelivery, endInnings, InningsState, retireBatter, selectNewBatter, selectNewBowler, startInnings } from '@cricketos/scoring-engine';
import { assertOrganizer, assertScorer, canScoreMatch, isOrganizer, optionalAuth, requireAuth, sha } from './auth.js';
import { loadViewableMatch } from './access.js';
import { HttpError, objectIdParam, validate, wrap } from './http.js';
import { AuditLog, BallEventModel, Innings, Match, Player, Team, Tournament, User } from './models.js';
import { emitHome, emitMatch } from './realtime.js';
import { baseRules, buildMatchView, commitMatchChange, inningsRules, liveSummary, loadEntries, playerNames, publicState, refreshComputed, replay } from './matchService.js';
import { isPublic } from './access.js';

export const matches = Router();
matches.param('id', objectIdParam);
matches.param('no', (req, _res, next, v) => (/^[12]$/.test(v) ? next() : next(new HttpError(404, 'NOT_FOUND', 'Innings not found'))));

const oid = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const OVER = ['completed', 'abandoned', 'cancelled'];
const notStarted = (status: string) => ['draft', 'scheduled', 'ready', 'postponed'].includes(status);

// ---------------------------------------------------------------- fixtures
const fixtureBody = z.object({
  teamA: oid, teamB: oid,
  scheduledAt: z.coerce.date(),
  ground: z.string().trim().max(120).optional(),
  overs: z.number().int().min(1).max(100).optional(),
  playersPerSide: z.number().int().min(2).max(11).optional(),
}).refine((v) => v.teamA !== v.teamB, { message: 'Teams must differ', path: ['teamB'] });

matches.post('/tournaments/:id/matches', requireAuth, wrap(async (req, res) => {
  const tid = String(req.params.id);
  await assertOrganizer(req.user!, tid);
  const b = validate(fixtureBody, req.body);
  const tour: any = await Tournament.findById(tid).select('oversPerInnings status ground');
  if (tour.status === 'completed') throw new HttpError(409, 'TOURNAMENT_COMPLETED', 'This tournament is completed');
  const count = await Team.countDocuments({ _id: { $in: [b.teamA, b.teamB] }, tournamentId: tid });
  if (count !== 2) throw new HttpError(400, 'BAD_TEAMS', 'Both teams must belong to this tournament');
  const clash = await Match.findOne({
    tournamentId: tid, scheduledAt: b.scheduledAt, status: { $nin: ['cancelled', 'completed', 'abandoned'] },
    $or: [{ teamA: { $in: [b.teamA, b.teamB] } }, { teamB: { $in: [b.teamA, b.teamB] } }],
  });
  if (clash) throw new HttpError(409, 'SCHEDULE_CONFLICT', 'A team is already scheduled at this time');
  const fixtureKey = sha(`${tid}|${[b.teamA, b.teamB].sort().join('|')}|${b.scheduledAt.toISOString()}`);
  // Match overs default to the tournament setting; an explicit value overrides it.
  const m = await Match.create({ ...b, ground: b.ground || tour.ground, overs: b.overs ?? tour.oversPerInnings ?? 20, tournamentId: tid, fixtureKey });
  emitHome('home:refresh');
  res.status(201).json({ data: m });
}));

matches.patch('/matches/:id', requireAuth, wrap(async (req, res) => {
  const m: any = await Match.findById(req.params.id);
  if (!m) throw new HttpError(404, 'NOT_FOUND', 'Match not found');
  await assertOrganizer(req.user!, String(m.tournamentId));
  const b = validate(z.object({
    scheduledAt: z.coerce.date().optional(),
    ground: z.string().trim().max(120).optional(),
    overs: z.number().int().min(1).max(100).optional(),
    playersPerSide: z.number().int().min(2).max(11).nullable().optional(),
  }), req.body);
  if (!notStarted(m.status)) {
    if (b.overs !== undefined || b.playersPerSide !== undefined) throw new HttpError(409, 'ALREADY_STARTED', 'Overs and team size cannot change once the match has started');
    if (OVER.includes(m.status)) throw new HttpError(409, 'MATCH_OVER', 'This match is over');
  }
  if (b.scheduledAt) {
    const clash = await Match.findOne({
      _id: { $ne: m._id },
      tournamentId: m.tournamentId,
      scheduledAt: b.scheduledAt,
      status: { $nin: ['cancelled', 'completed', 'abandoned'] },
      $or: [{ teamA: { $in: [m.teamA, m.teamB] } }, { teamB: { $in: [m.teamA, m.teamB] } }],
    });
    if (clash) throw new HttpError(409, 'SCHEDULE_CONFLICT', 'A team is already scheduled at this time');
    m.scheduledAt = b.scheduledAt;
    if (m.status === 'postponed') m.status = m.toss?.winner ? 'ready' : 'scheduled';
    m.fixtureKey = sha(`${m.tournamentId}|${[String(m.teamA), String(m.teamB)].sort().join('|')}|${b.scheduledAt.toISOString()}`);
  }
  if (b.ground !== undefined) m.ground = b.ground;
  if (b.overs !== undefined) m.overs = b.overs;
  if (b.playersPerSide !== undefined) m.playersPerSide = b.playersPerSide ?? undefined;
  m.version += 1;
  await m.save();
  emitHome('home:refresh');
  res.json({ data: m });
}));

/** Cancelling removes a fixture that has not started; a started match can only be abandoned. */
matches.delete('/matches/:id', requireAuth, wrap(async (req, res) => {
  const m: any = await Match.findById(req.params.id);
  if (!m) throw new HttpError(404, 'NOT_FOUND', 'Match not found');
  await assertOrganizer(req.user!, String(m.tournamentId));
  if (!notStarted(m.status) || (await Innings.exists({ matchId: m._id }))) throw new HttpError(409, 'ALREADY_STARTED', 'A match that has started cannot be cancelled. Abandon it instead.');
  m.status = 'cancelled';
  m.version += 1;
  await m.save();
  await AuditLog.create({ actorId: req.user!.id, action: 'match.cancel', entity: 'Match', entityId: m.id });
  emitHome('home:refresh');
  res.status(204).end();
}));

matches.post('/matches/:id/abandon', requireAuth, wrap(async (req, res) => {
  const m: any = await Match.findById(req.params.id);
  if (!m) throw new HttpError(404, 'NOT_FOUND', 'Match not found');
  await assertOrganizer(req.user!, String(m.tournamentId));
  const b = validate(z.object({ reason: z.string().trim().min(3).max(200), kind: z.enum(['abandoned', 'postponed']).default('abandoned') }), req.body);
  if (['completed', 'cancelled'].includes(m.status)) throw new HttpError(409, 'MATCH_OVER', 'This match is already over');
  if (b.kind === 'postponed' && !notStarted(m.status)) throw new HttpError(409, 'ALREADY_STARTED', 'A started match cannot be postponed');
  m.status = b.kind;
  m.result = { reason: b.reason, text: b.kind === 'abandoned' ? `Match abandoned: ${b.reason}` : `Postponed: ${b.reason}` } as any;
  m.version += 1;
  await m.save();
  await AuditLog.create({ actorId: req.user!.id, action: `match.${b.kind}`, entity: 'Match', entityId: m.id, reason: b.reason });
  emitMatch(m.id, { type: `match.${b.kind}`, version: m.version });
  emitHome('home:refresh');
  res.json({ data: m });
}));

// ---------------------------------------------------------------- scorers
matches.get('/matches/:id/scorers', requireAuth, wrap(async (req, res) => {
  const m: any = await Match.findById(req.params.id).select('tournamentId scorers');
  if (!m) throw new HttpError(404, 'NOT_FOUND', 'Match not found');
  await assertOrganizer(req.user!, String(m.tournamentId));
  const users: any[] = await User.find({ _id: { $in: m.scorers } }).select('name email');
  res.json({ data: users.map((u) => ({ id: u.id, name: u.name, email: u.email })) });
}));

matches.post('/matches/:id/scorers', requireAuth, wrap(async (req, res) => {
  const m: any = await Match.findById(req.params.id).select('tournamentId scorers status');
  if (!m) throw new HttpError(404, 'NOT_FOUND', 'Match not found');
  await assertOrganizer(req.user!, String(m.tournamentId));
  const { email } = validate(z.object({ email: z.string().trim().email() }), req.body);
  const u: any = await User.findOne({ email: email.toLowerCase() }).select('name email');
  if (!u) throw new HttpError(404, 'NO_SUCH_USER', 'No CricketOS account uses that email. Ask them to register first.');
  await Match.updateOne({ _id: m._id }, { $addToSet: { scorers: u._id }, $inc: { version: 1 } });
  res.status(201).json({ data: { id: u.id, name: u.name, email: u.email } });
}));

matches.delete('/matches/:id/scorers/:userId', requireAuth, wrap(async (req, res) => {
  const m: any = await Match.findById(req.params.id).select('tournamentId');
  if (!m) throw new HttpError(404, 'NOT_FOUND', 'Match not found');
  await assertOrganizer(req.user!, String(m.tournamentId));
  await Match.updateOne({ _id: m._id }, { $pull: { scorers: req.params.userId }, $inc: { version: 1 } });
  res.status(204).end();
}));

// ---------------------------------------------------------------- read
matches.get('/matches/:id', optionalAuth, wrap(async (req, res) => {
  const { match } = await loadViewableMatch(req, String(req.params.id));
  res.json({ data: match });
}));

/** Public scorecard: every innings with batting/bowling cards, plus what the viewer may do. */
matches.get('/matches/:id/scorecard', optionalAuth, wrap(async (req, res) => {
  const { match, tournament } = await loadViewableMatch(req, String(req.params.id));
  const view = await buildMatchView(match, tournament);
  const [canScore, organizer] = await Promise.all([canScoreMatch(req.user, match), isOrganizer(req.user, String(tournament._id))]);
  res.set('Cache-Control', 'no-cache');
  res.json({ data: view, permissions: { canScore, isOrganizer: organizer } });
}));

/** Everything the scorer's screen needs: rosters and the raw ledger, so the browser can run the engine offline. */
matches.get('/matches/:id/scoring', requireAuth, wrap(async (req, res) => {
  const m = await assertScorer(req.user!, String(req.params.id));
  const tournament: any = await Tournament.findById(m.tournamentId).select('name format oversPerInnings freeHitOnNoBall');
  const teams: any[] = await Team.find({ _id: { $in: [m.teamA, m.teamB] } }).select('name shortName squad').lean();
  const inningsDocs: any[] = await Innings.find({ matchId: m._id }).sort({ inningsNo: 1 }).lean();
  const entries = await Promise.all(inningsDocs.map((i) => loadEntries(m._id, i.inningsNo)));
  const ids = new Set<string>();
  teams.forEach((t) => t.squad.forEach((p: any) => ids.add(String(p))));
  inningsDocs.forEach((i, n) => {
    Object.values(i.opening ?? {}).forEach((v) => typeof v === 'string' && ids.add(v));
    entries[n].forEach((e) => { const p = e.payload ?? {}; [p.playerId, p.bowlerId, e.computed?.wicket?.dismissedPlayerId, e.computed?.wicket?.fielderId].forEach((v) => v && ids.add(String(v))); });
  });
  const names = await playerNames(ids);
  const roles: any[] = await Player.find({ _id: { $in: [...ids] } }).select('role').lean();
  const roleOf = new Map(roles.map((p) => [String(p._id), p.role]));
  const byId = new Map(teams.map((t) => [String(t._id), t]));
  const team = (id: any) => {
    const t = byId.get(String(id))!;
    return { id: String(t._id), name: t.name, shortName: t.shortName, players: t.squad.map((p: any) => ({ id: String(p), name: names[String(p)] ?? 'Unknown', role: roleOf.get(String(p)) })) };
  };
  // Who bats first is decided by the toss, never chosen by the scorer.
  let next: null | { inningsNo: number; battingTeamId: string; bowlingTeamId: string } = null;
  if (m.toss?.winner && !OVER.includes(m.status)) {
    const tossWinnerBats = m.toss.decision === 'bat';
    const first = tossWinnerBats ? String(m.toss.winner) : String(m.toss.winner) === String(m.teamA) ? String(m.teamB) : String(m.teamA);
    const second = first === String(m.teamA) ? String(m.teamB) : String(m.teamA);
    const last = inningsDocs[inningsDocs.length - 1];
    if (!last) next = { inningsNo: 1, battingTeamId: first, bowlingTeamId: second };
    else if (last.inningsNo === 1 && last.state?.completed) next = { inningsNo: 2, battingTeamId: second, bowlingTeamId: first };
  }
  res.set('Cache-Control', 'no-store');
  res.json({
    data: {
      match: { id: m.id, version: m.version, status: m.status, overs: m.overs, playersPerSide: m.playersPerSide ?? null, toss: m.toss?.winner ? { winner: String(m.toss.winner), decision: m.toss.decision } : null, result: m.result?.text ? m.result : null, tournament: { id: String(m.tournamentId), name: tournament.name, format: tournament.format } },
      teams: { a: team(m.teamA), b: team(m.teamB) },
      innings: inningsDocs.map((i, n) => ({
        inningsNo: i.inningsNo, battingTeamId: String(i.battingTeam), bowlingTeamId: String(i.bowlingTeam), opening: i.opening,
        rules: inningsRules(i, tournament, m), entries: i.manual ? entries[n] : refreshComputed(i.opening, entries[n], inningsRules(i, tournament, m)),
      })),
      next,
    },
  });
}));

// ---------------------------------------------------------------- toss & innings
matches.post('/matches/:id/toss', requireAuth, wrap(async (req, res) => {
  const m = await assertScorer(req.user!, String(req.params.id));
  if (!notStarted(m.status)) throw new HttpError(409, 'ALREADY_STARTED', 'Match already started');
  const b = validate(z.object({ winner: oid, decision: z.enum(['bat', 'bowl']), coin: z.enum(['heads', 'tails']).optional() }), req.body);
  if (![String(m.teamA), String(m.teamB)].includes(b.winner)) throw new HttpError(400, 'BAD_TEAM', 'Toss winner must be one of the playing teams');
  const before = m.toss?.winner ? m.toss.toObject?.() ?? m.toss : null;
  m.toss = { ...b, recordedBy: req.user!.id as any, recordedAt: new Date() } as any;
  m.status = 'ready';
  m.version += 1;
  await m.save();
  if (before?.winner) await AuditLog.create({ actorId: req.user!.id, action: 'toss.change', entity: 'Match', entityId: m.id, before, after: m.toss });
  emitMatch(m.id, { type: 'toss.recorded', version: m.version });
  emitHome('home:refresh');
  res.json({ data: m });
}));

matches.post('/matches/:id/innings', requireAuth, wrap(async (req, res) => {
  const m = await assertScorer(req.user!, String(req.params.id));
  const b = validate(z.object({ inningsNo: z.number().int().min(1).max(2).optional(), striker: oid, nonStriker: oid, bowler: oid }), req.body);
  if (OVER.includes(m.status)) throw new HttpError(409, 'MATCH_OVER', 'This match is over');
  if (!m.toss?.winner) throw new HttpError(409, 'NO_TOSS', 'Record the toss first');
  const existing: any[] = await Innings.find({ matchId: m._id }).sort({ inningsNo: 1 });
  const inningsNo = existing.length + 1;
  if (inningsNo > 2) throw new HttpError(409, 'MATCH_FULL', 'Both innings have been played');
  if (b.inningsNo && b.inningsNo !== inningsNo) throw new HttpError(409, 'WRONG_INNINGS', `The next innings to start is innings ${inningsNo}`);
  if (inningsNo === 2 && !existing[0].state?.completed) throw new HttpError(409, 'FIRST_INNINGS_OPEN', 'The first innings is still in progress');
  // Batting side is derived from the toss, never chosen by the scorer.
  const tossWinnerBats = m.toss.decision === 'bat';
  const first = tossWinnerBats ? String(m.toss.winner) : String(m.toss.winner) === String(m.teamA) ? String(m.teamB) : String(m.teamA);
  const second = first === String(m.teamA) ? String(m.teamB) : String(m.teamA);
  const [bat, bowl] = inningsNo === 1 ? [first, second] : [second, first];
  const [batTeam, bowlTeam, tour]: any[] = await Promise.all([Team.findById(bat), Team.findById(bowl), Tournament.findById(m.tournamentId)]);
  const inSquad = (t: any, id: string) => t.squad.some((p: unknown) => String(p) === id);
  if (batTeam.squad.length < 2) throw new HttpError(409, 'SQUAD_TOO_SMALL', `${batTeam.name} needs at least 2 players to bat`);
  if (!inSquad(batTeam, b.striker) || !inSquad(batTeam, b.nonStriker)) throw new HttpError(400, 'NOT_IN_SQUAD', 'Batters must be in the batting squad');
  if (!inSquad(bowlTeam, b.bowler)) throw new HttpError(400, 'NOT_IN_SQUAD', 'Bowler must belong to the opposing team');
  startInnings(b.striker, b.nonStriker, b.bowler); // validates distinct batters
  const rules = baseRules(tour, m);
  if ((rules.maxOvers ?? 20) > 1 && bowlTeam.squad.length < 2) {
    throw new HttpError(409, 'SQUAD_TOO_SMALL', `${bowlTeam.name} needs at least 2 players to bowl a ${rules.maxOvers}-over match`);
  }
  rules.maxWickets = Math.max(1, Math.min(10, (m.playersPerSide ?? batTeam.squad.length) - 1));
  if (inningsNo === 2) rules.target = existing[0].state.runs + 1;
  const inn = await Innings.create({ matchId: m.id, inningsNo, battingTeam: bat, bowlingTeam: bowl, opening: { striker: b.striker, nonStriker: b.nonStriker, bowler: b.bowler }, rules, state: startInnings(b.striker, b.nonStriker, b.bowler) });
  const upd: any = await Match.findByIdAndUpdate(m._id, { $set: { status: 'in_progress' }, $inc: { version: 1 } }, { new: true });
  const view = await buildMatchView(upd, tour);
  emitMatch(m.id, { type: 'innings.started', inningsNo, version: upd.version, summary: liveSummary(view) });
  emitHome('home:refresh');
  res.status(201).json({ data: inn });
}));

// ---------------------------------------------------------------- ball-by-ball ledger
const wicketSchema = z.object({
  type: z.enum(['bowled', 'caught', 'caught_and_bowled', 'lbw', 'run_out', 'stumped', 'hit_wicket', 'retired_out', 'obstructing_field']),
  dismissedPlayerId: oid.optional(), fielderId: oid.optional(),
});
const deliverySchema = z.object({
  idempotencyKey: z.string().min(8).max(80),
  kind: z.enum(['normal', 'noball', 'wide', 'bye', 'legbye', 'declared', 'penalty']),
  runs: z.number().int().min(0).max(7),
  noBallRunsType: z.enum(['bat', 'bye', 'legbye']).optional(),
  boundary: z.boolean().optional(),
  completedRuns: z.number().int().min(0).max(8).optional(),
  forceStrikeSwap: z.boolean().optional(),
  wicket: wicketSchema.optional(),
});
const key = z.string().min(8).max(80);
export const entrySchema = z.discriminatedUnion('entry', [
  z.object({ entry: z.literal('delivery'), payload: deliverySchema }),
  z.object({ entry: z.literal('new_batter'), payload: z.object({ idempotencyKey: key, playerId: oid, end: z.enum(['striker', 'nonStriker']).optional() }) }),
  z.object({ entry: z.literal('new_bowler'), payload: z.object({ idempotencyKey: key, bowlerId: oid }) }),
  z.object({ entry: z.literal('retire'), payload: z.object({ idempotencyKey: key, playerId: oid }) }),
  z.object({ entry: z.literal('end_innings'), payload: z.object({ idempotencyKey: key, reason: z.string().trim().min(2).max(80) }) }),
]);

const isDupKey = (e: any) => e?.code === 11000;

// Clients submit events, never totals; the engine is authoritative.
matches.post('/matches/:id/innings/:no/events', requireAuth, wrap(async (req, res) => {
  const m = await assertScorer(req.user!, String(req.params.id));
  const inningsNo = Number(req.params.no);
  const input = validate(entrySchema, req.body);
  const idem = input.payload.idempotencyKey;
  const dup: any = await BallEventModel.findOne({ matchId: m.id, idempotencyKey: idem });
  if (dup) return res.status(200).json({ data: dup, duplicate: true, version: m.version }); // safe replay of an offline retry
  if (OVER.includes(m.status)) throw new HttpError(409, 'MATCH_OVER', 'This match is over. Undo the last ball to continue scoring.');

  const [inn, tour, latest]: any[] = await Promise.all([
    Innings.findOne({ matchId: m._id, inningsNo }), Tournament.findById(m.tournamentId), Innings.findOne({ matchId: m._id }).sort({ inningsNo: -1 }).select('inningsNo'),
  ]);
  if (!inn) throw new HttpError(404, 'NOT_FOUND', 'Innings not started');
  if (latest.inningsNo !== inningsNo) throw new HttpError(409, 'INNINGS_LOCKED', 'The first innings is closed because the second has started');
  const rules = inningsRules(inn, tour, m);
  const entries = await loadEntries(m._id, inningsNo);
  let state: InningsState = replay(inn.opening, entries, rules);

  // Roster checks the pure engine cannot make.
  const [batTeam, bowlTeam]: any[] = await Promise.all([Team.findById(inn.battingTeam).select('squad'), Team.findById(inn.bowlingTeam).select('squad')]);
  const has = (t: any, id?: string) => !id || t.squad.some((p: unknown) => String(p) === id);
  const dismissed = new Set(entries.map((e) => e.computed?.wicket?.dismissedPlayerId).filter(Boolean) as string[]);
  const bad = (msg: string) => { throw new HttpError(400, 'NOT_IN_SQUAD', msg); };

  let computed: unknown = null;
  if (input.entry === 'delivery') {
    const w = input.payload.wicket;
    if (w?.fielderId && !has(bowlTeam, w.fielderId)) bad('The fielder must be in the bowling squad');
    const r = applyDelivery(state, input.payload, rules);
    state = r.state; computed = r.event;
  } else if (input.entry === 'new_batter') {
    if (!has(batTeam, input.payload.playerId)) bad('Batter must be in the batting squad');
    if (dismissed.has(input.payload.playerId)) throw new HttpError(422, 'ALREADY_OUT', 'That batter is already out');
    state = selectNewBatter(state, input.payload.playerId, input.payload.end);
  } else if (input.entry === 'new_bowler') {
    if (!has(bowlTeam, input.payload.bowlerId)) bad('Bowler must be in the bowling squad');
    state = selectNewBowler(state, input.payload.bowlerId);
  } else if (input.entry === 'retire') {
    state = retireBatter(state, input.payload.playerId);
  } else {
    state = endInnings(state, input.payload.reason);
  }

  const last: any = await BallEventModel.findOne({ matchId: m._id, inningsNo }).sort({ seq: -1 }).select('seq');
  let ev: any;
  try {
    // The unique (matchId, inningsNo, seq) index rejects a concurrent writer instead of interleaving.
    ev = await BallEventModel.create({ matchId: m._id, inningsNo, seq: (last?.seq ?? 0) + 1, idempotencyKey: idem, entry: input.entry, payload: input.payload, computed, scorerId: req.user!.id });
  } catch (e: any) {
    if (isDupKey(e) && /idempotencyKey/.test(e.message ?? '')) {
      return res.status(200).json({ data: await BallEventModel.findOne({ matchId: m._id, idempotencyKey: idem }), duplicate: true, version: m.version });
    }
    if (isDupKey(e)) throw new HttpError(409, 'CONFLICT', 'Another scorer recorded a ball at the same moment. Reload the match and try again.');
    throw e;
  }
  await Innings.updateOne({ _id: inn._id }, { $set: { state } });
  const { match: fresh, statusChanged } = await commitMatchChange(m, inningsNo, state, rules);
  const view = await buildMatchView(fresh, tour);
  const summary = liveSummary(view);
  emitMatch(m.id, { type: input.entry === 'delivery' ? 'ball.recorded' : `${input.entry}.recorded`, inningsNo, version: fresh.version, summary, event: computed });
  if (isPublic(tour)) { emitHome('home:score', summary); if (statusChanged) emitHome('home:refresh'); }
  res.status(201).json({ data: ev, state: publicState(state), version: fresh.version, status: fresh.status, result: fresh.result?.text ?? null });
}));

// Undo = void, never delete. Audited. Reopens a finished innings or match when the voided entry ended it.
matches.post('/matches/:id/innings/:no/undo', requireAuth, wrap(async (req, res) => {
  const m = await assertScorer(req.user!, String(req.params.id));
  const { reason } = validate(z.object({ reason: z.string().trim().min(3).max(200) }), req.body);
  const inningsNo = Number(req.params.no);
  const [inn, tour, latest]: any[] = await Promise.all([
    Innings.findOne({ matchId: m._id, inningsNo }), Tournament.findById(m.tournamentId), Innings.findOne({ matchId: m._id }).sort({ inningsNo: -1 }).select('inningsNo'),
  ]);
  if (!inn) throw new HttpError(404, 'NOT_FOUND', 'Innings not started');
  if (latest.inningsNo !== inningsNo) throw new HttpError(409, 'INNINGS_LOCKED', 'The first innings is closed because the second has started');
  const last: any = await BallEventModel.findOneAndUpdate({ matchId: m._id, inningsNo, voided: false }, { $set: { voided: true, voidReason: reason, voidedBy: req.user!.id } }, { sort: { seq: -1 }, new: true });
  if (!last) throw new HttpError(404, 'NOTHING_TO_UNDO', 'No events to undo');
  const rules = inningsRules(inn, tour, m);
  const state = replay(inn.opening, await loadEntries(m._id, inningsNo), rules);
  await Innings.updateOne({ _id: inn._id }, { $set: { state } });
  await AuditLog.create({ actorId: req.user!.id, action: 'ball.void', entity: 'BallEvent', entityId: last.id, reason });
  const { match: fresh, statusChanged } = await commitMatchChange(m, inningsNo, state, rules);
  const view = await buildMatchView(fresh, tour);
  const summary = liveSummary(view);
  emitMatch(m.id, { type: 'correction.applied', inningsNo, version: fresh.version, summary });
  if (isPublic(tour)) { emitHome('home:score', summary); if (statusChanged) emitHome('home:refresh'); }
  res.json({ data: { voided: last.id, entry: last.entry }, state: publicState(state), version: fresh.version, status: fresh.status });
}));

/** Compact state + recent balls (kept for simple clients and the home ticker). */
matches.get('/matches/:id/innings/:no', optionalAuth, wrap(async (req, res) => {
  const { match, tournament } = await loadViewableMatch(req, String(req.params.id));
  const inningsNo = Number(req.params.no);
  const inn: any = await Innings.findOne({ matchId: match._id, inningsNo });
  if (!inn) throw new HttpError(404, 'NOT_FOUND', 'Innings not started');
  if (inn.manual) return res.json({ data: { state: inn.state, recent: [] } }); // typed-in scorecard: no ball-by-ball ledger
  const rules = inningsRules(inn, tournament, match);
  const entries = await loadEntries(match._id, inningsNo);
  const recent = entries.filter((e) => e.entry === 'delivery').slice(-12).reverse().map((e) => ({ seq: e.seq, computed: e.computed }));
  res.json({ data: { state: publicState(replay(inn.opening, entries, rules)), recent } });
}));
