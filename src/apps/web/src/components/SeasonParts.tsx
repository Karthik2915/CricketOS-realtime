import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { AWARD_TITLES, PlayerLink, seasonTitle } from './HistoryParts';
import { ShareButton } from './ShareButton';
import { toLocalInput } from './TournamentParts';
import { Card, Chip, Empty, ErrorBox, Modal, Skeleton, ghostBtn, inputCls, primaryBtn } from './ui';
import { fmtDateTime, label, useFetch } from '../hooks';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// ------------------------------------------------------------------ auto fixtures
export function GenerateFixtures({ tid, hasFixtures, onDone, onClose }: { tid: string; hasFixtures: boolean; onDone: () => void; onClose: () => void }) {
  const [legs, setLegs] = useState('1');
  const [start, setStart] = useState(() => { const d = new Date(Date.now() + 2 * 86_400_000); d.setHours(9, 0, 0, 0); return toLocalInput(d); });
  const [perDay, setPerDay] = useState('2');
  const [slot, setSlot] = useState('90');
  const [days, setDays] = useState<number[]>([]);
  const [replace, setReplace] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const body = (dryRun: boolean) => ({ legs: Number(legs), startAt: new Date(start).toISOString(), matchesPerDay: Number(perDay), slotMinutes: Number(slot), ...(days.length ? { daysOfWeek: days } : {}), replace, dryRun });

  async function run(e: FormEvent, dryRun: boolean) {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const r = await api(`/tournaments/${tid}/fixtures/generate`, { body: body(dryRun) });
      if (dryRun) setPreview(r.data); else { onDone(); onClose(); }
    } catch (x) { setErr((x as Error).message); if (x instanceof ApiError && x.code === 'FIXTURES_EXIST') setReplace(false); } finally { setBusy(false); }
  }
  const changed = () => setPreview(null);
  return (
    <Modal title="Create the fixtures" onClose={onClose} wide>
      <form className="space-y-3" onSubmit={(e) => run(e, !preview)}>
        <p className="text-sm text-slate-400">Every team plays every other team. Pick the start and how many matches a day; the schedule is worked out for you.</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <label className="text-sm">Rounds<select className={inputCls} value={legs} onChange={(e) => { setLegs(e.target.value); changed(); }}><option value="1">Single (each pair once)</option><option value="2">Double (home and away)</option></select></label>
          <label className="text-sm">First match<input type="datetime-local" className={inputCls} value={start} onChange={(e) => { setStart(e.target.value); changed(); }} required /></label>
          <label className="text-sm">Matches a day<input type="number" min={1} max={12} className={inputCls} value={perDay} onChange={(e) => { setPerDay(e.target.value); changed(); }} required /></label>
          <label className="text-sm">Minutes between starts<input type="number" min={15} max={600} step={5} className={inputCls} value={slot} onChange={(e) => { setSlot(e.target.value); changed(); }} required /></label>
        </div>
        <fieldset className="text-sm"><legend className="mb-1 text-slate-400">Play only on <span className="text-slate-500">(none selected = every day)</span></legend>
          <div className="flex flex-wrap gap-1.5">{DAYS.map((n, i) => <button type="button" key={n} aria-pressed={days.includes(i)} onClick={() => { setDays((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i])); changed(); }} className={`rounded-full border px-3 py-1.5 ${days.includes(i) ? 'border-emerald-500 bg-emerald-950 text-emerald-300' : 'border-slate-700 text-slate-300'}`}>{n}</button>)}</div></fieldset>
        {hasFixtures && <label className="flex items-center gap-2 text-sm text-amber-200"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />Replace the league fixtures that have not started</label>}
        {preview && (
          <div className="space-y-2">
            <p className="text-sm font-semibold">{preview.matches} matches</p>
            {preview.warnings.map((w: string) => <p key={w} role="status" className="rounded-lg border border-amber-800 bg-amber-950/40 p-2 text-xs text-amber-200">{w}</p>)}
            <ol className="max-h-60 space-y-1 overflow-y-auto rounded-xl bg-slate-950 p-2 text-sm">{preview.preview.map((m: any, i: number) => <li key={i} className="flex justify-between gap-3"><span><span className="mr-2 text-slate-500">{i + 1}</span>{m.teamA.name} v {m.teamB.name}</span><span className="text-xs text-slate-400">{fmtDateTime(m.scheduledAt)}</span></li>)}</ol>
          </div>
        )}
        {err && <p role="alert" className="text-sm text-red-400">{err}</p>}
        <button className={primaryBtn + ' w-full'} disabled={busy}>{busy ? 'Working…' : preview ? `Create ${preview.matches} fixtures` : 'Preview the schedule'}</button>
      </form>
    </Modal>
  );
}

export function Playoffs({ tid, onDone, onClose }: { tid: string; onDone: () => void; onClose: () => void }) {
  const [stage, setStage] = useState<'semis' | 'final'>('final');
  const [when, setWhen] = useState(() => { const d = new Date(Date.now() + 86_400_000); d.setHours(16, 0, 0, 0); return toLocalInput(d); });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function go(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await api(`/tournaments/${tid}/fixtures/playoffs`, { body: { stage, scheduledAt: new Date(when).toISOString() } }); onDone(); onClose(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <Modal title="Playoffs" onClose={onClose}>
      <form className="space-y-3" onSubmit={go}>
        <p className="text-sm text-slate-400">Teams are taken from the points table once every league match is done. With semi-finals played, the final is between the two winners.</p>
        <label className="block text-sm">Stage<select className={inputCls} value={stage} onChange={(e) => setStage(e.target.value as 'semis' | 'final')}><option value="final">Final (top two, or the semi-final winners)</option><option value="semis">Semi-finals (1st v 4th, 2nd v 3rd)</option></select></label>
        <label className="block text-sm">Date and time<input type="datetime-local" className={inputCls} value={when} onChange={(e) => setWhen(e.target.value)} required /></label>
        {err && <p role="alert" className="text-sm text-red-400">{err}</p>}
        <button className={primaryBtn + ' w-full'} disabled={busy}>{busy ? 'Creating…' : stage === 'final' ? 'Create the final' : 'Create semi-finals'}</button>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ awards
export function AwardsBlock({ tid }: { tid: string }) {
  const a = useFetch<any>(`/tournaments/${tid}/awards`, 30_000);
  if (a.loading && !a.data) return <Skeleton className="h-32" />;
  if (a.error && !a.data) return <ErrorBox message={a.error} retry={a.reload} />;
  const d = a.data;
  if (!d || (!d.awards.length && !d.playerOfTournament)) return null;
  return (
    <section>
      <h2 className="mb-2 text-lg font-bold">Awards</h2>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {d.playerOfTournament && <Card className="border-amber-700 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-amber-300">Player of the Tournament{!d.playerOfTournament.chosen && ' · leading'}</p><p className="mt-1 text-lg font-bold"><PlayerLink id={d.playerOfTournament.playerId} name={d.playerOfTournament.name} /></p><p className="text-xs text-slate-400">{d.playerOfTournament.team}{d.playerOfTournament.motm ? ` · ${d.playerOfTournament.motm} man of the match` : ''}</p></Card>}
        {d.awards.map((w: any) => <Card key={w.key} className="p-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{AWARD_TITLES[w.key] ?? w.title}</p><p className="mt-1 font-bold"><PlayerLink id={w.playerId} name={w.name} /></p><p className="text-xs text-slate-400">{w.team ? `${w.team} · ` : ''}{w.detail}</p></Card>)}
      </div>
      {d.motmLeaders.length > 0 && <p className="mt-2 text-xs text-slate-400">Man of the match: {d.motmLeaders.map((m: any) => `${m.name} ×${m.count}`).join(' · ')}</p>}
    </section>
  );
}

// ------------------------------------------------------------------ man of the match (match page)
export function MotmPanel({ matchId, current, onChange }: { matchId: string; current: any; onChange: () => void }) {
  const s = useFetch<any>(`/matches/${matchId}/motm-suggestions`);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function pick(playerId: string | null) {
    setBusy(true); setErr('');
    try { await api(`/matches/${matchId}/motm`, { method: 'PUT', body: { playerId } }); onChange(); s.reload(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">Man of the match</p>{current && <button className="text-xs text-slate-400 underline hover:text-red-300" disabled={busy} onClick={() => pick(null)}>Clear</button>}</div>
      {s.loading && !s.data ? <Skeleton className="h-16" /> : !s.data?.candidates.length ? <p className="text-sm text-slate-500">No stand-out performances found. Pick a player from the squads on the scorecard.</p> : (
        <ul className="space-y-1.5">{s.data.candidates.map((c: any, i: number) => (
          <li key={c.playerId} className="flex items-center justify-between gap-3 rounded-lg bg-slate-950 px-3 py-2 text-sm">
            <span><span className="font-medium">{c.name}</span>{c.team && <span className="ml-2 text-xs text-slate-500">{c.team}</span>}<span className="block text-xs text-slate-400">{c.summary}{i === 0 && ' · top performance'}</span></span>
            <button className={(s.data.current === c.playerId ? primaryBtn : ghostBtn) + ' !py-1.5 text-xs'} disabled={busy || s.data.current === c.playerId} onClick={() => pick(c.playerId)}>{s.data.current === c.playerId ? 'Chosen' : 'Choose'}</button>
          </li>))}</ul>
      )}
      {err && <p role="alert" className="text-sm text-red-400">{err}</p>}
    </Card>
  );
}

// ------------------------------------------------------------------ season history (public)
export function HistoryTab({ tid }: { tid: string }) {
  const h = useFetch<any>(`/tournaments/${tid}/history`);
  if (h.loading && !h.data) return <Skeleton className="h-40" />;
  if (h.error && !h.data) return <ErrorBox message={h.error} retry={h.reload} />;
  const list: any[] = [...(h.data?.seasons ?? [])].reverse();
  if (!list.length) return <Empty title="No seasons yet" />;
  return (
    <div className="space-y-3">
      {list.map((s) => (
        <Card key={s.tournamentId} className={`p-4 ${s.tournamentId === tid ? 'border-emerald-700' : ''}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">{s.seasonNo ? `Season ${s.seasonNo}` : s.name}<span className="ml-2 text-xs font-normal text-slate-500">{s.startDate ? new Date(s.startDate).getFullYear() : ''}</span></p>
            <span className="flex items-center gap-2">{s.status !== 'completed' && <Chip tone="amber">{label(s.status)}</Chip>}{s.tournamentId !== tid && <Link className="text-sm text-emerald-300 underline" to={`/tournaments/${s.tournamentId}`}>Open</Link>}</span>
          </div>
          {s.champion ? (
            <p className="mt-2 text-lg font-bold text-amber-300">🏆 {s.champion.team}<span className="ml-2 text-sm font-normal text-slate-300">{s.champion.captain ? `Captain ${s.champion.captain}` : ''}</span></p>
          ) : <p className="mt-2 text-sm text-slate-500">{s.status === 'completed' ? 'Champion not recorded' : 'In progress'}</p>}
          {s.runnerUp && <p className="text-sm text-slate-400">Runners-up: {s.runnerUp.team}{s.runnerUp.captain ? ` (Captain ${s.runnerUp.captain})` : ''}</p>}
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-300">
            {s.topRuns && <span>Most runs: <PlayerLink id={s.topRuns.playerId} name={s.topRuns.name} /> <b>{s.topRuns.value}</b></span>}
            {s.topWickets && <span>Most wickets: <PlayerLink id={s.topWickets.playerId} name={s.topWickets.name} /> <b>{s.topWickets.value}</b></span>}
            {s.playerOfTournament && <span>Player of the Tournament: <PlayerLink id={s.playerOfTournament.playerId} name={s.playerOfTournament.name} /></span>}
          </div>
        </Card>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ season controls (organizer)
export function SeasonPanel({ tid, d, teams, reload }: { tid: string; d: any; teams: any[]; reload: () => void }) {
  const s = useFetch<any>(`/tournaments/${tid}/season`);
  const awards = useFetch<any>(`/tournaments/${tid}/awards`);
  const nav = useNavigate();
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [champ, setChamp] = useState(''); const [runner, setRunner] = useState('');
  const [copyTeams, setCopyTeams] = useState(true);
  const [when, setWhen] = useState('');
  const [players, setPlayers] = useState<any[] | null>(null);
  async function act(fn: () => Promise<unknown>) { setBusy(true); setErr(''); try { await fn(); s.reload(); awards.reload(); reload(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); } }
  if (s.loading && !s.data) return <Skeleton className="h-40" />;
  if (s.error && !s.data) return <ErrorBox message={s.error} retry={s.reload} />;
  const v = s.data;
  const completed = d.status === 'completed';
  const shown = v.champion ?? v.suggestedChampion;

  async function loadPlayers() {
    if (players) return;
    const r = await api(`/tournaments/${tid}/teams`);
    const lists = await Promise.all(r.data.map((t: any) => api(`/teams/${t._id}/players`).then((x) => x.data.map((p: any) => ({ id: p.id, name: p.fullName, team: t.name })))));
    setPlayers(lists.flat());
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-4 text-sm">
        <p className="text-base font-bold">{v.seasonNo ? `Season ${v.seasonNo}` : 'This season'}</p>
        {shown ? (
          <div>
            <p className="text-lg font-bold text-amber-300">🏆 {shown.name}</p>
            <p className="text-xs text-slate-400">{v.champion ? `Recorded${v.champion.decidedBy ? ` (${v.champion.decidedBy === 'final' ? 'won the final' : v.champion.decidedBy === 'table' ? 'top of the table' : 'set by you'})` : ''}` : `Suggested: ${v.suggestedChampion.decidedBy === 'final' ? 'won the final' : 'top of the points table'}. It is recorded automatically when you complete the season.`}{shown.runnerUp ? ` Runners-up: ${shown.runnerUp.name}.` : ''}</p>
          </div>
        ) : <p className="text-slate-400">{v.finalPending ? 'The final has not been played yet.' : 'The champion appears once matches are played (or set it yourself below).'}</p>}
        <details><summary className="cursor-pointer text-slate-300">Set the champion by hand</summary>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="text-xs text-slate-400">Champion<select className={inputCls + ' mt-1'} value={champ} onChange={(e) => setChamp(e.target.value)}><option value="">Choose a team</option>{teams.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}</select></label>
            <label className="text-xs text-slate-400">Runners-up<select className={inputCls + ' mt-1'} value={runner} onChange={(e) => setRunner(e.target.value)}><option value="">Optional</option>{teams.filter((t) => t._id !== champ).map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}</select></label>
            <button className={ghostBtn + ' !py-2'} disabled={busy || !champ} onClick={() => act(() => api(`/tournaments/${tid}/champion`, { method: 'PUT', body: { teamId: champ, ...(runner ? { runnerUpTeamId: runner } : {}) } }))}>Save</button>
          </div></details>
        <details onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && void loadPlayers()}><summary className="cursor-pointer text-slate-300">Player of the Tournament{awards.data?.playerOfTournament ? `: ${awards.data.playerOfTournament.name}${awards.data.playerOfTournament.chosen ? '' : ' (suggested)'}` : ''}</summary>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select className={inputCls + ' !w-auto'} aria-label="Player of the Tournament" defaultValue="" onChange={(e) => e.target.value && act(() => api(`/tournaments/${tid}/awards/player-of-tournament`, { method: 'PUT', body: { playerId: e.target.value } }))}><option value="">{players ? 'Choose a player' : 'Loading…'}</option>{(players ?? []).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.team}</option>)}</select>
            {awards.data?.playerOfTournament?.chosen && <button className="text-xs text-slate-400 underline" onClick={() => act(() => api(`/tournaments/${tid}/awards/player-of-tournament`, { method: 'PUT', body: { playerId: null } }))}>Use the suggestion instead</button>}
          </div></details>
        {shown && <ShareButton text={`🏆 ${shown.name} are the ${d.name}${v.seasonNo ? ` Season ${v.seasonNo}` : ''} champions!`} filename="champions.png" url={`${location.origin}/tournaments/${tid}`}
          card={() => ({ kicker: `${d.name}${v.seasonNo ? ` · Season ${v.seasonNo}` : ''}`, title: 'Champions', highlight: `🏆 ${shown.name}`, rows: [...(shown.runnerUp ? [{ left: 'Runners-up', right: shown.runnerUp.name }] : []), ...(awards.data?.awards ?? []).slice(0, 3).map((a: any) => ({ left: AWARD_TITLES[a.key] ?? a.title, right: a.name }))] })} />}
      </Card>

      <Card className="space-y-3 p-4 text-sm">
        <p className="font-semibold">Carry over to the next season</p>
        {!completed ? <p className="text-slate-400">Mark the season completed (Tournament actions above). Every player’s runs, wickets, awards and titles are then saved, so captains can bid on real numbers next season.</p>
          : v.nextSeasonId ? <p>Next season is ready. <Link className="text-emerald-300 underline" to={`/tournaments/${v.nextSeasonId}`}>Open it</Link></p>
          : (
            <>
              <p className="text-slate-300">{v.statsSnapshotAt ? `Player stats saved ${new Date(v.statsSnapshotAt).toLocaleString()}.` : 'Player stats have not been saved yet.'} Next season keeps the same league, rules and auction setup. Captains and squads start fresh; returning players keep their history because they are matched by name.</p>
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-xs text-slate-400">Starts <span className="text-slate-500">(optional)</span><input type="date" className={inputCls + ' mt-1'} value={when} onChange={(e) => setWhen(e.target.value)} /></label>
                <label className="flex items-center gap-2 text-slate-300"><input type="checkbox" checked={copyTeams} onChange={(e) => setCopyTeams(e.target.checked)} />Keep team names</label>
              </div>
              <div className="flex flex-wrap gap-2">
                <button className={primaryBtn} disabled={busy} onClick={() => act(async () => { const r = await api(`/tournaments/${tid}/next-season`, { body: { copyTeamNames: copyTeams, ...(when ? { startDate: new Date(when).toISOString() } : {}) } }); nav(`/tournaments/${r.data.tournamentId}`); })}>Start next season</button>
                <button className={ghostBtn} disabled={busy} onClick={() => act(() => api(`/tournaments/${tid}/season/snapshot`, { body: {} }))}>Save player stats again</button>
              </div>
            </>
          )}
      </Card>
      {err && <p role="alert" className="text-sm text-red-400">{err}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ returning players (auction setup)
export function ReturningPlayers({ tid }: { tid: string }) {
  const r = useFetch<any[]>(`/tournaments/${tid}/returning-players`);
  if (!r.data?.length) return null;
  const csv = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = ['Name,Age,Category,Past runs,Past wickets,Titles', ...r.data!.map((p) => [p.name, '', p.suggestedCategory === 'marquee' ? 'Marquee' : p.suggestedCategory === 'set1' ? 'Set 1' : 'Set 2', p.career.runs, p.career.wickets, p.career.titles].map(esc).join(','))];
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv' })), download: 'returning-players.csv' });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <Card className="space-y-2 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">Returning players <span className="font-normal text-slate-400">· {r.data.length} from earlier seasons</span></p><button className={ghostBtn + ' !py-1.5 text-xs'} onClick={csv}>⬇ Start my sheet (CSV)</button></div>
      <p className="text-xs text-slate-400">Suggested categories come from last seasons’ performance (top fifth Marquee, next three-tenths Set 1, the rest Set 2). Fill in ages, add the new players, save as .xlsx and upload.</p>
      <ul className="max-h-56 space-y-1 overflow-y-auto">{r.data.map((p) => <li key={p.playerId} className="flex items-center justify-between gap-2 rounded-lg bg-slate-950 px-3 py-1.5"><span><PlayerLink id={p.playerId} name={p.name} /></span><span className="whitespace-nowrap text-xs text-slate-400">{p.career.runs} runs · {p.career.wickets} wkts{p.career.titles ? ` · 🏆${p.career.titles}` : ''} · <Chip tone={p.suggestedCategory === 'marquee' ? 'amber' : 'slate'}>{p.suggestedCategory === 'marquee' ? 'Marquee' : p.suggestedCategory === 'set1' ? 'Set 1' : 'Set 2'}</Chip></span></li>)}</ul>
    </Card>
  );
}

// ------------------------------------------------------------------ previous / next season buttons
interface Neighbour { id: string; name: string; seasonNo: number | null }
interface Nav {
  league: { id: string; name: string } | null; seasonNo: number | null; status: string;
  prev: Neighbour | null; next: (Neighbour & { status: string }) | null;
  canCreateNext: boolean; suggestedName: string; suggestedNo: number; teams: number;
}

/**
 * Sits at the top of every season's page: "PPL 1" has a button to PPL 2, PPL 2 to PPL 3, and so on. On the newest season the
 * organizer gets "Create PPL 5" instead (once the season is completed, so its results can be carried over).
 */
export function SeasonNav({ tid }: { tid: string }) {
  const nav = useFetch<Nav>(`/tournaments/${tid}/season-nav`);
  const [creating, setCreating] = useState(false);
  const n = nav.data;
  if (!n || (!n.prev && !n.next && !n.canCreateNext)) return null;
  const title = (x: Neighbour) => seasonTitle(x.name, x.seasonNo);
  const nextTitle = seasonTitle(n.suggestedName, n.suggestedNo);
  const nextBtn = 'min-w-0 truncate';
  return (
    <>
      <nav aria-label="Seasons" className="flex flex-wrap items-center justify-between gap-2">
        {n.prev ? <Link to={`/tournaments/${n.prev.id}`} className={ghostBtn + ' !py-2 text-sm'}>← {title(n.prev)}</Link> : <span />}
        {n.next ? (
          <Link to={`/tournaments/${n.next.id}`} className={primaryBtn + ' !py-2 text-sm'}><span className={nextBtn}>{title(n.next)}</span>{n.next.status === 'draft' && <Chip tone="amber">Draft</Chip>} →</Link>
        ) : n.canCreateNext ? (
          n.status === 'completed'
            ? <button className={primaryBtn + ' !py-2 text-sm'} onClick={() => setCreating(true)}>＋ Create {nextTitle}</button>
            : <p className="max-w-xs text-right text-xs text-slate-400">Mark this season completed (Tournament actions below) to create {nextTitle}.</p>
        ) : null}
      </nav>
      {creating && <CreateSeasonModal tid={tid} nav={n} onClose={() => setCreating(false)} />}
    </>
  );
}

function CreateSeasonModal({ tid, nav, onClose }: { tid: string; nav: Nav; onClose: () => void }) {
  const go = useNavigate();
  const [name, setName] = useState(nav.suggestedName);
  const [start, setStart] = useState('');
  const [copyTeams, setCopyTeams] = useState(nav.teams > 0);
  const [auction, setAuction] = useState(true);
  const [captains, setCaptains] = useState(nav.teams >= 2 ? String(nav.teams) : '');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const body = { name: name.trim(), copyTeamNames: copyTeams, auctionEnabled: auction, ...(start ? { startDate: new Date(start).toISOString() } : {}), ...(captains ? { captainCount: Number(captains) } : {}) };
      const r = await api(`/tournaments/${tid}/next-season`, { body });
      go(`/tournaments/${r.data.tournamentId}${auction ? '?tab=auction' : ''}`);
    } catch (x) { setErr((x as Error).message); if (x instanceof ApiError && x.code === 'NEXT_SEASON_EXISTS') setTimeout(() => location.reload(), 1500); } finally { setBusy(false); }
  }
  return (
    <Modal title={`Create ${seasonTitle(name || nav.suggestedName, nav.suggestedNo)}`} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <p className="text-sm text-slate-400">The new season joins the same league as a draft. Every player’s earlier seasons are carried over, so captains see their record when the player comes up in the auction.</p>
        <label className="block text-sm">Name<input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm">Starts <span className="text-slate-500">(optional)</span><input type="date" className={inputCls} value={start} onChange={(e) => setStart(e.target.value)} /></label>
          <label className="text-sm">Captains / teams<input type="number" min={2} max={32} className={inputCls} value={captains} onChange={(e) => setCaptains(e.target.value)} placeholder="e.g. 6" /></label>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={auction} onChange={(e) => setAuction(e.target.checked)} />Run a player auction</label>
        {nav.teams > 0 && <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={copyTeams} onChange={(e) => setCopyTeams(e.target.checked)} />Keep the {nav.teams} team names (squads and captains start empty)</label>}
        {err && <p role="alert" className="text-sm text-red-400">{err}</p>}
        <button className={primaryBtn + ' w-full'} disabled={busy || !name.trim()}>{busy ? 'Creating…' : `Create ${seasonTitle(name || nav.suggestedName, nav.suggestedNo)}`}</button>
      </form>
    </Modal>
  );
}
