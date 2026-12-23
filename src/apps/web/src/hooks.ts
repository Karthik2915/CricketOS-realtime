import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

export function useFetch<T>(path: string | null, refreshMs?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!!path);
  const seq = useRef(0);
  const applied = useRef(0);
  const load = useCallback(async (silent = false) => {
    if (!path) return;
    const mine = ++seq.current; // a slow older response must not overwrite a newer one
    // Compare with the last APPLIED response, not the last started one: otherwise overlapping refreshes on a
    // slow server discard every answer and the screen never changes.
    if (!silent) setLoading(true);
    try {
      const r = await api(path);
      if (mine > applied.current) { applied.current = mine; setData(r.data); setError(''); setLoading(false); }
      return true;
    } catch (e) { if (mine === seq.current) setError((e as Error).message); return false; } finally { if (mine === seq.current) setLoading(false); }
  }, [path]);
  useEffect(() => {
    applied.current = seq.current; // drop answers for the previous path
    setData(null);
    load();
    if (!refreshMs) return;
    const t = setInterval(() => { if (!document.hidden) load(true); }, refreshMs);
    return () => clearInterval(t);
  }, [load, refreshMs]);
  return { data, error, loading, reload: () => load(true), setData }; // silent reload keeps current data on screen
}

/** Calls fn at most once per `ms`, trailing edge included. For bursts of realtime events. */
export function useDebounced(fn: () => void, ms: number) {
  const ref = useRef(fn);
  ref.current = fn;
  const t = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(t.current), []);
  return useCallback(() => { clearTimeout(t.current); t.current = setTimeout(() => ref.current(), ms); }, [ms]);
}

export function useTitle(title: string) {
  useEffect(() => { document.title = title ? `${title} · CricketOS` : 'CricketOS'; }, [title]);
}

/** Re-renders every `ms` (for countdowns and "starts in 5m"). */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

export const fmtDate = (d?: string | Date | null) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Dates TBA');
export const fmtDateTime = (d?: string | Date | null) => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'Time TBA');
export const fmtOvers = (balls: number, per = 6) => `${Math.floor(balls / per)}.${balls % per}`;
export const label = (s?: string | null) => (s ? s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '');

/** "in 2 h", "in 3 d", "5 min ago" */
export function relTime(d: string | Date, now = Date.now()) {
  const diff = new Date(d).getTime() - now;
  const abs = Math.abs(diff);
  const m = Math.round(abs / 60000), h = Math.round(abs / 3_600_000), dd = Math.round(abs / 86_400_000);
  const txt = m < 1 ? 'now' : m < 60 ? `${m} min` : h < 24 ? `${h} h` : `${dd} d`;
  return txt === 'now' ? 'now' : diff > 0 ? `in ${txt}` : `${txt} ago`;
}
