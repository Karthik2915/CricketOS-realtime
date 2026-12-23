import { FormEvent, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { PlayerSheet } from './PlayerSheet';
import { ReturningPlayers } from './SeasonParts';
import { Card, Chip, Empty, ErrorBox, PageTitle, Skeleton, ghostBtn, inputCls, primaryBtn } from './ui';
import { fmtDate, label, useFetch } from '../hooks';

const ROLES = ['batter', 'bowler', 'allrounder', 'keeper'];
const MAX_SQUAD = 15;

/** YYYY-MM-DDTHH:mm in local time, the format <input type="datetime-local"> uses. */
export const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export function Squad({ team, canManage, onChange }: { team: any; canManage: boolean; onChange: () => void }) {
  const players = useFetch<any[]>(`/teams/${team._id}/players`);
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [err, setErr] = useState('');
  const [matches, setMatches] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const count = players.data?.length ?? team.squad?.length ?? 0;

  async function add(body: Record<string, unknown>) {
    setBusy(true); setErr('');
    try {
      await api(`/teams/${team._id}/players`, { body });
      setName(''); setRole(''); setMatches(null);
      players.reload(); onChange();
    } catch (x) {
      if (x instanceof ApiError && x.code === 'POSSIBLE_MATCH') setMatches((x.details as any[]) ?? []);
      else setErr((x as Error).message);
    } finally { setBusy(false); }
  }
  const submit = (e: FormEvent) => { e.preventDefault(); add({ fullName: name.trim(), ...(role ? { role } : {}) }); };
  async function remove(id: string) {
    setErr('');
    try { await api(`/teams/${team._id}/players/${id}`, { method: 'DELETE' }); players.reload(); onChange(); } catch (x) { setErr((x as Error).message); }
  }

  return (
    <div className="mt-3 border-t border-slate-800 pt-3">
      <p className="mb-2 text-xs text-slate-400">Squad: {count} / {MAX_SQUAD} players</p>
      {players.loading ? <Skeleton className="h-10" /> : !players.data?.length ? <p className="text-sm text-slate-500">No players yet.</p> : (
        <ul className="space-y-1">{players.data.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-950 px-3 py-2 text-sm">
            <span>{p.fullName}{p.role && <span className="ml-2 text-xs text-slate-500">{label(p.role)}</span>}</span>
            {canManage && <button type="button" className="text-xs text-slate-400 underline hover:text-red-300" onClick={() => remove(p.id)} aria-label={`Remove ${p.fullName}`}>Remove</button>}
          </li>))}</ul>
      )}
      {canManage && (count >= MAX_SQUAD ? <p className="mt-3 text-xs text-amber-300">Squad is full.</p> : (
        <form onSubmit={submit} className="mt-3 flex flex-wrap gap-2">
          <input className={inputCls + ' min-w-0 flex-1'} value={name} onChange={(e) => { setName(e.target.value); setMatches(null); }} placeholder="Player name" aria-label="Player name" required />
          <select className={inputCls + ' w-auto'} value={role} onChange={(e) => setRole(e.target.value)} aria-label="Player role"><option value="">Role</option>{ROLES.map((r) => <option key={r} value={r}>{label(r)}</option>)}</select>
          <button className={primaryBtn} disabled={busy || !name.trim()}>Add player</button>
        </form>
      ))}
      {matches && (
        <div role="alert" className="mt-3 rounded-xl border border-amber-800 bg-amber-950/40 p-3 text-sm">
          <p className="text-amber-200">A player named “{name.trim()}” already exists. Is it one of these?</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {matches.map((m) => <button key={m.id} type="button" className={ghostBtn + ' !py-1.5 text-xs'} disabled={busy} onClick={() => add({ playerId: m.id })}>Add existing {m.fullName}{m.role ? ` (${label(m.role)})` : ''}</button>)}
            <button type="button" className={ghostBtn + ' !py-1.5 text-xs'} disabled={busy} onClick={() => add({ fullName: name.trim(), ...(role ? { role } : {}), confirmNew: true })}>No, add as a new player</button>
          </div>
        </div>
      )}
      {err && <p role="alert" className="mt-2 text-sm text-red-400">{err}</p>}
    </div>
  );
}

export function AuctionPanel({ tid, isOrganizer, status, reload }: { tid: string; isOrganizer: boolean; status: any; reload: () => void }) {
  const [when, setWhen] = useState(() => toLocalInput(new Date(Date.now() + 5 * 60_000)));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const c = status.captains;
  const a = status.auction;
  const p = status.players;
  const roomOpen = a && a.status !== 'setup';
  const scheduled = a?.status === 'setup' && a.scheduledAt ? new Date(a.scheduledAt) : null;
  useEffect(() => { if (!scheduled) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [scheduled?.getTime()]);

  async function run(path: string, body?: unknown) {
    setBusy(true); setErr('');
    try { await api(`/tournaments/${tid}/auction/${path}`, { method: 'POST', body: body ?? {} }); reload(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  function schedule(e: FormEvent) {
    e.preventDefault();
    const d = new Date(when);
    if (Number.isNaN(d.getTime())) return setErr('Pick a date and time');
    if (d.getTime() < Date.now() - 30_000) return setErr('The auction time cannot be in the past');
    run('schedule', { scheduledAt: d.toISOString() });
  }
  const left = scheduled ? Math.max(0, Math.round((scheduled.getTime() - now) / 1000)) : 0;
  const countdown = `${Math.floor(left / 3600)}h ${String(Math.floor((left % 3600) / 60)).padStart(2, '0')}m ${String(left % 60).padStart(2, '0')}s`;

  return (
    <section>
      <h2 className="mb-3 text-lg font-bold">Auction</h2>
      <Card className="space-y-3 p-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone={c.ready ? 'emerald' : 'amber'}>{c.joined} of {c.expected} captains joined</Chip>
          {c.teams < c.expected && <span className="text-xs text-slate-400">{c.expected - c.teams} more team{c.expected - c.teams === 1 ? '' : 's'} to add</span>}
        </div>
        {roomOpen ? (
          <div className="flex flex-wrap items-center gap-3" role="status">
            <p className={a.status === 'live' ? 'text-emerald-300' : 'text-slate-300'}>{a.status === 'live' ? 'The auction is live.' : `Auction ${a.status}.`}</p>
            <Link to={`/auctions/${a.id}`} className={primaryBtn + ' !py-2'}>{a.status === 'live' ? 'Join auction room' : 'View results'}</Link>
          </div>)
          : scheduled ? (
            <div role="status">
              <p className="text-emerald-300">Starts automatically on {scheduled.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</p>
              {left > 0 && <p className="mt-1 font-mono text-slate-300">{countdown}</p>}
              {isOrganizer && <div className="mt-3 flex flex-wrap gap-2"><button className={primaryBtn} disabled={busy} onClick={() => run('start')}>Start now</button><button className={ghostBtn} disabled={busy} onClick={() => run('unschedule')}>Cancel schedule</button></div>}
            </div>
          ) : !isOrganizer ? <p className="text-slate-400">{!c.ready ? 'The auction opens once every captain has joined.' : !p.total ? 'The organizer is preparing the player list.' : 'All captains have joined. The organizer will schedule the auction.'}</p>
          : !c.ready ? <p className="text-slate-400">Scheduling unlocks once all {c.expected} captains have joined. Share each team’s captain link below.</p>
          : !p.total ? <p className="text-slate-400">All captains have joined. Upload the player list below to schedule or start the auction.</p>
          : (
            <form onSubmit={schedule} className="space-y-3">
              <p className="text-emerald-300">All captains have joined. Schedule the auction or start it now.</p>
              <div className="flex flex-wrap items-end gap-2">
                <div><label htmlFor="auctionAt" className="mb-1.5 block text-sm font-medium">Start at</label><input id="auctionAt" type="datetime-local" className={inputCls} value={when} min={toLocalInput(new Date())} onChange={(e) => { setErr(''); setWhen(e.target.value); }} required /></div>
                <button className={primaryBtn} disabled={busy}>Schedule</button>
                <button type="button" className={ghostBtn} disabled={busy} onClick={() => run('start')}>Start now</button>
              </div>
            </form>
          )}
        {err && <p role="alert" className="text-red-400">{err}</p>}
      </Card>
      {isOrganizer && (!a || a.status === 'setup') && <div className="mt-3 space-y-3"><ReturningPlayers tid={tid} /><PlayerSheet tid={tid} summary={p} onDone={reload} /></div>}
    </section>
  );
}

