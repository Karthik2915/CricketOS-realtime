import { Request } from 'express';
import { AuthUser, isOrganizer } from './auth.js';
import { HttpError } from './http.js';
import { Auction, Match, Team, Tournament } from './models.js';

/** Publicly listed: published and not private. Everything else is visible to the people involved only. */
export const isPublic = (t: { visibility?: string; status?: string }) => t.visibility !== 'private' && t.status !== 'draft';

/** Organizer, admin, tournament officials, team captains and assigned scorers can see a hidden tournament. */
export async function canViewTournament(user: AuthUser | undefined | null, t: any): Promise<boolean> {
  if (isPublic(t)) return true;
  if (!user) return false;
  if (await isOrganizer(user, String(t._id))) return true;
  if ((t.officials ?? []).some((o: any) => String(o.userId) === user.id)) return true;
  const [captain, scorer] = await Promise.all([
    Team.exists({ tournamentId: t._id, captainUserId: user.id }),
    Match.exists({ tournamentId: t._id, scorers: user.id }),
  ]);
  return !!(captain || scorer);
}

/** Load a tournament the caller may see. Hidden ones answer 404 so their existence does not leak. */
export async function loadViewableTournament(req: Request, tournamentId: string, select?: string): Promise<any> {
  const q = Tournament.findById(tournamentId);
  // officials/visibility/status are always needed for the access decision.
  if (select) q.select(`${select} visibility status officials organizerUserId`);
  const t: any = await q;
  if (!t || !(await canViewTournament(req.user, t))) throw new HttpError(404, 'NOT_FOUND', 'Tournament not found');
  return t;
}

/** Load a match (and its tournament) the caller may see. */
export async function loadViewableMatch(req: Request, matchId: string): Promise<{ match: any; tournament: any }> {
  const match: any = await Match.findById(matchId);
  if (!match) throw new HttpError(404, 'NOT_FOUND', 'Match not found');
  const tournament: any = await Tournament.findById(match.tournamentId);
  if (!tournament || !(await canViewTournament(req.user, tournament))) throw new HttpError(404, 'NOT_FOUND', 'Match not found');
  return { match, tournament };
}

/** Load an auction (full document) the caller may see: it follows the visibility of its tournament. */
export async function loadViewableAuction(user: AuthUser | undefined | null, auctionId: string, select?: string): Promise<any> {
  const q = Auction.findById(auctionId);
  if (select) q.select(`${select} tournamentId`);
  const a: any = await q;
  const t: any = a && (await Tournament.findById(a.tournamentId).select('visibility status officials organizerUserId'));
  if (!a || !t || !(await canViewTournament(user, t))) throw new HttpError(404, 'NOT_FOUND', 'Auction not found');
  return a;
}
