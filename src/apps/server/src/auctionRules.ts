// Pure auction rules (no database or config imports) so they can be unit tested directly.

/** Players are drawn category by category, in this order. A category must be fully resolved before the next opens. */
export const CATEGORY_ORDER = ['marquee', 'set1', 'set2'] as const;
export type Category = (typeof CATEGORY_ORDER)[number];

/** Accepts "Marquee", "Set 1", "set-2", "SET1"... */
export function parseCategory(raw: unknown): Category | null {
  const k = String(raw ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return (CATEGORY_ORDER as readonly string[]).includes(k) ? (k as Category) : null;
}

/** The category currently being auctioned: the first one that still has pending players. */
export function activeCategory(pool: { category?: string; state?: string }[]): Category | null {
  for (const c of CATEGORY_ORDER) if (pool.some((p) => p.category === c && p.state === 'pending')) return c;
  return null;
}

/**
 * Maximum bid a team can place on the current lot while still keeping enough purse to reach minSquad
 * at the lowest category base bid (when minSquad and baseBids are configured).
 */
export function maxAllowedBid(team: { purse: number; squad?: unknown[] }, cfg: { minSquad?: number; baseBids?: Record<string, number> }): number {
  const minSquad = cfg.minSquad ?? 0;
  const baseVals = cfg.baseBids ? Object.values(cfg.baseBids).filter((v): v is number => typeof v === 'number' && v > 0) : [];
  if (minSquad <= 0 || !baseVals.length) return team.purse;
  const minBase = Math.min(...baseVals);
  const slotsAfterThis = Math.max(0, minSquad - (team.squad?.length ?? 0) - 1);
  return Math.max(0, team.purse - slotsAfterThis * minBase);
}

/**
 * Where the current lot stands. `waiting` are the captains who could still bid (or back off):
 * not the leader, not backed off, and able to pay the next bid with room in their squad (while reserving minSquad purse).
 * A captain who cannot bid anymore is treated as having backed off, so the lot never stalls on them.
 */
export function evaluateLot(a: any, teams: any[]) {
  const lot = a.currentLot;
  const cfg = a.config;
  const item = a.pool.find((p: any) => String(p.playerId) === String(lot.playerId));
  const next: number = lot.highBid ? lot.highBid + cfg.increment : item.basePrice;
  const leader = lot.highTeamId ? String(lot.highTeamId) : null;
  const backed = new Set((lot.backedOff ?? []).map(String));
  const participants = teams.filter((t) => t.captainUserId);
  const waiting = participants.filter((t) => {
    const id = String(t._id);
    return id !== leader && !backed.has(id) && maxAllowedBid(t, cfg) >= next && t.squad.length < cfg.maxSquad;
  });
  return { item, next, leader, backed, participants, waiting };
}

/**
 * Once every other player in a set has been resolved (nothing pending), that set's unsold players come back once,
 * before the next set opens. A player who goes unsold a second time stays unsold. Returns how many came back.
 */
export function returnUnsold(pool: any[], category: string): number {
  if (pool.some((p) => p.category === category && p.state === 'pending')) return 0;
  let n = 0;
  for (const p of pool) if (p.category === category && p.state === 'unsold' && !p.returned) { p.state = 'pending'; p.returned = true; p.resolvedAt = undefined; n++; }
  return n;
}
