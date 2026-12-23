import { Auction, Team, Tournament } from './models.js';
import { HttpError } from './http.js';
import { emitAuction } from './realtime.js';

/** Every expected captain has joined: team count equals captainCount and each team has a captain. */
export async function captainStatus(tournamentId: unknown) {
  const [t, teams]: any[] = await Promise.all([
    Tournament.findById(tournamentId).select('captainCount'),
    Team.find({ tournamentId }).select('captainUserId'),
  ]);
  const expected: number = t?.captainCount ?? teams.length;
  const joined = teams.filter((x: any) => x.captainUserId).length;
  return { expected, teams: teams.length, joined, ready: expected >= 2 && teams.length === expected && joined === expected };
}

/** The tournament's auction that has not started yet, created on demand. Teams get the initial purse when it is created. */
export async function ensureSetupAuction(tournamentId: string): Promise<any> {
  const existing: any = await Auction.findOne({ tournamentId, status: 'setup' }).sort({ createdAt: -1 });
  if (existing) return existing;
  const t: any = await Tournament.findById(tournamentId).select('name auctionEnabled');
  if (!t) throw new HttpError(404, 'NOT_FOUND', 'Tournament not found');
  if (!t.auctionEnabled) throw new HttpError(409, 'AUCTION_DISABLED', 'The auction is not enabled for this tournament');
  if (await Auction.exists({ tournamentId, status: { $in: ['live', 'paused'] } })) throw new HttpError(409, 'AUCTION_RUNNING', 'An auction is already running');
  const a = await Auction.create({ tournamentId, name: `${t.name} Auction` });
  await Team.updateMany({ tournamentId }, { $set: { purse: a.config!.initialPurse } });
  return a;
}

/** Atomically move a setup auction to live. Safe to call from the scheduler and from "start now" at the same time. */
export async function goLive(auctionId: string): Promise<boolean> {
  const a: any = await Auction.findById(auctionId).select('tournamentId status pool.category config.initialPurse');
  if (!a || a.status !== 'setup' || !a.pool.length) return false; // needs the player sheet
  const c = await captainStatus(a.tournamentId);
  if (!c.ready) return false;
  const won = await Auction.findOneAndUpdate({ _id: auctionId, status: 'setup' }, { $set: { status: 'live', startedAt: new Date() } }, { new: true });
  if (won) {
    // Everyone starts with the same purse, including teams added after the auction was created.
    await Team.updateMany({ tournamentId: a.tournamentId }, { $set: { purse: a.config.initialPurse } });
    emitAuction(String(won._id), { type: 'auction.started' });
  }
  return !!won;
}

/** Start every auction whose scheduled time has arrived. Safe to call from anywhere, any number of times. */
export async function runDueAuctions(): Promise<void> {
  const due: any[] = await Auction.find({ status: 'setup', scheduledAt: { $lte: new Date() } }).select('_id');
  for (const a of due) await goLive(String(a._id));
}

/** Polls for auctions whose scheduled time has arrived. Missed ticks catch up on the next poll, so a restart never skips a start. */
export function startAuctionScheduler(everyMs = 5_000) {
  let busy = false;
  return setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await runDueAuctions();
    } catch (e) {
      console.error('auction scheduler', (e as Error).message);
    } finally { busy = false; }
  }, everyMs);
}
