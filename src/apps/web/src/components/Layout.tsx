import { ReactNode } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { logout, useAuth } from '../api';

const items = [
  { to: '/', label: 'Home', icon: '⌂', end: true },
  { to: '/tournaments/new', label: 'Add a Tournament or Series', short: 'Add', icon: '＋' },
  { to: '/my-tournaments', label: 'My Tournaments', short: 'Mine', icon: '🏆' },
  { to: '/performance', label: 'My Performance', short: 'Stats', icon: '📈' },
  { to: '/leaderboard', label: 'Leaderboard', short: 'Top', icon: '🥇' },
];

export function Layout(): ReactNode {
  const nav = useNavigate();
  const auth = useAuth();
  const out = async () => { await logout(); nav('/login'); };
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${isActive ? 'bg-emerald-950 text-emerald-300' : 'text-slate-300 hover:bg-slate-800'}`;
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[260px_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-emerald-600 focus:px-3 focus:py-2">Skip to content</a>
      {/* Sidebar (desktop) */}
      <aside className="hidden border-r border-slate-800 bg-slate-950 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:p-4">
        <Link to="/" className="mb-6 flex items-center gap-2 px-2 text-xl font-bold"><span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-600">🏏</span>CricketOS</Link>
        <nav aria-label="Main" className="space-y-1">
          {items.map((i) => <NavLink key={i.to} to={i.to} end={i.end} className={link}><span aria-hidden className="w-5 text-center">{i.icon}</span>{i.label}</NavLink>)}
        </nav>
        <div className="mt-auto space-y-2 border-t border-slate-800 pt-4">
          {auth ? <>
            <p className="truncate px-3 text-xs text-slate-500">Signed in as {auth.user.name}</p>
            <button className="w-full rounded-xl px-3 py-2.5 text-left text-sm text-slate-400 hover:bg-slate-800" onClick={out}>Log out</button>
          </> : <Link to="/login" className="block rounded-xl bg-emerald-600 px-3 py-2.5 text-center text-sm font-semibold">Log in / Register</Link>}
        </div>
      </aside>

      <div className="min-w-0">
        {/* Top bar (mobile) */}
        <div className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-800 bg-slate-950/90 px-4 py-3 backdrop-blur lg:hidden">
          <Link to="/" className="flex items-center gap-2 font-bold"><span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-600">🏏</span>CricketOS</Link>
          {auth ? <button className="text-sm text-slate-400" onClick={out}>Log out</button> : <Link to="/login" className="text-sm font-semibold text-emerald-400">Log in</Link>}
        </div>
        <main id="main" className="mx-auto max-w-6xl px-4 pb-28 pt-5 lg:px-8 lg:pb-10 lg:pt-8"><Outlet /></main>
      </div>

      {/* Bottom nav (mobile) */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-800 bg-slate-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        {items.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2 text-[11px] ${isActive ? 'text-emerald-400' : 'text-slate-400'}`}>
            <span aria-hidden className="text-lg leading-none">{i.icon}</span>{i.short ?? i.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
