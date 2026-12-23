import { describe, expect, it } from 'vitest';
import { roundRobin, schedule, semiFinals } from './fixtures.js';

const pairKey = (a: string, b: string) => [a, b].sort().join('-');

describe('roundRobin', () => {
  it('plays every pair exactly once with an even number of teams', () => {
    const p = roundRobin(['A', 'B', 'C', 'D']);
    expect(p).toHaveLength(6);
    expect(new Set(p.map((x) => pairKey(x.a, x.b))).size).toBe(6);
  });

  it('never has a team twice in one round', () => {
    for (const n of [4, 5, 6, 7, 8]) {
      const ids = Array.from({ length: n }, (_, i) => `T${i}`);
      const byRound = new Map<number, string[]>();
      for (const x of roundRobin(ids)) byRound.set(x.round, [...(byRound.get(x.round) ?? []), x.a, x.b]);
      for (const teams of byRound.values()) expect(new Set(teams).size).toBe(teams.length);
    }
  });

  it('gives an odd group a bye each round and still meets every pair once', () => {
    const p = roundRobin(['A', 'B', 'C', 'D', 'E']);
    expect(p).toHaveLength(10);
    expect(new Set(p.map((x) => pairKey(x.a, x.b))).size).toBe(10);
    expect(Math.max(...p.map((x) => x.round))).toBe(5);
  });

  it('double round robin repeats every pair with home and away swapped', () => {
    const p = roundRobin(['A', 'B', 'C', 'D'], 2);
    expect(p).toHaveLength(12);
    const dir = new Map<string, string[]>();
    for (const x of p) dir.set(pairKey(x.a, x.b), [...(dir.get(pairKey(x.a, x.b)) ?? []), `${x.a}>${x.b}`]);
    for (const v of dir.values()) { expect(v).toHaveLength(2); expect(v[0]).not.toBe(v[1]); }
  });

  it('handles tiny and duplicate input', () => {
    expect(roundRobin(['A'])).toEqual([]);
    expect(roundRobin(['A', 'A', 'B'])).toHaveLength(1);
  });
});

describe('schedule', () => {
  const start = new Date('2026-11-07T04:30:00Z'); // a Saturday in India
  const pairings = roundRobin(['A', 'B', 'C', 'D']);

  it('packs matchesPerDay into slots and moves to the next day', () => {
    const { fixtures, warnings } = schedule(pairings, { startAt: start, matchesPerDay: 2, slotMinutes: 90 });
    expect(fixtures[0].scheduledAt.toISOString()).toBe('2026-11-07T04:30:00.000Z');
    expect(fixtures[1].scheduledAt.toISOString()).toBe('2026-11-07T06:00:00.000Z');
    expect(fixtures[2].scheduledAt.toISOString()).toBe('2026-11-08T04:30:00.000Z');
    expect(fixtures.at(-1)!.day).toBe(3);
    expect(warnings).toEqual([]); // 2 a day with 4 teams: nobody plays twice
  });

  it('warns when a team has to play twice in a day', () => {
    const { warnings } = schedule(pairings, { startAt: start, matchesPerDay: 3, slotMinutes: 60 });
    expect(warnings[0]).toMatch(/more than once/);
  });

  it('only uses the chosen weekdays', () => {
    // Saturday and Sunday only, starting on a Wednesday.
    const wed = new Date('2026-11-04T04:30:00Z');
    const { fixtures } = schedule(pairings, { startAt: wed, matchesPerDay: 2, slotMinutes: 90, daysOfWeek: [6, 0], timezone: 'Asia/Kolkata' });
    const days = new Set(fixtures.map((f) => f.scheduledAt.toISOString().slice(0, 10)));
    expect([...days]).toEqual(['2026-11-07', '2026-11-08', '2026-11-14']);
  });

  it('rejects nonsense options', () => {
    expect(() => schedule(pairings, { startAt: start, matchesPerDay: 0, slotMinutes: 60 })).toThrow();
    expect(() => schedule(pairings, { startAt: start, matchesPerDay: 1, slotMinutes: 0 })).toThrow();
    expect(() => schedule(pairings, { startAt: start, matchesPerDay: 1, slotMinutes: 60, daysOfWeek: [9] })).toThrow();
  });
});

describe('semiFinals', () => {
  it('pairs 1v4 and 2v3', () => {
    const s = semiFinals(['A', 'B', 'C', 'D', 'E']);
    expect([s[0].a, s[0].b, s[1].a, s[1].b]).toEqual(['A', 'D', 'B', 'C']);
  });
  it('needs four teams', () => expect(() => semiFinals(['A', 'B', 'C'])).toThrow());
});
