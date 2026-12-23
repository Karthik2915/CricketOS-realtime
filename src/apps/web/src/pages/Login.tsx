import { FormEvent, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, setAuth } from '../api';
import { Card, inputCls, primaryBtn } from '../components/ui';
import { useTitle } from '../hooks';

export function Login() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';
  useTitle(mode === 'login' ? 'Log in' : 'Create account');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setErr('');
    try {
      const r = await api(`/auth/${mode}`, { body: Object.fromEntries(f) });
      setAuth({ access: r.data.access, user: r.data.user });
      nav(from, { replace: true });
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="mx-auto grid min-h-screen max-w-md place-items-center p-4">
      <Card className="w-full p-6">
        <Link to="/" className="mb-5 flex items-center gap-2 text-xl font-bold"><span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-600">🏏</span>CricketOS</Link>
        <form onSubmit={submit} className="space-y-3">
          <h1 className="text-xl font-bold">{mode === 'login' ? 'Log in' : 'Create your account'}</h1>
          {mode === 'register' && <input className={inputCls} name="name" placeholder="Your name" aria-label="Name" autoComplete="name" required />}
          <input className={inputCls} name="email" type="email" placeholder="Email" aria-label="Email" autoComplete="email" required />
          <input className={inputCls} name="password" type="password" minLength={10} placeholder="Password (10+ characters)" aria-label="Password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
          {err && <p role="alert" className="text-sm text-red-400">{err}</p>}
          <button className={primaryBtn + ' w-full'} disabled={busy}>{busy ? 'Please wait…' : 'Continue'}</button>
          {mode === 'login' && <Link to="/forgot-password" className="block text-center text-sm text-slate-400 hover:text-slate-200">Forgot password?</Link>}
          <button type="button" className="w-full text-sm text-slate-400 hover:text-slate-200" onClick={() => { setErr(''); setMode(mode === 'login' ? 'register' : 'login'); }}>
            {mode === 'login' ? 'Need an account? Register' : 'Have an account? Log in'}
          </button>
        </form>
      </Card>
    </div>
  );
}
