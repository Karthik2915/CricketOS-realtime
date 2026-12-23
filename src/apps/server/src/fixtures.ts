/**
 * Automatic fixtures. Pure functions only: no database, so they are easy to test and to preview.
 *
 * Round robin uses the circle method: fix one team, rotate the rest. Every team plays once per round
 * and meets every other team exactly once per leg. With an odd number of teams one team sits out each round (a bye).
 */

export interface Pairing { a: string; b: string; round: number }

export function roundRobin(teamIds: string[], legs: 1 | 2 = 1): Pairing[] {
  const ids = [...new Set(teamIds)];
  if (ids.length < 2) return [];
  const ring: (string | null)[] = ids.length % 2 ? [...ids, null] : [...ids];
  const n = ring.length;
  const rounds = n - 1;
  const out: Pairing[] = [];
  for (let leg = 0; leg < legs; leg++) {
    const r = [...ring];
    for (let round = 0; round < rounds; round++) {
      for (let i = 0; i < n / 2; i++) {
        const x = r[i], y = r[n - 1 - i];
        if (x === null || y === null) continue;
        // Alternate who is listed first so nobody is always "Team A"; the second leg reverses it.
        const flip = (round + i) % 2 === 1 ? leg === 0 : leg === 1;
        out.push({ a: flip ? y : x, b: flip ? x : y, round: leg * rounds + round + 1 });
      }
      // Rotate everything except the first element.
      r.splice(1, 0, r.pop() as string | null);
    }
  }
  return out;
}

export interface ScheduleOptions {
  /** First slot of the first match day. */
  startAt: Date;
  /** Matches played on one match day (each in its own time slot). */
  matchesPerDay: number;
  /** Gap between consecutive slots on the same day. */
  slotMinutes: number;
  /** Only play on these weekdays (0 = Sunday ... 6 = Saturday) in `timezone`. Empty or omitted = every day. */
  daysOfWeek?: number[];
  timezone?: string;
}

export interface Scheduled extends Pairing { scheduledAt: Date; day: number }

export function weekdayIn(d: Date, timezone = 'Asia/Kolkata'): number {
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short' }).format(d);
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(name);
  } catch { return d.getUTCDay(); }
}

/**
 * Lay the pairings out in order, `matchesPerDay` to a day. Pairings keep their round order, so with
 * matchesPerDay <= teams/2 nobody plays twice on one day. Returns warnings instead of failing when a
 * team does play twice in a day, because the organizer may want that (a short box-cricket day).
 */
export function schedule(pairings: Pairing[], o: ScheduleOptions): { fixtures: Scheduled[]; warnings: string[] } {
  if (!Number.isInteger(o.matchesPerDay) || o.matchesPerDay < 1) throw new Error('matchesPerDay must be at least 1');
  if (!(o.slotMinutes > 0)) throw new Error('slotMinutes must be positive');
  const allowed = o.daysOfWeek?.length ? new Set(o.daysOfWeek) : null;
  if (allowed && [...allowed].some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw new Error('daysOfWeek must be 0-6');
  const DAY = 86_400_000;
  const dayStart = (n: number) => new Date(o.startAt.getTime() + n * DAY);
  let dayOffset = 0;
  const nextPlayableDay = () => {
    // The allowed set is non-empty and a week has every weekday, so this ends within 7 steps.
    for (let guard = 0; guard < 14; guard++) {
      if (!allowed || allowed.has(weekdayIn(dayStart(dayOffset), o.timezone))) return;
      dayOffset++;
    }
    throw new Error('No playable day found');
  };
  const fixtures: Scheduled[] = [];
  const warnings: string[] = [];
  let slot = 0, matchDay = 0;
  nextPlayableDay();
  for (const p of pairings) {
    if (slot === o.matchesPerDay) { slot = 0; dayOffset++; matchDay++; nextPlayableDay(); }
    const at = new Date(dayStart(dayOffset).getTime() + slot * o.slotMinutes * 60_000);
    fixtures.push({ ...p, scheduledAt: at, day: matchDay + 1 });
    slot++;
  }
  const byDay = new Map<number, Map<string, number>>();
  for (const f of fixtures) {
    const m = byDay.get(f.day) ?? new Map<string, number>();
    for (const t of [f.a, f.b]) m.set(t, (m.get(t) ?? 0) + 1);
    byDay.set(f.day, m);
  }
  const doubled = [...byDay.entries()].filter(([, m]) => [...m.values()].some((c) => c > 1)).map(([d]) => d);
  if (doubled.length) warnings.push(`Some teams play more than once on match day ${doubled.slice(0, 3).join(', ')}${doubled.length > 3 ? '…' : ''}. Lower matches per day to avoid this.`);
  return { fixtures, warnings };
}

/** Semi-finals from a ranked list of team ids: 1st v 4th and 2nd v 3rd. */
export function semiFinals(ranked: string[]): { a: string; b: string; label: string }[] {
  if (ranked.length < 4) throw new Error('Semi-finals need at least 4 teams');
  return [
    { a: ranked[0], b: ranked[3], label: 'Semi-final 1' },
    { a: ranked[1], b: ranked[2], label: 'Semi-final 2' },
  ];
}
