// Route-level tests for lot resolution (auto-assign when everyone else backs off, organizer "assign to highest bidder",
// and the removal of "close lot"). They run the real routes and settleLot against a small in-memory stand-in for the
// Mongo models, so they need no database.
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const state: any = { auction: null, teams: [], bids: [], ledger: [] };
  const oidOf = (v: any) => String(v);
  const q = (v: any) => { const p: any = Promise.resolve(v); p.session = () => p; p.select = () => p; p.sort = () => p; p.lean = () => p; return p; };
  return { state, oidOf, q };
});

vi.mock('./config.js', async (orig) => ({ ...(await orig<any>()), config: { ...(await orig<any>()).config, USE_TRANSACTIONS: false } }));
vi.mock('./realtime.js', () => ({ emitAuction: vi.fn() }));
vi.mock('./auth.js', () => ({
  requireAuth: (req: any, _res: any, next: any) => { req.user = { id: String(req.headers['x-user']) }; next(); },
  optionalAuth: (_r: any, _s: any, n: any) => n(),
  isOrganizer: async () => false,
  assertOrganizer: async (u: any) => { const { HttpError } = await import('./http.js'); if (u.id !== 'org') throw new HttpError(403, 'FORBIDDEN', 'Organizer only'); },
}));
vi.mock('./models.js', () => {
  const { state, q, oidOf } = h;
  const Auction = {
    findById: () => q(state.auction),
    findOneAndUpdate: (f: any, u: any) => {
      const a = state.auction, l = a.currentLot ?? {};
      if (f.status && a.status !== f.status) return q(null);
      if (f['currentLot.playerId'] && typeof f['currentLot.playerId'] !== 'object' && oidOf(l.playerId) !== oidOf(f['currentLot.playerId'])) return q(null);
      if ('currentLot.highBid' in f && (l.highBid ?? 0) !== f['currentLot.highBid']) return q(null);
      if (f['currentLot.backedOff']?.$ne && (l.backedOff ?? []).map(oidOf).includes(oidOf(f['currentLot.backedOff'].$ne))) return q(null);
      if (f['currentLot.highTeamId']?.$ne && oidOf(l.highTeamId) === oidOf(f['currentLot.highTeamId'].$ne)) return q(null);
      if (u.$set) for (const [k, v] of Object.entries<any>(u.$set)) { if (k.startsWith('currentLot.')) { a.currentLot ??= {}; a.currentLot[k.slice(11)] = v; } else a[k] = v; }
      if (u.$inc) for (const [k, v] of Object.entries<any>(u.$inc)) a.currentLot[k.slice(11)] = (a.currentLot[k.slice(11)] ?? 0) + v;
      if (u.$addToSet) for (const [k, v] of Object.entries<any>(u.$addToSet)) { const arr = (a.currentLot[k.slice(11)] ??= []); if (!arr.map(oidOf).includes(oidOf(v))) arr.push(v); }
      if (u.$push) { /* selectionHistory not needed */ }
      return q(a);
    },
  };
  const Team = {
    find: () => q(state.teams),
    findOne: (f: any) => q(state.teams.find((t: any) => oidOf(t.captainUserId) === oidOf(f.captainUserId)) ?? null),
    updateOne: (f: any, u: any) => {
      const t = state.teams.find((x: any) => oidOf(x._id) === oidOf(f._id));
      if (!t || t.purse < f.purse.$gte) return Promise.resolve({ modifiedCount: 0 });
      t.purse += u.$inc.purse; if (!t.squad.map(oidOf).includes(oidOf(u.$addToSet.squad))) t.squad.push(u.$addToSet.squad);
      return Promise.resolve({ modifiedCount: 1 });
    },
  };
  const sink = (list: any[]) => ({ create: async (d: any) => { list.push(d); return d; } });
  return { Auction, Team, Bid: sink(state.bids), PurseLedger: sink(state.ledger), AuditLog: sink([]), HistoricalPerformance: {}, Player: {}, PlayerPhoto: {}, Tournament: {} };
});
vi.mock('./access.js', () => ({ isPublic: () => true, loadViewableAuction: vi.fn(), loadViewableTournament: vi.fn() }));
vi.mock('./seasonService.js', () => ({ captainNames: vi.fn(), playerHistoryByName: vi.fn(), seasonRow: vi.fn(), summarizeCareer: vi.fn(), visibleRows: vi.fn() }));
vi.mock('./auctionLifecycle.js', () => ({ captainStatus: vi.fn(), ensureSetupAuction: vi.fn(), goLive: vi.fn() }));

import { auctions } from './auctions.js';
import { errorHandler } from './http.js';

const ID = (n: number) => String(n).padStart(24, '0');
const app = express();
app.use(express.json());
app.use('/api', auctions);
app.use(errorHandler);
const AID = ID(1), P1 = ID(100);
const post = (path: string, user: string, body: any = {}) => request(app).post(`/api/auctions/${AID}/${path}`).set('x-user', user).send(body);

function setup(teamCount: number, purse = 1000) {
  const names = ['A', 'B', 'C', 'D'];
  h.state.teams = Array.from({ length: teamCount }, (_, i) => ({ _id: ID(10 + i), name: names[i], captainUserId: `cap${names[i]}`, purse, squad: [] }));
  h.state.bids.length = 0; h.state.ledger.length = 0;
  h.state.auction = {
    id: AID, _id: AID, tournamentId: ID(2), status: 'live',
    config: { increment: 10, maxSquad: 15, minSquad: 0, baseBids: { marquee: 100 } },
    pool: [{ playerId: P1, category: 'marquee', basePrice: 100, state: 'pending' }, { playerId: ID(101), category: 'marquee', basePrice: 100, state: 'pending' }],
    currentLot: { playerId: P1, highBid: 0, bidVersion: 0, backedOff: [] },
    save: async () => {},
  };
}
const item = () => h.state.auction.pool[0];

describe('lot resolution', () => {
  beforeEach(() => setup(3));

  it('auto-assigns to the highest bidder as soon as every other captain backs off', async () => {
    await post('bids', 'capA').expect(201);   // 100
    await post('bids', 'capB').expect(201);   // 110
    const first = await post('back-off', 'capA').expect(200);
    expect(first.body.data.settled).toBeNull();            // C is still deciding: not sold yet
    expect(item().state).toBe('pending');
    const last = await post('back-off', 'capC').expect(200);
    expect(last.body.data.settled).toMatchObject({ outcome: 'sold', amount: 110 });
    expect(item()).toMatchObject({ state: 'sold', soldTeamId: ID(11), soldPrice: 110 });
    expect(h.state.teams[1]).toMatchObject({ purse: 890, squad: [P1] });
    expect(h.state.auction.currentLot).toEqual({});
  });

  it('auto-assigns when the last remaining captain backs off before anyone else bids again', async () => {
    await post('back-off', 'capC').expect(200);
    await post('bids', 'capA').expect(201);
    const r = await post('back-off', 'capB').expect(200);
    expect(r.body.data.settled).toMatchObject({ outcome: 'sold', amount: 100 });
    expect(item()).toMatchObject({ state: 'sold', soldTeamId: ID(10) });
  });

  it('an outbid captain who did not back off keeps the lot open', async () => {
    await post('bids', 'capA').expect(201);
    await post('bids', 'capB').expect(201);
    await post('back-off', 'capC').expect(200);
    expect(item().state).toBe('pending');                   // A was outbid but is still in
  });

  it('auto-assigns when the only rival can no longer afford the next bid', async () => {
    setup(2, 1000); h.state.teams[1].purse = 105;
    const r = await post('bids', 'capA').expect(201);       // 100; B (105) cannot pay 110
    expect(r.body.data.sold).toBe(true);
    expect(item()).toMatchObject({ state: 'sold', soldTeamId: ID(10), soldPrice: 100 });
  });

  it('with no bids, everyone backing off makes it unsold', async () => {
    await post('back-off', 'capA').expect(200); await post('back-off', 'capB').expect(200);
    const r = await post('back-off', 'capC').expect(200);
    expect(r.body.data.settled.outcome).toBe('unsold');
    expect(item().state).toBe('unsold');
  });

  it('organizer can assign to the highest bidder without waiting for the rest', async () => {
    await post('bids', 'capA').expect(201);
    await post('bids', 'capC').expect(201);                 // 110, B has not decided
    await post('assign-lot', 'capA').expect(403);           // captains cannot
    const r = await post('assign-lot', 'org').expect(200);
    expect(r.body.data).toMatchObject({ outcome: 'sold', amount: 110, teamId: ID(12) });
    expect(item()).toMatchObject({ state: 'sold', soldTeamId: ID(12), soldPrice: 110 });
    expect(h.state.teams[2]).toMatchObject({ purse: 890, squad: [P1] });
    expect(h.state.teams[0].purse).toBe(1000);              // the outbid captain pays nothing
    expect(h.state.ledger).toHaveLength(1);
    await post('assign-lot', 'org').expect(409);            // already resolved
  });

  it('assign-lot refuses when there is no bid, and cannot mark a lot unsold', async () => {
    const r = await post('assign-lot', 'org').expect(409);
    expect(r.body.error?.code ?? r.body.code).toBe('NO_BIDS');
    expect(item().state).toBe('pending');
  });

  it('the close-lot endpoint no longer exists', async () => {
    await post('close-lot', 'org').expect(404);
  });
});

describe('unsold button', () => {
  beforeEach(() => setup(2));
  const pool = () => h.state.auction.pool;
  const drawNext = () => { h.state.auction.currentLot = { playerId: pool().find((p: any) => p.state === 'pending').playerId, highBid: 0, bidVersion: 0, backedOff: [] }; };

  it('only the organizer can mark unsold', async () => {
    await post('unsold-lot', 'capA').expect(403);
    expect(item().state).toBe('pending');
  });

  it('marks unsold (discarding bids, no purse change) and the player returns once the rest of the set is resolved', async () => {
    await post('bids', 'capA').expect(201);
    await post('unsold-lot', 'org').expect(200);
    expect(item()).toMatchObject({ state: 'unsold' });          // second marquee player is still pending
    expect(item().soldTeamId).toBeUndefined();
    expect(h.state.teams[0]).toMatchObject({ purse: 1000, squad: [] });
    expect(h.state.ledger).toHaveLength(0);

    drawNext();                                                  // second player: sold to B
    await post('bids', 'capB').expect(201);
    await post('assign-lot', 'org').expect(200);
    expect(pool()[1].state).toBe('sold');
    expect(item()).toMatchObject({ state: 'pending', returned: true }); // set is done -> first player is back
  });

  it('a returned player who goes unsold again stays unsold', async () => {
    await post('unsold-lot', 'org').expect(200);                 // P1 unsold
    drawNext();                                                  // P2
    await post('unsold-lot', 'org').expect(200);                 // P2 unsold, set resolved -> both return
    expect(pool().map((p: any) => p.state)).toEqual(['pending', 'pending']);
    expect(h.state.auction.status).toBe('live');
    drawNext(); await post('unsold-lot', 'org').expect(200);
    drawNext(); await post('unsold-lot', 'org').expect(200);
    expect(pool().map((p: any) => p.state)).toEqual(['unsold', 'unsold']);
    expect(h.state.auction.status).toBe('completed');
  });

  it('only returns players from the finished set, not other sets', async () => {
    pool().push({ playerId: ID(102), category: 'set1', basePrice: 50, state: 'pending' });
    pool()[1].state = 'sold';
    await post('unsold-lot', 'org').expect(200);                 // last marquee player
    expect(item().state).toBe('pending');
    expect(pool()[2].state).toBe('pending');
  });
});
