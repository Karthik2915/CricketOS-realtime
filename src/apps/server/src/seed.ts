import mongoose from 'mongoose';
import { hash as argonHash } from '@node-rs/argon2';
const argon2 = { hash: (p: string) => argonHash(p) };
import { applyDelivery, DeliveryInput, InningsState, RulesConfig, selectNewBatter, selectNewBowler, startInnings } from '@cricketos/scoring-engine';
import { config, isProd } from './config.js';
import { baseRules, commitMatchChange } from './matchService.js';
import { Auction, BallEventModel, Bid, Innings, Invitation, Match, Player, PurseLedger, Team, Tournament, User } from './models.js';

if (isProd && !config.ALLOW_SEED_IN_PRODUCTION) {
  console.error('Refusing to seed: this wipes data and NODE_ENV=production. Set ALLOW_SEED_IN_PRODUCTION=true only on a disposable database.');
  process.exit(1);
}

await mongoose.connect(config.MONGO_URI);
for (const m of [User, Player, Team, Tournament, Match, Innings, BallEventModel, Auction, Bid, PurseLedger, Invitation] as any[]) await m.deleteMany({});

const pw = await argon2.hash('password1234');
const org = await User.create({ name: 'Demo Organizer', email: 'organizer@example.com', passwordHash: pw });
const other = await User.create({ name: 'Priya Sharma', email: 'priya@example.com', passwordHash: pw });
const other2 = await User.create({ name: 'Arjun Mehta', email: 'arjun@example.com', passwordHash: pw });

const day = 86_400_000;
const mk = (userId: any, name: string, city: string, ground: string, startIn: number, len: number, extra: object = {}) =>
  Tournament.create({ name, city, ground, organizerUserId: userId, organizerName: 'Organizer', organizerContact: '9999999999', startDate: new Date(Date.now() + startIn * day), endDate: new Date(Date.now() + (startIn + len) * day), status: 'active', ...extra });

const cup: any = await mk(org.id, 'Demo Cup', 'Chennai', 'Main Ground', -2, 10, { category: 'community', oversPerInnings: 5, freeHitOnNoBall: true, description: 'A friendly five-over cup used to demo live scoring.' });
await mk(other.id, 'Chennai Corporate Premier League', 'Chennai', 'IIT Madras Ground', 6, 14, { category: 'corporate', format: 'limited_overs', ballType: 'leather', pitchType: 'turf', auctionEnabled: true, oversPerInnings: 20 });
await mk(other.id, 'Sunday Box Cricket Series', 'Bengaluru', 'Turf Arena, Koramangala', 3, 21, { category: 'series', format: 'box_cricket', ballType: 'tennis', pitchType: 'astroturf', oversPerInnings: 10 });
await mk(other2.id, 'Inter-College T20 Cup', 'Hyderabad', 'Gymkhana Ground', 12, 9, { category: 'college', format: 'limited_overs', ballType: 'leather', pitchType: 'turf', auctionEnabled: true, oversPerInnings: 20 });
await mk(other2.id, 'Hundred-ball Summer Smash', 'Pune', 'Deccan Gymkhana', 20, 7, { category: 'open', format: 'the_hundred', ballType: 'leather', pitchType: 'turf' });

const teams: any[] = [];
for (const name of ['Lions', 'Tigers', 'Eagles']) {
  const squad: any[] = await Player.insertMany(Array.from({ length: 11 }, (_, i) => ({ fullName: `${name} Player ${i + 1}`, normalizedName: `${name} player ${i + 1}`.toLowerCase(), role: i < 5 ? 'batter' : i < 8 ? 'allrounder' : 'bowler' })));
  teams.push(await Team.create({ tournamentId: cup.id, name, shortName: name.slice(0, 3).toUpperCase(), squad: squad.map((p) => p.id), captainUserId: name === 'Lions' ? org.id : undefined }));
}
await User.updateOne({ _id: org._id }, { $set: { playerId: teams[0].squad[0] } }); // demo organizer is "Lions Player 1"
const [lions, tigers, eagles] = teams;

// Small deterministic RNG so the demo data is the same every run.
let seedN = 7;
const rnd = () => ((seedN = (seedN * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(xs: T[], w: number[]): T => { let r = rnd() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < xs.length; i++) { r -= w[i]; if (r <= 0) return xs[i]; } return xs[xs.length - 1]; };

/** Play an innings ball by ball through the real engine, writing the same ledger the API writes. */
async function play(match: any, tournament: any, inningsNo: number, bat: any, bowl: any, opts: { balls?: number; target?: number }) {
  const b = bat.squad.map(String), w = bowl.squad.map(String);
  const rules: RulesConfig = { ...baseRules(tournament, match), maxWickets: Math.min(10, b.length - 1), ...(opts.target ? { target: opts.target } : {}) };
  let state: InningsState = startInnings(b[0], b[1], w[10]);
  await Innings.create({ matchId: match.id, inningsNo, battingTeam: bat.id, bowlingTeam: bowl.id, opening: { striker: b[0], nonStriker: b[1], bowler: w[10] }, rules });
  let seq = 0, nextBat = 2, bowlerIx = 10, n = 0;
  const log = async (entry: string, payload: any, computed: any = null) => { seq++; await BallEventModel.create({ matchId: match.id, inningsNo, seq, idempotencyKey: payload.idempotencyKey, entry, payload, computed, scorerId: org.id }); };
  while (!state.completed && (opts.balls === undefined || n < opts.balls)) {
    while (state.needsNewBatter && !state.completed) { const p = { idempotencyKey: `seed-${match.id}-${inningsNo}-nb${seq}`, playerId: b[nextBat++] }; state = selectNewBatter(state, p.playerId); await log('new_batter', p); }
    if (state.needsNewBowler) { bowlerIx = bowlerIx === 10 ? 9 : bowlerIx === 9 ? 8 : bowlerIx === 8 ? 7 : 10; const p = { idempotencyKey: `seed-${match.id}-${inningsNo}-bw${seq}`, bowlerId: w[bowlerIx] }; state = selectNewBowler(state, p.bowlerId); await log('new_bowler', p); }
    const kind = pick(['normal', 'wide', 'noball', 'bye', 'legbye'] as const, [90, 4, 2, 2, 2]);
    const runs = kind === 'normal' ? pick([0, 1, 2, 3, 4, 6], [30, 32, 10, 2, 14, 8]) : kind === 'wide' || kind === 'noball' ? pick([0, 1, 4], [8, 1, 1]) : 1;
    const input: DeliveryInput = { idempotencyKey: `seed-${match.id}-${inningsNo}-b${n}`, kind, runs };
    const canOut = kind === 'normal' || kind === 'bye' || kind === 'legbye';
    if (canOut && !state.freeHit && rnd() < 0.07) { const t = pick(['bowled', 'caught', 'lbw'] as const, [3, 4, 1]); input.wicket = { type: t, ...(t === 'caught' ? { fielderId: w[Math.floor(rnd() * 11)] } : {}) }; }
    const r = applyDelivery(state, input, rules);
    state = r.state; n++;
    await log('delivery', input, r.event);
  }
  await Innings.updateOne({ matchId: match.id, inningsNo }, { $set: { state } });
  return { state, rules };
}

// 1. A finished match with a full scorecard, so standings and results have data.
const done: any = await Match.create({ tournamentId: cup.id, teamA: lions.id, teamB: tigers.id, scheduledAt: new Date(Date.now() - day), ground: 'Main Ground', overs: 5, status: 'in_progress', scorers: [org.id], toss: { winner: lions.id, decision: 'bat', coin: 'heads', recordedBy: org.id, recordedAt: new Date() } });
const i1 = await play(done, cup, 1, lions, tigers, {});
const i2 = await play(done, cup, 2, tigers, lions, { target: i1.state.runs + 1 });
await commitMatchChange(done, 2, i2.state, i2.rules);

// 2. A live match, mid-innings.
const live: any = await Match.create({ tournamentId: cup.id, teamA: tigers.id, teamB: eagles.id, scheduledAt: new Date(), ground: 'Main Ground', overs: 5, status: 'in_progress', scorers: [org.id], toss: { winner: eagles.id, decision: 'bat', coin: 'tails', recordedBy: org.id, recordedAt: new Date() } });
const l1 = await play(live, cup, 1, eagles, tigers, { balls: 17 });
await Match.updateOne({ _id: live.id }, { $set: { version: 1 } });
void l1;

// 3. Upcoming fixtures.
await Match.create({ tournamentId: cup.id, teamA: lions.id, teamB: eagles.id, scheduledAt: new Date(Date.now() + day), ground: 'Main Ground', overs: 5, status: 'scheduled', scorers: [org.id] });
await Match.create({ tournamentId: cup.id, teamA: eagles.id, teamB: lions.id, scheduledAt: new Date(Date.now() + 2 * day), ground: 'Main Ground', overs: 5, status: 'scheduled' });

console.log(`Seeded. Logins (password "password1234"): organizer@example.com, priya@example.com, arjun@example.com`);
console.log(`Live demo match id: ${live.id}`);
await mongoose.disconnect();
