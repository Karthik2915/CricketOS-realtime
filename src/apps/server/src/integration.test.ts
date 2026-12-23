// End-to-end API tests against a real MongoDB. Set TEST_MONGO_URI (a database name is appended per run).
// CI uses a MongoDB replica set; for a standalone dev database also set USE_TRANSACTIONS=false.
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const URI = process.env.TEST_MONGO_URI;
const d = URI ? describe : describe.skip;

let app: import('express').Express;
const db = `cricketos_test_${Date.now()}`;

beforeAll(async () => {
  if (!URI) return;
  const base = URI.replace(/\/?(\?.*)?$/, (_m, q) => `/${db}${q ?? ''}`);
  await mongoose.connect(base);
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes().catch(() => undefined)));
  const { createApp } = await import('./app.js');
  app = createApp();
});
afterAll(async () => {
  if (!URI) return;
  await mongoose.connection.dropDatabase().catch(() => undefined);
  await mongoose.disconnect();
});

let n = 0;
async function user(name: string) {
  const email = `${name.toLowerCase().replace(/\W/g, '')}${++n}${Date.now()}@example.com`;
  const r = await request(app).post('/api/auth/register').send({ name, email, password: 'correct-horse-battery' });
  expect(r.status).toBe(201);
  return { token: r.body.data.access as string, id: r.body.data.user.id as string, email, cookie: r.headers['set-cookie'] as unknown as string[] };
}
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString();

async function setupTournament(org: { token: string }, overrides: object = {}) {
  const t = await request(app).post('/api/tournaments').set(auth(org.token)).send({
    name: 'Test Cup', city: 'Chennai', ground: 'Main', organizerName: 'Org', organizerContact: '9999999999', oversPerInnings: 2, status: 'active', ...overrides,
  });
  expect(t.status).toBe(201);
  return t.body.data._id as string;
}

async function teamWithPlayers(org: { token: string }, tid: string, name: string, count: number) {
  const t = await request(app).post(`/api/tournaments/${tid}/teams`).set(auth(org.token)).send({ name });
  expect(t.status).toBe(201);
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const p = await request(app).post(`/api/teams/${t.body.data._id}/players`).set(auth(org.token)).send({ fullName: `${name} P${i + 1}`, confirmNew: true });
    expect(p.status).toBe(201);
    ids.push(p.body.data.playerId);
  }
  return { id: t.body.data._id as string, players: ids };
}

d('auth', () => {
  it('registers, rotates refresh cookies, tolerates a racing tab, and logs out', async () => {
    const u = await user('Auth Person');
    const cookie = u.cookie.map((c) => c.split(';')[0]).join('; ');
    expect(u.cookie.join(' ')).toMatch(/HttpOnly/i);
    const r1 = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(r1.status).toBe(200);
    expect(r1.body.data.access).toBeTruthy();
    // The same (just rotated) cookie arriving from a second tab is inside the grace window.
    const r2 = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(r2.status).toBe(200);
    const me = await request(app).get('/api/auth/me').set(auth(r2.body.data.access));
    expect(me.body.data.user.email).toBe(u.email);
    await request(app).post('/api/auth/logout').set('Cookie', r2.headers['set-cookie'][0].split(';')[0]).expect(204);
  });
  it('rejects bad credentials and weak passwords', async () => {
    await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'whatever-long-pass' }).expect(401);
    const r = await request(app).post('/api/auth/register').send({ name: 'x', email: 'x@example.com', password: 'short' });
    expect(r.status).toBe(400);
  });
  it('requires auth and 404s malformed ids', async () => {
    await request(app).post('/api/tournaments').send({}).expect(401);
    await request(app).get('/api/tournaments/not-an-id').expect(404);
    await request(app).get('/api/matches/zzz/scorecard').expect(404);
  });
});

d('tournament visibility', () => {
  it('hides drafts and private tournaments from the public and from other users', async () => {
    const org = await user('Org One');
    const other = await user('Other');
    const draft = await setupTournament(org, { name: 'Secret Draft', status: 'draft' });
    const priv = await setupTournament(org, { name: 'Private Cup', visibility: 'private' });
    await request(app).get(`/api/tournaments/${draft}`).expect(404);
    await request(app).get(`/api/tournaments/${priv}`).set(auth(other.token)).expect(404);
    await request(app).get(`/api/tournaments/${priv}`).set(auth(org.token)).expect(200);
    const list = await request(app).get('/api/tournaments?search=Secret').expect(200);
    expect(list.body.data).toHaveLength(0);
    const feed = await request(app).get('/api/home/feed').expect(200);
    expect(JSON.stringify(feed.body)).not.toMatch(/Private Cup|Secret Draft/);
    await request(app).get(`/api/tournaments/${priv}/teams`).expect(404);
  });
  it('only the organizer can edit, publish and delete', async () => {
    const org = await user('Org Two');
    const other = await user('Intruder');
    const tid = await setupTournament(org, { status: 'draft', name: 'Editable' });
    await request(app).patch(`/api/tournaments/${tid}`).set(auth(other.token)).send({ name: 'Hacked' }).expect(403);
    const ok = await request(app).patch(`/api/tournaments/${tid}`).set(auth(org.token)).send({ status: 'active', description: 'Hello' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('active');
    await request(app).get(`/api/tournaments/${tid}`).expect(200);
    await request(app).patch(`/api/tournaments/${tid}`).set(auth(org.token)).send({ status: 'draft' }).expect(409);
    await request(app).delete(`/api/tournaments/${tid}`).set(auth(other.token)).expect(403);
    await request(app).delete(`/api/tournaments/${tid}`).set(auth(org.token)).expect(204);
  });
});

d('match lifecycle and scoring', () => {
  it('scores a full match, computes the result, standings, and reopens on undo', async () => {
    const org = await user('Scorer Org');
    const tid = await setupTournament(org, { oversPerInnings: 1, freeHitOnNoBall: true });
    const A = await teamWithPlayers(org, tid, 'Alpha', 3);
    const B = await teamWithPlayers(org, tid, 'Beta', 3);

    // a fixture must use this tournament's teams
    const foreign = await setupTournament(org, { name: 'Other cup' });
    const F = await teamWithPlayers(org, foreign, 'Gamma', 2);
    await request(app).post(`/api/tournaments/${tid}/matches`).set(auth(org.token)).send({ teamA: A.id, teamB: F.id, scheduledAt: tomorrow() }).expect(400);

    const m = await request(app).post(`/api/tournaments/${tid}/matches`).set(auth(org.token)).send({ teamA: A.id, teamB: B.id, scheduledAt: tomorrow() });
    expect(m.status).toBe(201);
    const mid = m.body.data._id as string;
    await request(app).post(`/api/tournaments/${tid}/matches`).set(auth(org.token)).send({ teamA: A.id, teamB: B.id, scheduledAt: m.body.data.scheduledAt }).expect(409);

    const stranger = await user('Stranger');
    await request(app).post(`/api/matches/${mid}/toss`).set(auth(stranger.token)).send({ winner: A.id, decision: 'bat' }).expect(403);
    await request(app).post(`/api/matches/${mid}/innings`).set(auth(org.token)).send({ striker: A.players[0], nonStriker: A.players[1], bowler: B.players[0] }).expect(409); // no toss
    await request(app).post(`/api/matches/${mid}/toss`).set(auth(org.token)).send({ winner: A.id, decision: 'bat' }).expect(200);
    // batters must be from the batting side
    await request(app).post(`/api/matches/${mid}/innings`).set(auth(org.token)).send({ striker: B.players[0], nonStriker: A.players[1], bowler: B.players[1] }).expect(400);
    await request(app).post(`/api/matches/${mid}/innings`).set(auth(org.token)).send({ striker: A.players[0], nonStriker: A.players[1], bowler: B.players[0] }).expect(201);

    let k = 0;
    const send = (inn: number, entry: string, payload: object, expect_ = 201) =>
      request(app).post(`/api/matches/${mid}/innings/${inn}/events`).set(auth(org.token)).send({ entry, payload: { idempotencyKey: `key-${++k}-${Date.now()}`, ...payload } }).expect(expect_);

    // 6 balls: 6, 4, W(bowled), then new batter, 2, 1, 0 -> 1 over done. Beta needed to chase.
    await send(1, 'delivery', { kind: 'normal', runs: 6 });
    await send(1, 'delivery', { kind: 'normal', runs: 4 });
    const nb = await send(1, 'delivery', { kind: 'noball', runs: 0 }); // free hit next
    expect(nb.body.state.freeHit).toBe(true);
    const bad = await send(1, 'delivery', { kind: 'normal', runs: 0, wicket: { type: 'bowled' } }, 422); // not allowed on a free hit
    expect(bad.body.error.code).toBe('DISMISSAL_NOT_ALLOWED');
    await send(1, 'delivery', { kind: 'normal', runs: 1 });
    await send(1, 'delivery', { kind: 'normal', runs: 0, wicket: { type: 'bowled' } });
    // the next ball is refused until a batter is chosen
    const blocked = await send(1, 'delivery', { kind: 'normal', runs: 1 }, 422);
    expect(blocked.body.error.code).toBe('NEW_BATTER_REQUIRED');
    await send(1, 'new_batter', { playerId: B.players[2] }, 400); // not in the batting squad
    await send(1, 'new_batter', { playerId: A.players[2] });
    await send(1, 'delivery', { kind: 'normal', runs: 2 });
    const end1 = await send(1, 'delivery', { kind: 'normal', runs: 0 }); // 6th legal ball ends the one-over innings
    expect(end1.body.state.completed).toBe(true);
    expect(end1.body.status).toBe('innings_break');
    // first innings total: 6+4+1(nb)+1+0+2+0+0 = 14
    const sc1 = await request(app).get(`/api/matches/${mid}/scorecard`).expect(200);
    expect(sc1.body.data.innings[0].card.runs).toBe(14);
    expect(sc1.body.data.innings[0].card.wickets).toBe(1);

    // retrying an already stored event is safe
    const replay = await request(app).post(`/api/matches/${mid}/innings/1/events`).set(auth(org.token)).send({ entry: 'delivery', payload: { idempotencyKey: `key-${k}-${Date.now()}`.replace(/\d+$/, '') + 'x', kind: 'normal', runs: 1 } });
    expect([409, 422]).toContain(replay.status); // innings 1 is complete

    await send(2, 'delivery', { kind: 'normal', runs: 1 }, 404); // innings 2 not started
    await request(app).post(`/api/matches/${mid}/innings`).set(auth(org.token)).send({ striker: B.players[0], nonStriker: B.players[1], bowler: A.players[0] }).expect(201);

    // chase: 6, 6 -> 12; then 2 more to reach 15 > 14 wins
    const keyR = `fixed-key-${Date.now()}`;
    const first = await request(app).post(`/api/matches/${mid}/innings/2/events`).set(auth(org.token)).send({ entry: 'delivery', payload: { idempotencyKey: keyR, kind: 'normal', runs: 6 } });
    expect(first.status).toBe(201);
    const again = await request(app).post(`/api/matches/${mid}/innings/2/events`).set(auth(org.token)).send({ entry: 'delivery', payload: { idempotencyKey: keyR, kind: 'normal', runs: 6 } });
    expect(again.status).toBe(200);
    expect(again.body.duplicate).toBe(true);
    await send(2, 'delivery', { kind: 'normal', runs: 6 });
    const win = await send(2, 'delivery', { kind: 'normal', runs: 4 });
    expect(win.body.state.completed).toBe(true);
    expect(win.body.status).toBe('completed');
    expect(win.body.result).toBe('Beta won by 2 wickets (3 balls left)');

    // nothing more can be scored; innings 1 is locked
    await send(2, 'delivery', { kind: 'normal', runs: 1 }, 409);
    const undo1 = await request(app).post(`/api/matches/${mid}/innings/1/undo`).set(auth(org.token)).send({ reason: 'oops' });
    expect(undo1.status).toBe(409);

    const table = await request(app).get(`/api/tournaments/${tid}/standings`).expect(200);
    expect(table.body.data[0]).toMatchObject({ name: 'Beta', won: 1, points: 2 });
    expect(table.body.data[1]).toMatchObject({ name: 'Alpha', lost: 1, points: 0 });
    expect(table.body.data[0].nrr).toBeGreaterThan(0);

    const stats = await request(app).get(`/api/tournaments/${tid}/stats`).expect(200);
    expect(stats.body.data.runs[0].value).toBeGreaterThanOrEqual(10);

    // Undo the winning ball: match reopens, result clears
    const undo = await request(app).post(`/api/matches/${mid}/innings/2/undo`).set(auth(org.token)).send({ reason: 'miscounted' });
    expect(undo.status).toBe(200);
    expect(undo.body.status).toBe('in_progress');
    const sc2 = await request(app).get(`/api/matches/${mid}/scorecard`).expect(200);
    expect(sc2.body.data.result).toBeNull();
    expect(sc2.body.data.innings[1].chase.runsNeeded).toBe(3);
    const noTable = await request(app).get(`/api/tournaments/${tid}/standings`).expect(200);
    expect(noTable.body.data.every((r: any) => r.played === 0)).toBe(true);

    // scorer view carries what the scorer UI needs
    const sv = await request(app).get(`/api/matches/${mid}/scoring`).set(auth(org.token)).expect(200);
    expect(sv.body.data.innings).toHaveLength(2);
    expect(sv.body.data.teams.a.players).toHaveLength(3);
    await request(app).get(`/api/matches/${mid}/scoring`).set(auth(stranger.token)).expect(403);
  });

  it('limits wickets to the squad size and lets an assigned scorer score', async () => {
    const org = await user('Box Org');
    const helper = await user('Helper Scorer');
    const tid = await setupTournament(org, { oversPerInnings: 2 });
    const A = await teamWithPlayers(org, tid, 'Box A', 3);
    const B = await teamWithPlayers(org, tid, 'Box B', 3);
    const m = await request(app).post(`/api/tournaments/${tid}/matches`).set(auth(org.token)).send({ teamA: A.id, teamB: B.id, scheduledAt: tomorrow() });
    const mid = m.body.data._id;
    await request(app).post(`/api/matches/${mid}/scorers`).set(auth(org.token)).send({ email: 'ghost@nowhere.example' }).expect(404);
    await request(app).post(`/api/matches/${mid}/scorers`).set(auth(org.token)).send({ email: helper.email }).expect(201);
    await request(app).post(`/api/matches/${mid}/toss`).set(auth(helper.token)).send({ winner: B.id, decision: 'bowl' }).expect(200);
    await request(app).post(`/api/matches/${mid}/innings`).set(auth(helper.token)).send({ striker: A.players[0], nonStriker: A.players[1], bowler: B.players[0] }).expect(201);
    let k = 0;
    const ball = (payload: object) => request(app).post(`/api/matches/${mid}/innings/1/events`).set(auth(helper.token)).send({ entry: 'delivery', payload: { idempotencyKey: `box-${++k}-${Date.now()}`, ...payload } });
    expect((await ball({ kind: 'normal', runs: 0, wicket: { type: 'bowled' } })).status).toBe(201);
    await request(app).post(`/api/matches/${mid}/innings/1/events`).set(auth(helper.token)).send({ entry: 'new_batter', payload: { idempotencyKey: `nb-${Date.now()}`, playerId: A.players[2] } }).expect(201);
    const last = await ball({ kind: 'normal', runs: 0, wicket: { type: 'bowled' } });
    expect(last.status).toBe(201);
    expect(last.body.state.completed).toBe(true); // 3 players -> 2 wickets
    expect(last.body.state.wickets).toBe(2);
  });

  it('abandoning a match gives each side a point', async () => {
    const org = await user('Rain Org');
    const tid = await setupTournament(org);
    const A = await teamWithPlayers(org, tid, 'Rain A', 2);
    const B = await teamWithPlayers(org, tid, 'Rain B', 2);
    const m = await request(app).post(`/api/tournaments/${tid}/matches`).set(auth(org.token)).send({ teamA: A.id, teamB: B.id, scheduledAt: tomorrow() });
    await request(app).post(`/api/matches/${m.body.data._id}/abandon`).set(auth(org.token)).send({ reason: 'Rain' }).expect(200);
    const t = await request(app).get(`/api/tournaments/${tid}/standings`).expect(200);
    expect(t.body.data.map((r: any) => r.points)).toEqual([1, 1]);
  });
});

d('home feed', () => {
  it('lists live matches and recent results only for public tournaments, and personalises for a signed-in user', async () => {
    const org = await user('Home Org');
    const tid = await setupTournament(org, { name: 'Feed Cup', oversPerInnings: 1 });
    const A = await teamWithPlayers(org, tid, 'Feed A', 2);
    const B = await teamWithPlayers(org, tid, 'Feed B', 2);
    const m = await request(app).post(`/api/tournaments/${tid}/matches`).set(auth(org.token)).send({ teamA: A.id, teamB: B.id, scheduledAt: new Date(Date.now() + 3_600_000).toISOString() });
    await request(app).post(`/api/matches/${m.body.data._id}/toss`).set(auth(org.token)).send({ winner: A.id, decision: 'bat' }).expect(200);
    await request(app).post(`/api/matches/${m.body.data._id}/innings`).set(auth(org.token)).send({ striker: A.players[0], nonStriker: A.players[1], bowler: B.players[0] }).expect(201);
    await request(app).post(`/api/matches/${m.body.data._id}/innings/1/events`).set(auth(org.token)).send({ entry: 'delivery', payload: { idempotencyKey: `home-1-${Date.now()}`, kind: 'normal', runs: 4 } }).expect(201);
    const anon = await request(app).get('/api/home/feed').expect(200);
    const live = anon.body.data.live.find((x: any) => x.id === m.body.data._id);
    expect(live.score).toMatchObject({ runs: 4, wickets: 0, legalBalls: 1 });
    expect(anon.body.data.me).toBeNull();
    const me = await request(app).get('/api/home/feed').set(auth(org.token)).expect(200);
    expect(me.body.data.me.toScore.map((x: any) => x.id)).toContain(m.body.data._id);
    // an organizer does not see their own tournaments under "upcoming by others"
    expect(me.body.data.upcoming.every((t: any) => t.name !== 'Feed Cup')).toBe(true);
    const s = await request(app).get('/api/home/search?q=Feed').expect(200);
    expect(s.body.data.map((t: any) => t.name)).toContain('Feed Cup');
    await request(app).get('/api/home/search?q=a').expect(400);
  });
});

d('auction', () => {
  it('runs the full flow: sheet, start, draw, bid, back off, auto-sell, pause, re-auction, export', async () => {
    const org = await user('Auction Org');
    const c1 = await user('Captain One');
    const c2 = await user('Captain Two');
    const tid = await setupTournament(org, { name: 'Auction Cup', auctionEnabled: true, captainCount: 2 });
    const t1 = await request(app).post(`/api/tournaments/${tid}/teams`).set(auth(org.token)).send({ name: 'Reds' });
    const t2 = await request(app).post(`/api/tournaments/${tid}/teams`).set(auth(org.token)).send({ name: 'Blues' });
    for (const [team, cap] of [[t1, c1], [t2, c2]] as const) {
      const inv = await request(app).post(`/api/tournaments/${tid}/invitations`).set(auth(org.token)).send({ role: 'captain', teamId: team.body.data._id });
      await request(app).post('/api/invitations/accept').set(auth(cap.token)).send({ token: inv.body.data.token }).expect(200);
    }
    const players = [{ name: 'Star One', age: 25, category: 'Marquee' }, { name: 'Mid Two', age: 22, category: 'Set 1' }, { name: 'Mid Three', age: 23, category: 'Set 2' }];
    await request(app).post(`/api/tournaments/${tid}/auction/start`).set(auth(org.token)).expect(409); // no sheet yet
    await request(app).post(`/api/tournaments/${tid}/auction/players`).set(auth(org.token)).send({ players, baseBids: { marquee: 100, set1: 50, set2: 20 }, initialPurse: 300 }).expect(201);
    const st = await request(app).post(`/api/tournaments/${tid}/auction/start`).set(auth(org.token)).expect(200);
    const aid = st.body.data.id as string;
    const view = (tok: string) => request(app).get(`/api/auctions/${aid}`).set(auth(tok)).expect(200).then((r) => r.body.data);

    await request(app).post(`/api/auctions/${aid}/next`).set(auth(c1.token)).expect(403); // only the organizer draws
    await request(app).post(`/api/auctions/${aid}/next`).set(auth(org.token)).expect(200);
    let v = await view(org.token);
    expect(v.lot.name).toBe('Star One');
    expect(v.lot.nextBid).toBe(100);
    await request(app).post(`/api/auctions/${aid}/bids`).set(auth(org.token)).send({}).expect(403); // organizer is not a captain
    await request(app).post(`/api/auctions/${aid}/bids`).set(auth(c1.token)).send({ amount: 105 }).expect(422);
    await request(app).post(`/api/auctions/${aid}/bids`).set(auth(c1.token)).send({}).expect(201);
    await request(app).post(`/api/auctions/${aid}/bids`).set(auth(c1.token)).send({}).expect(422); // already leading
    await request(app).post(`/api/auctions/${aid}/bids`).set(auth(c2.token)).send({}).expect(201); // 110
    v = await view(c1.token);
    expect(v.lot.highBid).toBe(110);
    expect(v.bids).toHaveLength(2);

    // pause blocks bidding
    await request(app).post(`/api/auctions/${aid}/pause`).set(auth(org.token)).expect(200);
    await request(app).post(`/api/auctions/${aid}/bids`).set(auth(c1.token)).send({}).expect(409);
    await request(app).post(`/api/auctions/${aid}/resume`).set(auth(org.token)).expect(200);

    await request(app).post(`/api/auctions/${aid}/back-off`).set(auth(c2.token)).expect(422); // leader cannot back off
    const bo = await request(app).post(`/api/auctions/${aid}/back-off`).set(auth(c1.token)).expect(200);
    expect(bo.body.data.settled).toMatchObject({ outcome: 'sold', amount: 110 }); // everyone else is out: auto-sold to Blues

    v = await view(org.token);
    const blues = v.teams.find((t: any) => t.name === 'Blues');
    expect(blues.purse).toBe(190);
    const sq = v.squads.find((s: any) => s.name === 'Blues');
    expect(sq.players.some((p: any) => p.name === 'Star One' && p.price === 110)).toBe(true);
    expect(v.pool.find((p: any) => p.name === 'Star One')).toMatchObject({ state: 'sold', teamName: 'Blues', price: 110 });
    // purses are visible to the organizer and captains; spectators do not get them
    const spectator = await user('Spectator');
    expect((await view(spectator.token)).teams.find((t: any) => t.name === 'Blues').purse).toBeNull();
    expect((await view(c1.token)).teams.find((t: any) => t.name === 'Blues').purse).toBe(190);

    // draw Set 1, nobody bids, both back off -> unsold
    await request(app).post(`/api/auctions/${aid}/next`).set(auth(org.token)).expect(200);
    await request(app).post(`/api/auctions/${aid}/back-off`).set(auth(c1.token)).expect(200);
    const bo2 = await request(app).post(`/api/auctions/${aid}/back-off`).set(auth(c2.token)).expect(200);
    expect(bo2.body.data.settled.outcome).toBe('unsold');
    v = await view(org.token);
    expect(v.pool.find((p: any) => p.name === 'Mid Two').state).toBe('pending'); // last of its set: comes back once
    await request(app).post(`/api/auctions/${aid}/next`).set(auth(org.token)).expect(200);
    expect(((await view(org.token)).lot).name).toBe('Mid Two');
    await request(app).post(`/api/auctions/${aid}/back-off`).set(auth(c1.token)).expect(200);
    await request(app).post(`/api/auctions/${aid}/back-off`).set(auth(c2.token)).expect(200); // second time: stays unsold
    await request(app).post(`/api/auctions/${aid}/next`).set(auth(org.token)).expect(200); // Mid Three, Set 2 (base 20)
    await request(app).post(`/api/auctions/${aid}/close-lot`).set(auth(org.token)).expect(404); // the close-lot action is gone
    await request(app).post(`/api/auctions/${aid}/assign-lot`).set(auth(org.token)).expect(409); // no bids -> nobody to assign to
    await request(app).post(`/api/auctions/${aid}/bids`).set(auth(c1.token)).send({}).expect(201); // Reds lead at 20
    await request(app).post(`/api/auctions/${aid}/assign-lot`).set(auth(c2.token)).expect(403); // only the organizer
    const as = await request(app).post(`/api/auctions/${aid}/assign-lot`).set(auth(org.token)).expect(200); // c2 has not backed off yet
    expect(as.body.data).toMatchObject({ outcome: 'sold', amount: 20 });
    await request(app).post(`/api/auctions/${aid}/assign-lot`).set(auth(org.token)).expect(409); // lot already resolved
    v = await view(org.token);
    expect(v.pool.find((p: any) => p.name === 'Mid Three')).toMatchObject({ state: 'sold', teamName: 'Reds', price: 20 });
    expect(v.status).toBe('completed');
    expect(v.stats).toMatchObject({ sold: 2, unsold: 1, pending: 0, totalSpent: 130 });

    // re-auction the unsold players reopens it
    const re = await request(app).post(`/api/auctions/${aid}/reauction-unsold`).set(auth(org.token)).expect(200);
    expect(re.body.data.requeued).toBe(1);
    v = await view(org.token);
    expect(v.status).toBe('live');
    expect(v.stats.pending).toBe(1);
    await request(app).post(`/api/auctions/${aid}/reauction-unsold`).set(auth(c1.token)).expect(403);

    const csv = await request(app).get(`/api/auctions/${aid}/export.csv`).set(auth(org.token)).expect(200);
    expect(csv.text).toContain('Star One,25,marquee,100,sold,Blues,110');
    await request(app).get(`/api/auctions/${aid}/export.csv`).set(auth(c1.token)).expect(403);
  });
});

d('auction player cards', () => {
  it('serves card data, and only the organizer can set or remove a photo', async () => {
    const org = await user('Card Org');
    const other = await user('Card Bystander');
    const tid = await setupTournament(org, { name: 'Card Cup', auctionEnabled: true, captainCount: 2 });
    const players = [{ name: 'Card Star', age: 25, category: 'Marquee' }, { name: 'Card Mid', age: 22, category: 'Set 1' }];
    await request(app).post(`/api/tournaments/${tid}/auction/players`).set(auth(org.token)).send({ players, baseBids: { marquee: 100, set1: 50, set2: 20 }, initialPurse: 300 }).expect(201);
    const setup = await request(app).get(`/api/tournaments/${tid}/auction-status`).set(auth(org.token)).expect(200);
    const aid = setup.body.data.auction.id as string;
    const pool = () => request(app).get(`/api/auctions/${aid}`).set(auth(org.token)).expect(200).then((r) => r.body.data.pool as any[]);
    const star = (await pool()).find((p) => p.name === 'Card Star')!;
    expect(star.hasPhoto).toBe(false);

    const card = await request(app).get(`/api/auctions/${aid}/cards/${star.playerId}`).set(auth(org.token)).expect(200);
    expect(card.body.data).toMatchObject({ name: 'Card Star', age: 25, category: 'marquee', photo: null, career: null, state: 'pending' });

    const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBD';
    const put = (tok: string, body: unknown) => request(app).put(`/api/auctions/${aid}/players/${star.playerId}/photo`).set(auth(tok)).send(body as object);
    await put(other.token, { data: jpeg }).expect(403);                                  // not the organizer
    await put(org.token, { data: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }).expect(400); // only JPEG
    await put(org.token, { data: 'data:image/jpeg;base64,' + 'A'.repeat(150_001) }).expect(400); // too large
    await put(org.token, { data: jpeg }).expect(200);

    expect((await pool()).find((p) => p.playerId === star.playerId)!.hasPhoto).toBe(true);
    const again = await request(app).get(`/api/auctions/${aid}/cards/${star.playerId}`).set(auth(org.token)).expect(200);
    expect(again.body.data.photo).toBe(jpeg);

    await request(app).put(`/api/auctions/${aid}/players/${'0'.repeat(24)}/photo`).set(auth(org.token)).send({ data: jpeg }).expect(404); // not in this auction
    await request(app).delete(`/api/auctions/${aid}/players/${star.playerId}/photo`).set(auth(other.token)).expect(403);
    await request(app).delete(`/api/auctions/${aid}/players/${star.playerId}/photo`).set(auth(org.token)).expect(200);
    expect((await pool()).find((p) => p.playerId === star.playerId)!.hasPhoto).toBe(false);
  });
});

d('auction team card looks', () => {
  it('lets each captain pick a look, never the same as another team, and shows it on bought players', async () => {
    const org = await user('Look Org');
    const c1 = await user('Look Captain One');
    const c2 = await user('Look Captain Two');
    const tid = await setupTournament(org, { name: 'Look Cup', auctionEnabled: true, captainCount: 2 });
    const teams: any[] = [];
    for (const [name, cap] of [['Reds', c1], ['Blues', c2]] as const) {
      const t = await request(app).post(`/api/tournaments/${tid}/teams`).set(auth(org.token)).send({ name });
      const inv = await request(app).post(`/api/tournaments/${tid}/invitations`).set(auth(org.token)).send({ role: 'captain', teamId: t.body.data._id });
      await request(app).post('/api/invitations/accept').set(auth(cap.token)).send({ token: inv.body.data.token }).expect(200);
      teams.push(t.body.data);
    }
    await request(app).post(`/api/tournaments/${tid}/auction/players`).set(auth(org.token)).send({ players: [{ name: 'Look Star', age: 25, category: 'Marquee' }], baseBids: { marquee: 100, set1: 50, set2: 20 }, initialPurse: 300 }).expect(201);
    const aid = (await request(app).get(`/api/tournaments/${tid}/auction-status`).set(auth(org.token)).expect(200)).body.data.auction.id as string;
    const pick = (tok: string, teamId: string, theme: string | null) => request(app).put(`/api/auctions/${aid}/teams/${teamId}/card-theme`).set(auth(tok)).send({ theme });

    await pick(c1.token, teams[0]._id, 'crimson').expect(200);
    await pick(c2.token, teams[1]._id, 'crimson').expect(409);   // already taken by Reds
    await pick(c2.token, teams[0]._id, 'emerald').expect(403);   // not their team
    await pick(c2.token, teams[1]._id, 'not-a-look').expect(400);
    await pick(c1.token, teams[0]._id, 'crimson').expect(200);   // re-picking your own is fine
    await pick(c2.token, teams[1]._id, 'emerald').expect(200);
    await pick(org.token, teams[1]._id, 'sky').expect(200);      // organizer may change any team

    const view = await request(app).get(`/api/auctions/${aid}`).set(auth(org.token)).expect(200);
    expect(Object.fromEntries(view.body.data.teams.map((t: any) => [t.name, t.cardTheme]))).toEqual({ Reds: 'crimson', Blues: 'sky' });
    await pick(c1.token, teams[0]._id, null).expect(200);        // clearing frees it
    await pick(c2.token, teams[1]._id, 'crimson').expect(200);
  });
});
