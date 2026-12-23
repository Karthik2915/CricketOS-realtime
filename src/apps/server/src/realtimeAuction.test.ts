// Live auction end to end: real MongoDB (TEST_MONGO_URI), real HTTP server, real Socket.IO clients.
import http from 'node:http';
import mongoose from 'mongoose';
import request from 'supertest';
import { io as connect, Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const URI = process.env.TEST_MONGO_URI;
const d = URI ? describe : describe.skip;

d('realtime auction', () => {
  let server: http.Server, url: string, close: () => Promise<void>;
  const sockets: Socket[] = [];
  beforeAll(async () => {
    await mongoose.connect(URI!.replace(/\/?(\?.*)?$/, (_m, q) => `/cricketos_rt_${Date.now()}${q ?? ''}`));
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
    const { createApp } = await import('./app.js');
    const rt = await import('./realtime.js');
    server = http.createServer(createApp());
    rt.initRealtime(server);
    close = rt.closeRealtime;
    await new Promise<void>((r) => server.listen(0, r));
    url = `http://localhost:${(server.address() as any).port}`;
  });
  afterAll(async () => {
    sockets.forEach((s) => s.close());
    await close?.();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('delivers bids to everyone, survives races and reconnects, and sells once', async () => {
    const { Auction, Player, Team, Tournament, Bid, PurseLedger } = await import('./models.js');
    const user = async (name: string) => {
      const r = await request(url).post('/api/auth/register').send({ name, email: `${name}${Date.now()}@example.com`, password: 'correct-horse-battery' });
      return { id: r.body.data.user.id as string, token: r.body.data.access as string };
    };
    const [org, a, b, c, outsider] = await Promise.all(['org', 'capa', 'capb', 'capc', 'outsider'].map(user));
    const made = await request(url).post('/api/tournaments').set('Authorization', `Bearer ${org.token}`).send({ name: 'RT Cup', city: 'Chennai', ground: 'Main', organizerName: 'Org', organizerContact: '9999999999', oversPerInnings: 2, status: 'draft' });
    const tid = made.body.data._id;
    await Tournament.updateOne({ _id: tid }, { visibility: 'private' });
    const teams = [];
    for (const [i, u] of [a, b, c].entries()) teams.push(await Team.create({ tournamentId: tid, name: `T${i}`, captainUserId: u.id, purse: 1000 }));
    const player = await Player.create({ fullName: 'Star', normalizedName: 'star' });
    const auction = await Auction.create({ tournamentId: tid, name: 'A', status: 'live', pool: [{ playerId: player._id, age: 20, category: 'marquee', basePrice: 100 }] });
    const post = (u: { token: string }, path: string, body: object = {}) => request(url).post(`/api/auctions/${auction.id}/${path}`).set('Authorization', `Bearer ${u.token}`).send(body);
    const get = async (u: { token: string }, path = '') => (await request(url).get(`/api/auctions/${auction.id}${path}`).set('Authorization', `Bearer ${u.token}`)).body.data;
    const join = (u: { token: string }) => new Promise<{ ok: boolean; events: any[]; s: Socket }>((resolve) => {
      const s = connect(url, { auth: { token: u.token }, transports: ['websocket'], forceNew: true });
      sockets.push(s);
      const events: any[] = [];
      s.on('auction:event', (e) => events.push(e));
      s.on('connect', () => s.emit('auction:join', auction.id, (ok: boolean) => resolve({ ok, events, s })));
    });
    const wait = () => new Promise((r) => setTimeout(r, 200));

    const [o, sa, sb, sc, x] = await Promise.all([org, a, b, c, outsider].map(join));
    expect([o.ok, sa.ok, sb.ok, sc.ok, x.ok]).toEqual([true, true, true, true, false]);
    expect((await post(org, 'next')).status).toBe(200);
    const before = (await get(b, '/version')).version;
    expect((await post(a, 'bids', { amount: 100, playerId: String(player._id) })).status).toBe(201);
    await wait();
    for (const w of [o, sa, sb, sc]) expect(w.events.filter((e) => e.type === 'bid.placed')).toHaveLength(1);
    expect(x.events).toHaveLength(0);
    expect((await get(b, '/version')).version).not.toBe(before);

    // invalid, stale-player and simultaneous bids
    expect((await post(b, 'bids', { amount: 100 })).status).toBe(422);
    expect((await post(b, 'bids', { playerId: 'f'.repeat(24) })).status).toBe(409);
    const step = (await get(b)).lot.nextBid;
    sc.s.disconnect();
    const race = await Promise.all([post(b, 'bids', { amount: step }), post(c, 'bids', { amount: step })]);
    expect(race.map((r) => r.status).filter((s) => s === 201)).toHaveLength(1);
    await wait();
    expect(o.events.filter((e) => e.type === 'bid.placed')).toHaveLength(2);
    expect(await Bid.countDocuments({ auctionId: auction._id })).toBe(2);

    // a reconnecting (or brand new) participant reads the latest state
    const again = await join(c);
    expect(again.ok).toBe(true);
    const room = await get(c);
    expect(room.lot.highBid).toBe(step);
    expect(room.bids.map((r: any) => r.amount)).toEqual([step, 100]);

    // two simultaneous sells: one sale, one debit
    const sells = await Promise.all([post(org, 'assign-lot'), post(org, 'assign-lot')]);
    expect(sells.filter((r) => r.status === 200)).toHaveLength(1);
    await wait();
    expect(again.events.filter((e) => e.type === 'lot.sold')).toHaveLength(1);
    expect(await PurseLedger.countDocuments({ auctionId: auction._id })).toBe(1);
    const after = await get(a);
    expect(after.pool[0]).toMatchObject({ state: 'sold', price: step });
    expect(after.teams.reduce((n: number, t: any) => n + t.purse, 0)).toBe(3000 - step);
    expect(after.squads.flatMap((s: any) => s.players)).toHaveLength(1);
  }, 30_000);
});
