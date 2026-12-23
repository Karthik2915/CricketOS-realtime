import { describe, expect, it } from 'vitest';
import { activeCategory, evaluateLot, parseCategory, returnUnsold } from './auctionRules.js';

const cfg = { increment: 10, maxSquad: 15 };
const team = (id: string, purse = 1000, squad = 0, captain = true) => ({ _id: id, captainUserId: captain ? `u${id}` : undefined, purse, squad: new Array(squad).fill('p') });
const auction = (lot: object, base = 50) => ({ config: cfg, pool: [{ playerId: 'P', basePrice: base, category: 'set1', age: 24 }], currentLot: { playerId: 'P', highBid: 0, backedOff: [], ...lot } });
const ids = (ts: any[]) => ts.map((t) => String(t._id));

describe('parseCategory', () => {
  it('accepts common spellings', () => {
    expect(parseCategory('Marquee')).toBe('marquee');
    expect(parseCategory(' Set 1 ')).toBe('set1');
    expect(parseCategory('SET-2')).toBe('set2');
    expect(parseCategory('set3')).toBeNull();
    expect(parseCategory(undefined)).toBeNull();
  });
});

describe('activeCategory', () => {
  const pool = (m: string, s1: string, s2: string) => [{ category: 'marquee', state: m }, { category: 'set1', state: s1 }, { category: 'set2', state: s2 }];
  it('opens the next category only when the previous is fully resolved', () => {
    expect(activeCategory(pool('pending', 'pending', 'pending'))).toBe('marquee');
    expect(activeCategory(pool('sold', 'pending', 'pending'))).toBe('set1');
    expect(activeCategory(pool('unsold', 'sold', 'pending'))).toBe('set2');
    expect(activeCategory(pool('sold', 'sold', 'sold'))).toBeNull();
  });
});

describe('evaluateLot', () => {
  const teams = [team('A'), team('B'), team('C')];
  it('first bid is the category base, then +10', () => {
    expect(evaluateLot(auction({}), teams).next).toBe(50);
    expect(evaluateLot(auction({ highBid: 50, highTeamId: 'A' }), teams).next).toBe(60);
    expect(evaluateLot(auction({ highBid: 120, highTeamId: 'B' }), teams).next).toBe(130);
  });
  it('waits on everyone before any bid', () => {
    expect(ids(evaluateLot(auction({}), teams).waiting)).toEqual(['A', 'B', 'C']);
  });
  it('does not wait on the leader or on captains who backed off', () => {
    const ev = evaluateLot(auction({ highBid: 50, highTeamId: 'A', backedOff: ['B'] }), teams);
    expect(ids(ev.waiting)).toEqual(['C']);
  });
  it('sells (waiting empty) once all others backed off', () => {
    expect(evaluateLot(auction({ highBid: 50, highTeamId: 'A', backedOff: ['B', 'C'] }), teams).waiting).toHaveLength(0);
  });
  it('an outbid captain who did not back off is waited on again', () => {
    expect(ids(evaluateLot(auction({ highBid: 60, highTeamId: 'B', backedOff: ['C'] }), teams).waiting)).toEqual(['A']);
  });
  it('captains who cannot afford the next bid or have a full squad are not waited on', () => {
    const ts = [team('A'), team('B', 55), team('C', 1000, 15), team('D', 1000, 0, false)];
    const ev = evaluateLot(auction({ highBid: 50, highTeamId: 'A' }), ts);
    expect(ev.waiting).toHaveLength(0); // B needs 60, C is full, D has no captain
  });
  it('with no bids and everyone backed off nobody is left (lot goes unsold)', () => {
    const ev = evaluateLot(auction({ backedOff: ['A', 'B', 'C'] }), teams);
    expect(ev.waiting).toHaveLength(0);
    expect(ev.leader).toBeNull();
  });
});

describe('returnUnsold: unsold players return after their set, before the next set', () => {
  const P = (category: string, state: string, returned = false) => ({ category, state, returned });
  it('keeps them out while others in the set are still pending', () => {
    const pool = [P('marquee', 'unsold'), P('marquee', 'pending'), P('set1', 'pending')];
    expect(returnUnsold(pool, 'marquee')).toBe(0);
    expect(activeCategory(pool)).toBe('marquee');
    expect(pool[0].state).toBe('unsold');
  });
  it('brings them back once the set has nothing pending, and marquee reopens before set1', () => {
    const pool = [P('marquee', 'unsold'), P('marquee', 'sold'), P('set1', 'pending'), P('set2', 'pending')];
    expect(returnUnsold(pool, 'marquee')).toBe(1);
    expect(pool[0]).toMatchObject({ state: 'pending', returned: true });
    expect(activeCategory(pool)).toBe('marquee');          // set1 does not open yet
  });
  it('only returns the finished set, and each player only once', () => {
    const pool = [P('marquee', 'sold'), P('set1', 'unsold'), P('set1', 'unsold', true), P('set2', 'unsold')];
    expect(returnUnsold(pool, 'marquee')).toBe(0);         // nothing unsold in marquee
    expect(returnUnsold(pool, 'set1')).toBe(1);            // the one who already returned stays unsold
    expect(pool.map((p) => p.state)).toEqual(['sold', 'pending', 'unsold', 'unsold']);
  });
  it('the next set opens only after the returned players are resolved again', () => {
    const pool = [P('marquee', 'unsold'), P('set1', 'pending')];
    returnUnsold(pool, 'marquee');
    expect(activeCategory(pool)).toBe('marquee');
    pool[0].state = 'unsold';                              // second time unsold: stays
    expect(returnUnsold(pool, 'marquee')).toBe(0);
    expect(activeCategory(pool)).toBe('set1');
  });
});
