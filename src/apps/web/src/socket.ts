import { useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { api, getAuth, subscribeAuth } from './api';

let s: Socket | null = null;

/**
 * Socket.IO here broadcasts from one server's memory, so it needs a single persistent server (Docker). On Vercel,
 * where requests can land on different instances, build with VITE_REALTIME=poll.
 */
export const POLLING = import.meta.env.VITE_REALTIME === 'poll';
const POLL_MS: Record<string, number> = { 'match:join': 5_000, 'home:join': 15_000 };

/** One shared connection. The token is read on every (re)connect so a refreshed session is used. */
export function socket(): Socket {
  if (!s) {
    s = io({ auth: (cb) => cb({ token: getAuth()?.access }), reconnectionDelayMax: 10_000 });
    // Re-authenticate the socket whenever the user logs in, logs out, or refreshes their token.
    subscribeAuth(() => {
      if (s && s.connected) {
        s.disconnect().connect();
      }
    });
  }
  return s;
}

/**
 * Join a room and listen for one event. `onSync` runs on every (re)connect so the page can refetch whatever it missed.
 */
export function useRoom(opts: { join: string; leave?: string; id?: string; event: string; onEvent: (payload: any) => void; onSync?: () => void; onStatus?: (connected: boolean) => void }) {
  const { join, leave, id, event, onEvent, onSync, onStatus } = opts;
  useEffect(() => {
    if (POLLING) {
      // No socket: re-run onSync on a timer while the tab is visible (and straight away when it becomes visible again).
      if (!onSync) return;
      onStatus?.(true);
      onSync();
      const every = POLL_MS[join] ?? 10_000;
      const tick = () => { if (!document.hidden && navigator.onLine) onSync(); };
      const t = setInterval(tick, every);
      document.addEventListener('visibilitychange', tick);
      return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
    }
    const sock = socket();
    const joinNow = () => { sock.emit(join, id); onStatus?.(true); onSync?.(); };
    const down = () => onStatus?.(false);
    sock.on('connect', joinNow);
    sock.on('disconnect', down);
    sock.on(event, onEvent);
    if (sock.connected) joinNow(); else sock.connect();
    return () => {
      sock.off('connect', joinNow); sock.off('disconnect', down); sock.off(event, onEvent);
      if (leave) sock.emit(leave, id);
    };
    // handlers are intentionally captured once per room/id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [join, id, event]);
}

export type LiveStatus = 'connected' | 'reconnecting' | 'offline';

/**
 * Keeps an auction screen in step with the database. A small version check is the source of truth for
 * "did anything change?" (every second when polling, every 5 s as a safety net beside the socket); socket
 * events just make it immediate. Full reloads never overlap, and one is queued if a change arrives mid-load.
 */
export function useAuctionLive(id: string | undefined, reload: () => Promise<boolean | void>): LiveStatus {
  const [status, setStatus] = useState<LiveStatus>('reconnecting');
  useEffect(() => {
    if (!id) return;
    let dead = false, running = false, dirty = false, force = false, seen = '';
    let timer: ReturnType<typeof setTimeout>;
    async function sync(full = false) {
      force ||= full;
      if (running) { dirty = true; return; }
      running = true;
      clearTimeout(timer);
      try {
        do {
          dirty = false;
          const v: string = (await api(`/auctions/${id}/version`)).data.version;
          if (dead) return;
          if (force || v !== seen) {
            force = false;
            if ((await reload()) === false) throw new Error('reload failed');
            seen = v;
          }
        } while (dirty && !dead);
        if (!dead) setStatus(POLLING || socket().connected ? 'connected' : 'reconnecting');
      } catch {
        if (!dead) setStatus(navigator.onLine ? 'reconnecting' : 'offline');
      } finally {
        running = false;
        if (!dead) timer = setTimeout(() => { if (!document.hidden) void sync(); else timer = setTimeout(() => void sync(), 5_000); }, POLLING ? 1_000 : 5_000);
      }
    }
    const wake = () => { if (!document.hidden) void sync(true); };
    const offline = () => setStatus('offline');
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    window.addEventListener('offline', offline);
    const sock = POLLING ? null : socket();
    const onEvent = () => void sync(true);
    // Join first, then read, so nothing can slip between the two.
    const join = () => sock!.emit('auction:join', id, () => void sync(true));
    const down = () => setStatus(navigator.onLine ? 'reconnecting' : 'offline');
    if (sock) {
      sock.on('connect', join); sock.on('disconnect', down); sock.on('auction:event', onEvent);
      if (sock.connected) join(); else sock.connect();
    }
    void sync();
    return () => {
      dead = true; clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      window.removeEventListener('offline', offline);
      if (sock) { sock.off('connect', join); sock.off('disconnect', down); sock.off('auction:event', onEvent); sock.emit('auction:leave', id); }
    };
    // reload is stable for a given auction id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return status;
}
