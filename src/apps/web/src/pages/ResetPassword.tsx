import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Card, inputCls, primaryBtn } from '../components/ui';
import { useTitle } from '../hooks';

const Shell = ({ children }: { children: React.ReactNode }) => (
  <div className="mx-auto grid min-h-screen max-w-md place-items-center p-4">
    <Card className="w-full p-6">
      <Link to="/" className="mb-5 flex items-center gap-2 text-xl font-bold"><span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-600">🏏</span>CricketOS</Link>
      {children}
    </Card>
  </div>
);

/** Step 1: ask for a reset link. The answer is the same whether or not the address has an account. */
export function ForgotPassword() {
  useTitle('Forgot password');
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email') ?? '');
    setBusy(true); setErr('');
    try { await api('/auth/forgot-password', { body: { email } }); setSent(true); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <Shell>
      {sent ? (
        <div className="space-y-3" role="status">
          <h1 className="text-xl font-bold">Check your email</h1>
          <p className="text-sm text-slate-400">If an account exists for that address, we’ve sent a link to choose a new password. It expires in an hour.</p>
          <Link to="/login" className="block text-sm text-emerald-400 hover:underline">Back to log in</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <h1 className="text-xl font-bold">Forgot your password?</h1>
          <p className="text-sm text-slate-400">Enter your email and we’ll send you a reset link.</p>
          <input className={inputCls} name="email" type="email" placeholder="Email" aria-label="Email" autoComplete="email" required />
          {err && <p role="alert" className="text-sm text-red-400">{err}</p>}
          <button className={primaryBtn + ' w-full'} disabled={busy}>{busy ? 'Please wait…' : 'Send reset link'}</button>
          <Link to="/login" className="block text-center text-sm text-slate-400 hover:text-slate-200">Back to log in</Link>
        </form>
      )}
    </Shell>
  );
}

/** Step 2: the emailed link carries the token in the URL fragment, so it never reaches server logs or Referer headers. */
export function ResetPassword() {
  useTitle('Choose a new password');
  const nav = useNavigate();
  const [token, setToken] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    setToken(new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '');
    history.replaceState(null, '', window.location.pathname); // keep the secret out of history and screenshots
  }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get('password') ?? '');
    if (password !== f.get('confirm')) return setErr('Passwords do not match');
    setBusy(true); setErr('');
    try { await api('/auth/reset-password', { body: { token, password } }); setDone(true); setTimeout(() => nav('/login', { replace: true }), 2500); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  if (done) return <Shell><p role="status" className="text-sm">Password updated. Taking you to log in…</p></Shell>;
  if (!token) return <Shell><h1 className="text-xl font-bold">Link not valid</h1><p className="mt-2 text-sm text-slate-400">This reset link is incomplete. <Link to="/forgot-password" className="text-emerald-400 hover:underline">Request a new one</Link>.</p></Shell>;
  return (
    <Shell>
      <form onSubmit={submit} className="space-y-3">
        <h1 className="text-xl font-bold">Choose a new password</h1>
        <input className={inputCls} name="password" type="password" minLength={10} maxLength={128} placeholder="New password (10+ characters)" aria-label="New password" autoComplete="new-password" required />
        <input className={inputCls} name="confirm" type="password" minLength={10} maxLength={128} placeholder="Repeat new password" aria-label="Repeat new password" autoComplete="new-password" required />
        {err && <p role="alert" className="text-sm text-red-400">{err} {err.includes('expired') && <Link to="/forgot-password" className="underline">Request a new link</Link>}</p>}
        <button className={primaryBtn + ' w-full'} disabled={busy}>{busy ? 'Please wait…' : 'Update password'}</button>
      </form>
    </Shell>
  );
}
