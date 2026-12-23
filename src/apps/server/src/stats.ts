import mongoose from 'mongoose';
import { onVercel } from './config.js';
import { BallEventModel, Match, Player, Team, Tournament } from './models.js';

const BAT_FACED = ['normal', 'noball', 'bye', 'legbye'];

type Cached<T> = { at: number; value: T };
const memo = new Map<string, Cached<unknown>>();
/** Tiny TTL cache: leaderboards and home counters are read far more often than they change. */
export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  // Serverless instances cannot invalidate each other's memory, so keep entries short-lived there.
  const ttl = onVercel ? Math.min(ttlMs, 5_000) : ttlMs;
  const hit = memo.get(key) as Cached<T> | undefined;
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  const value = await load();
  memo.set(key, { at: Date.now(), value });
  return value;
}
export const clearStatsCache = () => memo.clear();
export const invalidate = (key: string) => void memo.delete(key);

/** Matches that belong to publicly listed tournaments. Private and draft tournaments never reach public rankings. */
export async function publicMatchIds(): Promise<mongoose.Types.ObjectId[]> {
  return cached('publicMatchIds', 30_000, async () => {
    const ts = await Tournament.find({ visibility: { $ne: 'private' }, status: { $ne: 'draft' } }).distinct('_id');
    return Match.find({ tournamentId: { $in: ts } }).distinct('_id');
  });
}

export type LeaderType = 'runs' | 'wickets' | 'sixes';

export interface LeaderRow { rank: number; playerId: string; name: string; team: string | null; value: number; balls?: number; runs?: number; matches: number }

/**
 * Top performers computed from the ledger. `matchIds` limits the pool (one tournament, or every public match).
 */
export async function leaderboard(type: LeaderType, matchIds: mongoose.Types.ObjectId[], limit = 25, tournamentId?: string): Promise<LeaderRow[]> {
  const base = { voided: false, entry: 'delivery', matchId: { $in: matchIds } };
  // Two plain $group stages (per player+match, then per player) keep this portable and give a match count.
  const perPlayer = (idField: string, extra: Record<string, unknown>, sumField: string): any[] => [
    { $group: { _id: { p: idField, m: '$matchId' }, v: { $sum: sumField }, ...extra } },
    { $group: { _id: '$_id.p', value: { $sum: '$v' }, matchCount: { $sum: 1 } } },
    { $sort: { value: -1 } }, { $limit: limit },
  ];
  let rows: any[];
  if (type === 'runs') {
    rows = await BallEventModel.aggregate([{ $match: { ...base, 'computed.strikerBefore': { $ne: null } } }, ...perPlayer('$computed.strikerBefore', {}, '$computed.batterRuns')]);
    const faced = await BallEventModel.aggregate([
      { $match: { ...base, 'computed.kind': { $in: BAT_FACED }, 'computed.strikerBefore': { $in: rows.map((r) => r._id) } } },
      { $group: { _id: '$computed.strikerBefore', balls: { $sum: 1 } } },
    ]);
    const ballsOf = new Map(faced.map((f: any) => [String(f._id), f.balls]));
    rows.forEach((r) => { r.balls = ballsOf.get(String(r._id)) ?? 0; });
    rows.sort((a, b) => b.value - a.value || a.balls - b.balls);
  } else if (type === 'sixes') {
    rows = await BallEventModel.aggregate([{ $match: { ...base, 'computed.batterRuns': 6, 'computed.boundaryRuns': { $gt: 0 } } }, ...perPlayer('$computed.strikerBefore', {}, 1 as any)]);
  } else {
    rows = await BallEventModel.aggregate([{ $match: { ...base, 'computed.wicket.bowlerCredited': true } }, ...perPlayer('$computed.bowlerId', {}, 1 as any)]);
  }
  rows = rows.filter((r) => r._id);
  const ids = rows.map((r) => r._id);
  const [players, teams]: any[] = await Promise.all([
    Player.find({ _id: { $in: ids } }).select('fullName').lean(),
    Team.find({ squad: { $in: ids }, ...(tournamentId ? { tournamentId } : {}) }).select('name squad createdAt').sort({ createdAt: -1 }).lean(),
  ]);
  const nameOf = new Map(players.map((p: any) => [String(p._id), p.fullName]));
  return rows.map((r, i) => {
    const team = teams.find((t: any) => t.squad.some((s: any) => String(s) === String(r._id)));
    return { rank: i + 1, playerId: String(r._id), name: (nameOf.get(String(r._id)) as string) ?? 'Unknown', team: team?.name ?? null, value: r.value, balls: r.balls, matches: r.matchCount };
  });
}
