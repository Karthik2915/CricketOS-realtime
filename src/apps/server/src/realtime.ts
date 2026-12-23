import { Server } from 'socket.io';
import type { Server as HttpServer } from 'node:http';
import { config } from './config.js';
import { loadViewableAuction } from './access.js';
import { AuthUser, canScoreMatch, isOrganizer, userFromToken } from './auth.js';
import { isObjectId } from './http.js';
import { Match, Tournament } from './models.js';
import { logger } from './logger.js';
import { invalidate } from './stats.js';

let io: Server | null = null;

/**
 * Socket rooms are read-only feeds; every write goes through authorised REST endpoints.
 *  - home            public score ticker for the home page
 *  - match:<id>      one match (private tournaments require the organizer / a scorer)
 *  - auction:<id>    one auction room (signed-in users only)
 */
export function initRealtime(http: HttpServer) {
  io = new Server(http, {
    cors: { origin: config.CLIENT_ORIGINS, credentials: true },
    // Keep abusive clients from pushing large payloads at us.
    maxHttpBufferSize: 10_000,
  });
  io.use((socket, next) => {
    const user = userFromToken(socket.handshake.auth?.token);
    if (user) socket.data.user = user;
    next();
  });
  io.on('connection', (socket) => {
    const user: AuthUser | undefined = socket.data.user;
    // A client has no legitimate need for more than a handful of rooms; cap them so one socket cannot hoard memory.
    const MAX_ROOMS = 12;
    const full = () => socket.rooms.size > MAX_ROOMS;
    socket.on('home:join', () => void socket.join('home'));
    socket.on('home:leave', () => void socket.leave('home'));

    socket.on('match:join', async (id: unknown, ack?: (ok: boolean) => void) => {
      try {
        if (!isObjectId(id)) return ack?.(false);
        const m: any = await Match.findById(id).select('tournamentId scorers').lean();
        if (!m) return ack?.(false);
        const t: any = await Tournament.findById(m.tournamentId).select('visibility status').lean();
        const open = t?.visibility === 'public' && t.status !== 'draft';
        if (!open && !(await canScoreMatch(user, m)) && !(await isOrganizer(user, String(m.tournamentId)))) return ack?.(false);
        if (full()) return ack?.(false);
        await socket.join(`match:${id}`);
        ack?.(true);
      } catch (e) {
        logger.warn({ err: e }, 'match:join failed');
        ack?.(false);
      }
    });
    socket.on('match:leave', (id: unknown) => typeof id === 'string' && void socket.leave(`match:${id}`));

    socket.on('auction:join', async (id: unknown, ack?: (ok: boolean) => void) => {
      if (!user || !isObjectId(id) || full()) return ack?.(false);
      try {
        // Same rule as the REST read: an auction of a private/draft tournament is for the people involved only.
        await loadViewableAuction(user, id, 'status');
        await socket.join(`auction:${id}`);
        ack?.(true);
      } catch {
        ack?.(false);
      }
    });
    socket.on('auction:leave', (id: unknown) => typeof id === 'string' && void socket.leave(`auction:${id}`));
  });
  return io;
}

export async function closeRealtime() {
  if (io) await new Promise<void>((r) => io!.close(() => r()));
  io = null;
}

export const emitMatch = (id: string, payload: object) => io?.to(`match:${id}`).emit('match:event', payload);
export const emitAuction = (id: string, payload: object) => io?.to(`auction:${id}`).emit('auction:event', payload);
/** Home page ticker: 'home:score' patches a live card, 'home:refresh' asks clients to reload their feed. */
export const emitHome = (type: 'home:score' | 'home:refresh', payload: object = {}) => {
  if (type === 'home:refresh') { invalidate('homeFeed'); invalidate('publicMatchIds'); }
  io?.to('home').emit(type, payload);
};
