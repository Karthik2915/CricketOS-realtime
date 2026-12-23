import { useSyncExternalStore } from 'react';

const KEY = 'cricketos.session';
export interface SessionUser { id: string; name: string; email: string; platformRole?: string; playerId?: string | null }
export interface Auth { access: string; user: SessionUser }

let cache: Auth | null | undefined;
let bootstrapping = false;
const listeners = new Set<() => void>();
const authListeners = new Set<(a: Auth | null) => void>();
const emit = () => listeners.forEach((l) => l());

export const getAuth = (): Auth | null => {
  if (cache !== undefined) return cache;
  try { cache = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { cache = null; }
  return cache ?? null;
};

// Initialize bootstrapping flag synchronously if no local session is cached yet.
bootstrapping = !getAuth();

export const setAuth = (a: Auth | null) => {
  const prevToken = cache?.access ?? null;
  cache = a;
  try { a ? localStorage.setItem(KEY, JSON.stringify(a)) : localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
  emit();
  if ((a?.access ?? null) !== prevToken) {
    authListeners.forEach((l) => l(a));
  }
};

/** Subscribes to login, logout, and access-token refresh changes (e.g. so Socket.IO can re-authenticate). */
export function subscribeAuth(fn: (a: Auth | null) => void): () => void {
  authListeners.add(fn);
  return () => { authListeners.delete(fn); };
}

// Another tab logged in/out or refreshed the token.
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => {
  if (e.key === KEY) {
    cache = undefined;
    const next = getAuth();
    emit();
    authListeners.forEach((l) => l(next));
  }
});

/** Re-renders when the signed-in user changes. */
export function useAuth(): Auth | null {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, getAuth, getAuth);
}

/** True once initial silent session bootstrap has settled (prevents premature redirects to /login). */
export function useAuthReady(): boolean {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => !bootstrapping, () => true);
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}

const baseHeaders = (token?: string, hasBody = false): Record<string, string> => ({
  ...(hasBody ? { 'content-type': 'application/json' } : {}),
  ...(token ? { authorization: `Bearer ${token}` } : {}),
});

async function raw(path: string, init: RequestInit, token?: string) {
  return fetch('/api' + path, { credentials: 'same-origin', ...init, headers: { ...baseHeaders(token, !!init.body), ...(init.headers as object) } });
}

let refreshing: Promise<boolean> | null = null;

/** Exchange the httpOnly refresh cookie for a new access token. One request at a time, across tabs too. */
export function refreshSession(failedToken?: string): Promise<boolean> {
  if (refreshing) return refreshing;
  const run = async () => {
    // Another tab may already have refreshed while we waited for the lock.
    const now = getAuth();
    if (failedToken && now && now.access !== failedToken) return true;
    const r = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' });
    if (!r.ok) { if (r.status === 401) setAuth(null); return false; }
    const j = await r.json();
    setAuth({ access: j.data.access, user: j.data.user });
    return true;
  };
  const locks = (navigator as any).locks;
  refreshing = (locks ? locks.request('cricketos-refresh', run) : run()).catch(() => false).finally(() => { refreshing = null; });
  return refreshing!;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const init: RequestInit = { method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'), body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined, headers: opts.headers };
  const auth = getAuth();
  let res = await raw(path, init, auth?.access);
  if (res.status === 401 && auth && (await refreshSession(auth.access))) res = await raw(path, init, getAuth()?.access);
  const json = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? 'ERROR', json?.error?.message ?? res.statusText, json?.error?.details);
  return json as T;
}

/** Authenticated download (e.g. CSV): fetch with the bearer token, refreshing on 401, then hand the blob to the browser. */
export async function download(path: string, filename: string) {
  const auth = getAuth();
  let res = await raw(path, {}, auth?.access);
  if (res.status === 401 && auth && (await refreshSession(auth.access))) {
    res = await raw(path, {}, getAuth()?.access);
  }
  if (!res.ok) throw new ApiError(res.status, 'DOWNLOAD', 'Download failed');
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function logout() {
  try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); } catch { /* offline: cookie expires on its own */ }
  setAuth(null);
}

/** Called once at startup: a returning visitor with a valid cookie but no local session is signed in silently. */
export async function bootstrapSession() {
  try {
    if (!getAuth()) await refreshSession();
  } finally {
    if (bootstrapping) {
      bootstrapping = false;
      emit();
    }
  }
}
