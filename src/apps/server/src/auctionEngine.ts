import mongoose from 'mongoose';
import { config } from './config.js';
import { Auction, PurseLedger, Team } from './models.js';
import { HttpError } from './http.js';
import { logger } from './logger.js';
import { emitAuction } from './realtime.js';
import { evaluateLot, returnUnsold } from './auctionRules.js';

export { activeCategory, CATEGORY_ORDER, evaluateLot, maxAllowedBid, parseCategory } from './auctionRules.js';
export type { Category } from './auctionRules.js';

/**
 * Close the current lot inside a transaction: debit the purse, add to the squad, write the ledger.
 * auto=true only closes when every other captain has backed off (or cannot bid); the organizer's
 * manual close (auto=false) always closes. Returns null when nothing was closed.
 */
export interface Settled { outcome: 'sold' | 'unsold'; playerId: any; teamId: any; amount: number; completed: boolean }

export async function settleLot(auctionId: string, auto: boolean, forceUnsold = false): Promise<Settled | null> {
  // Production runs on a replica set and settles inside a transaction. USE_TRANSACTIONS=false is for throwaway standalone dev databases.
  const session = config.USE_TRANSACTIONS ? await mongoose.startSession() : undefined;
  try {
    const box: { r: Settled | null } = { r: null }; // filled inside the transaction callback (which may be retried)
    let ses: any = session; // dropped to undefined when transactions turn out to be unsupported
    const work = async () => {
      box.r = null;
      const fresh: any = await Auction.findById(auctionId).session(ses ?? null);
      const l = fresh?.currentLot;
      if (!l?.playerId) return; // already closed by a concurrent request
      const teams = await Team.find({ tournamentId: fresh.tournamentId }).session(ses ?? null);
      const ev = evaluateLot(fresh, teams);
      if (auto && ev.waiting.length) return;
      const item: any = ev.item;
      let outcome: 'sold' | 'unsold' = 'unsold';
      if (!forceUnsold && l.highTeamId && l.highBid) {
        const debited = await Team.updateOne({ _id: l.highTeamId, purse: { $gte: l.highBid } }, { $inc: { purse: -l.highBid }, $addToSet: { squad: l.playerId } }, { session: ses });
        if (!debited.modifiedCount) throw new HttpError(409, 'SETTLE_FAILED', 'Winning team can no longer afford this bid');
        await PurseLedger.create([{ auctionId: fresh.id, teamId: l.highTeamId, delta: -l.highBid, reason: 'player_purchase', playerId: l.playerId }], { session: ses });
        item.state = 'sold';
        item.soldTeamId = l.highTeamId;
        item.soldPrice = l.highBid;
        outcome = 'sold';
      } else item.state = 'unsold';
      item.resolvedAt = new Date();
      const done = { playerId: l.playerId, teamId: l.highTeamId, amount: l.highBid ?? 0 };
      fresh.currentLot = {};
      // Once every other player in this set is resolved, the set's unsold players come back once for another round.
      returnUnsold(fresh.pool, item.category);
      const completed = !fresh.pool.some((p: any) => p.state === 'pending');
      if (completed) fresh.status = 'completed';
      await fresh.save({ session: ses });
      box.r = { outcome, ...done, completed };
    };
    if (session) {
      try { await session.withTransaction(work); }
      catch (e: any) {
        // A standalone MongoDB (not a replica set) cannot run transactions. Fall back to plain writes instead of failing every bid.
        if (!/Transaction numbers are only allowed|replica set|IllegalOperation/i.test(`${e?.codeName ?? ''} ${e?.message ?? ''}`)) throw e;
        logger.warn('MongoDB has no replica set; settling without a transaction. Run a replica set in production or set USE_TRANSACTIONS=false.');
        ses = undefined;
        await work();
      }
    } else await work();
    const r = box.r;
    if (r) {
      emitAuction(auctionId, { type: r.outcome === 'sold' ? 'lot.sold' : 'lot.unsold', playerId: r.playerId, teamId: r.teamId, amount: r.amount });
      if (r.completed) emitAuction(auctionId, { type: 'auction.completed' });
    }
    return r;
  } finally { await session?.endSession(); }
}
