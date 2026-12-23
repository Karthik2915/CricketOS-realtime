import { FormEvent, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { AuctionPanel, Squad, toLocalInput } from '../components/TournamentParts';
import { seasonTitle } from '../components/HistoryParts';
import { AwardsBlock, GenerateFixtures, HistoryTab, Playoffs, SeasonNav, SeasonPanel } from '../components/SeasonParts';
import { ShareButton } from '../components/ShareButton';
import { Card, Chip, Empty, ErrorBox, LiveDot, Modal, PageTitle, Skeleton, Table, Tabs, ghostBtn, inputCls, primaryBtn, td, th } from '../components/ui';
import { fmtDate, fmtDateTime, fmtOvers, label, useFetch, useTitle } from '../hooks';
import { currentUserId } from '../session';

type Tab = 'matches' | 'table' | 'stats' | 'teams' | 'auction' | 'history' | 'season';

interface Fx {
  id: string; status: string; stage?: string; label?: string | null; scheduledAt?: string; ground: string; overs: number; playersPerSide: number | null;
  teamA: { id: string; name: string; shortName?: string }; teamB: { id: string; name: string; shortName?: string };
  tossRecorded: boolean; result: { text: string; winnerTeamId: string | null } | null; canScore: boolean;
  innings: { inningsNo: number; battingTeam: string; runs: number; wickets: number; legalBalls: number; ballsPerOver: number; completed: boolean }[];
}

const tone = (s: string) => (s === 'completed' ? 'emerald' : s === 'in_progress' || s === 'innings_break' ? 'amber' : 'slate') as 'emerald' | 'amber' | 'slate';

function FixtureForm({ tid, teams, defaults, onDone, onClose }: { tid: string; teams: any[]; defaults: { ground?: string; overs?: number }; onDone: () => void; onClose: () => void }) {
  const [a, setA] = useState(''); const [b, setB] = useState('');
  const [when, setWhen] = useState(() => toLocalInput(new Date(Date.now() + 24 * 3_600_000)));
  const [ground, setGround] = useState(defaults.ground ?? '');
  const [overs, setOvers] = useState(String(defaults.overs ?? 20));
  const [pps, setPps] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      await api(`/tournaments/${tid}/matches`, { body: { teamA: a, teamB: b, scheduledAt: new Date(when).toISOString(), ground: ground || undefined, overs: Number(overs), ...(pps ? { playersPerSide: Number(pps) } : {}) } });
      onDone(); onClose();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  const opt = (skip: string) => teams.filter((t) => t._id !== skip).map((t) => <option key={t._id} value={t._id}>{t.name}</option>);
  return (
    <Modal title="Schedule a match" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm">Team A<select className={inputCls} value={a} onChange={(e) => setA(e.target.value)} required><option value="">Select</option>{opt(b)}</select></label>
          <label className="text-sm">Team B<select className={inputCls} value={b} onChange={(e) => setB(e.target.value)} required><option value="">Select</option>{opt(a)}</select></label>
        </div>
        <label className="block text-sm">Date and time<input type="datetime-local" className={inputCls} value={when} onChange={(e) => setWhen(e.target.value)} required /></label>
        <label className="block text-sm">Ground<input className={inputCls} value={ground} onChange={(e) => setGround(e.target.value)} maxLength={120} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm">Overs<input type="number" min={1} max={100} className={inputCls} value={overs} onChange={(e) => setOvers(e.target.value)} required /></label>
          <label className="text-sm">Players per side <span className="text-slate-500">(optional)</span><input type="number" min={2} max={11} className={inputCls} value={pps} onChange={(e) => setPps(e.target.value)} placeholder="Squad size" /></label>
        </div>
        {err && <p role="alert" className="text-sm text-red-400">{err}</p>}
        <button className={primaryBtn + ' w-full'} disabled={busy || !a || !b}>{busy ? 'Saving…' : 'Schedule match'}</button>
      </form>
    </Modal>
  );
}

function ScorersModal({ m, onClose }: { m: Fx; onClose: () => void }) {
  const list = useFetch<{ id: string; name: string; email: string }[]>(`/matches/${m.id}/scorers`);
  const [email, setEmail] = useState(''); const [err, setErr] = useState('');
  async function add(e: FormEvent) { e.preventDefault(); setErr(''); try { await api(`/matches/${m.id}/scorers`, { body: { email } }); setEmail(''); list.reload(); } catch (x) { setErr((x as Error).message); } }
  async function remove(id: string) { try { await api(`/matches/${m.id}/scorers/${id}`, { method: 'DELETE' }); list.reload(); } catch (x) { setErr((x as Error).message); } }
  return (
    <Modal title={`Scorers · ${m.teamA.name} v ${m.teamB.name}`} onClose={onClose}>
      <p className="mb-3 text-sm text-slate-400">The organizer can always score. Add anyone with a CricketOS account by email.</p>
      {list.data?.length ? <ul className="mb-3 space-y-1">{list.data.map((u) => <li key={u.id} className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-2 text-sm"><span>{u.name} <span className="text-slate-500">{u.email}</span></span><button className="text-xs text-slate-400 underline hover:text-red-300" onClick={() => remove(u.id)}>Remove</button></li>)}</ul> : <p className="mb-3 text-sm text-slate-500">No extra scorers yet.</p>}
      <form onSubmit={add} className="flex gap-2"><input type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="scorer@example.com" aria-label="Scorer email" required /><button className={primaryBtn}>Add</button></form>
      {err && <p role="alert" className="mt-2 text-sm text-red-400">{err}</p>}
    </Modal>
  );
}

function MatchCard({ m, organizer, onChange }: { m: Fx; organizer: boolean; onChange: () => void }) {
  const [scorers, setScorers] = useState(false);
  const [err, setErr] = useState('');
  const live = m.status === 'in_progress' || m.status === 'innings_break';
  const over = ['completed', 'abandoned', 'cancelled'].includes(m.status);
  async function act(fn: () => Promise<unknown>) { setErr(''); try { await fn(); onChange(); } catch (x) { setErr((x as Error).message); } }
  const started = m.innings.length > 0 || live || over;
  return (
    <Card className="p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-400">{m.stage && m.stage !== 'league' && m.label ? <b className="mr-1 text-amber-300">{m.label} ·</b> : null}{m.scheduledAt ? fmtDateTime(m.scheduledAt) : 'Time TBA'} · {m.overs} ov{m.ground ? ` · ${m.ground}` : ''}</p>
        <span className="flex items-center gap-2">{live && <LiveDot />}<Chip tone={tone(m.status)}>{label(m.status)}</Chip></span>
      </div>
      {[m.teamA, m.teamB].map((t) => {
        const inns = m.innings.filter((i) => i.battingTeam === t.id);
        return (
          <div key={t.id} className={`flex items-center justify-between gap-3 border-t border-slate-800 py-2 first:border-t-0 ${m.result?.winnerTeamId === t.id ? 'font-bold text-emerald-300' : ''}`}>
            <span>{t.name}</span>
            <span className="text-right tabular-nums">{inns.length ? inns.map((i) => `${i.runs}/${i.wickets} (${fmtOvers(i.legalBalls, i.ballsPerOver)})`).join(' & ') : '—'}</span>
          </div>
        );
      })}
      {m.result && <p className="mt-1 text-sm text-slate-300">{m.result.text}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Link to={`/matches/${m.id}`} className={ghostBtn + ' !py-1.5 text-sm'}>{started ? 'Scorecard' : 'Details'}</Link>
        {m.canScore && !over && <Link to={`/score/${m.id}`} className={primaryBtn + ' !py-1.5 text-sm'}>{live ? 'Resume scoring' : 'Score this match'}</Link>}
        {organizer && !started && m.status !== 'postponed' && <>
          <button className={ghostBtn + ' !py-1.5 text-sm'} onClick={() => setScorers(true)}>Scorers</button>
          <button className="text-sm text-slate-400 underline hover:text-red-300" onClick={() => confirm('Cancel this fixture?') && act(() => api(`/matches/${m.id}`, { method: 'DELETE' }))}>Cancel fixture</button>
        </>}
        {organizer && !over && (
          <button className="ml-auto text-sm text-slate-400 underline hover:text-red-300" onClick={() => { const reason = prompt(live ? 'Reason for abandoning the match?' : 'Reason for postponing/abandoning?'); if (reason && reason.trim().length >= 3) act(() => api(`/matches/${m.id}/abandon`, { body: { reason: reason.trim(), kind: live || m.innings.length ? 'abandoned' : 'postponed' } })); }}>{live || m.innings.length ? 'Abandon' : 'Postpone'}</button>
        )}
      </div>
      {err && <p role="alert" className="mt-2 text-sm text-red-400">{err}</p>}
      {scorers && <ScorersModal m={m} onClose={() => setScorers(false)} />}
    </Card>
  );
}

function Matches({ tid, d, organizer, teams }: { tid: string; d: any; organizer: boolean; teams: any[] }) {
  const ms = useFetch<Fx[]>(`/tournaments/${tid}/matches`, 15_000);
  const [form, setForm] = useState(false);
  const [auto, setAuto] = useState(false);
  const [playoffs, setPlayoffs] = useState(false);
  const list = ms.data ?? [];
  const groups: [string, Fx[]][] = [
    ['Live', list.filter((m) => m.status === 'in_progress' || m.status === 'innings_break')],
    ['Upcoming', list.filter((m) => ['scheduled', 'ready', 'postponed'].includes(m.status))],
    ['Results', list.filter((m) => ['completed', 'abandoned'].includes(m.status)).reverse()],
  ];
  return (
    <div className="space-y-5">
      {organizer && d.status !== 'completed' && (teams.length >= 2
        ? <div className="flex flex-wrap gap-2"><button className={primaryBtn} onClick={() => setForm(true)}>＋ Schedule a match</button><button className={ghostBtn} onClick={() => setAuto(true)}>⚡ Auto-create fixtures</button><button className={ghostBtn} onClick={() => setPlayoffs(true)}>Playoffs</button></div>
        : <p className="text-sm text-slate-400">Add at least two teams to schedule matches.</p>)}
      {ms.loading && !ms.data ? <Skeleton className="h-32" /> : ms.error && !ms.data ? <ErrorBox message={ms.error} retry={ms.reload} />
        : !list.length ? <Empty title="No matches yet" hint={organizer ? 'Schedule the first fixture.' : 'Fixtures will appear here once they are scheduled.'} />
        : groups.filter(([, g]) => g.length).map(([title, g]) => (
          <section key={title}><h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-400">{title}</h3><div className="space-y-3">{g.map((m) => <MatchCard key={m.id} m={m} organizer={organizer} onChange={ms.reload} />)}</div></section>))}
      {auto && <GenerateFixtures tid={tid} hasFixtures={list.some((m) => (m.stage ?? 'league') === 'league')} onDone={ms.reload} onClose={() => setAuto(false)} />}
      {playoffs && <Playoffs tid={tid} onDone={ms.reload} onClose={() => setPlayoffs(false)} />}
      {form && <FixtureForm tid={tid} teams={teams} defaults={{ ground: d.ground, overs: d.oversPerInnings }} onDone={ms.reload} onClose={() => setForm(false)} />}
    </div>
  );
}

function Standings({ tid }: { tid: string }) {
  const st = useFetch<any[]>(`/tournaments/${tid}/standings`, 30_000);
  if (st.loading && !st.data) return <Skeleton className="h-40" />;
  if (st.error && !st.data) return <ErrorBox message={st.error} retry={st.reload} />;
  if (!st.data?.length) return <Empty title="No teams yet" />;
  return (
    <Card><Table>
      <thead><tr><th className={th}>#</th><th className={th + ' !text-left'}>Team</th><th className={th}>P</th><th className={th}>W</th><th className={th}>L</th><th className={th}>T/NR</th><th className={th}>NRR</th><th className={th}>Pts</th><th className={th}>Form</th></tr></thead>
      <tbody>{st.data.map((r) => (
        <tr key={r.teamId} className="border-t border-slate-800">
          <td className={td}>{r.position}</td><td className={td + ' !text-left font-medium'}>{r.name}</td>
          <td className={td}>{r.played}</td><td className={td}>{r.won}</td><td className={td}>{r.lost}</td><td className={td}>{(r.tied ?? 0) + (r.noResult ?? 0)}</td>
          <td className={td}>{r.nrr > 0 ? '+' : ''}{Number(r.nrr ?? 0).toFixed(3)}</td><td className={td + ' font-bold'}>{r.points}</td>
          <td className={td}><span className="inline-flex gap-0.5">{(r.form ?? []).map((f: string, i: number) => <span key={i} className={`grid h-5 w-5 place-items-center rounded text-[10px] font-bold ${f === 'W' ? 'bg-emerald-700' : f === 'L' ? 'bg-red-800' : 'bg-slate-700'}`}>{f}</span>)}</span></td>
        </tr>))}</tbody>
    </Table><p className="border-t border-slate-800 p-3 text-xs text-slate-500">2 points for a win, 1 each for a tie or no result. Ranked by points, then net run rate.</p></Card>
  );
}

function Stats({ tid }: { tid: string }) {
  const s = useFetch<{ runs: any[]; wickets: any[]; sixes: any[] }>(`/tournaments/${tid}/stats`, 30_000);
  if (s.loading && !s.data) return <Skeleton className="h-40" />;
  if (s.error && !s.data) return <ErrorBox message={s.error} retry={s.reload} />;
  const cols: [keyof NonNullable<typeof s.data>, string][] = [['runs', 'Most runs'], ['wickets', 'Most wickets'], ['sixes', 'Most sixes']];
  if (!s.data || !cols.some(([k]) => s.data![k].length)) return <Empty title="No stats yet" hint="Leaderboards fill in as matches are scored." />;
  return (
    <div className="space-y-6"><AwardsBlock tid={tid} /><div className="grid gap-3 md:grid-cols-3">{cols.map(([k, t]) => (
      <Card key={k} className="p-4"><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">{t}</p>
        {s.data![k].length ? <ol className="space-y-2">{s.data![k].map((r: any) => <li key={r.playerId} className="flex items-center justify-between gap-2 text-sm"><span className="truncate"><span className="mr-2 text-slate-500">{r.rank}</span>{r.name}{r.team && <span className="ml-1 text-xs text-slate-500">{r.team}</span>}</span><span className="font-bold tabular-nums">{r.value}</span></li>)}</ol> : <p className="text-sm text-slate-500">—</p>}</Card>))}</div></div>
  );
}

function Teams({ tid, d, organizer, teams, refresh }: { tid: string; d: any; organizer: boolean; teams: ReturnType<typeof useFetch<any[]>>; refresh: () => void }) {
  const [name, setName] = useState(''); const [err, setErr] = useState('');
  const [links, setLinks] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const me = currentUserId();
  const expected: number | undefined = d.captainCount;
  const full = !!expected && (teams.data?.length ?? 0) >= expected;
  async function addTeam(e: FormEvent) { e.preventDefault(); setErr(''); try { await api(`/tournaments/${tid}/teams`, { body: { name } }); setName(''); refresh(); } catch (x) { setErr((x as Error).message); } }
  async function invite(teamId: string) { try { const r = await api(`/tournaments/${tid}/invitations`, { body: { role: 'captain', teamId } }); setLinks((p) => ({ ...p, [teamId]: `${location.origin}/join/${r.data.token}` })); } catch (x) { setErr((x as Error).message); } }
  async function removeTeam(id: string) { if (!confirm('Delete this team?')) return; setErr(''); try { await api(`/teams/${id}`, { method: 'DELETE' }); refresh(); } catch (x) { setErr((x as Error).message); } }
  return (
    <section>
      <h2 className="mb-3 text-lg font-bold">Teams{expected ? <span className="ml-2 text-sm font-normal text-slate-400">{teams.data?.length ?? 0} of {expected}</span> : null}</h2>
      {organizer && !full && <form onSubmit={addTeam} className="mb-3 flex gap-2"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="New team name" aria-label="New team name" required /><button className={primaryBtn}>Add</button></form>}
      {err && <p role="alert" className="mb-2 text-sm text-red-400">{err}</p>}
      {teams.loading && !teams.data ? <Skeleton className="h-20" /> : !teams.data?.length ? <Empty title="No teams yet" hint={organizer ? 'Add teams, then share a captain link with each captain.' : 'The organizer hasn’t added teams.'} />
        : <div className="space-y-2">{teams.data.map((tm) => {
          const mine = !!me && String(tm.captainUserId) === me;
          const shown = open[tm._id] ?? mine;
          return (
            <Card key={tm._id} className={`p-4 ${mine ? 'border-emerald-700' : ''}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="font-semibold">{tm.name}{mine && <span className="ml-2 align-middle"><Chip tone="emerald">Your team</Chip></span>}</p><p className="text-xs text-slate-400">{tm.squad?.length ?? 0} players · {tm.captainUserId ? 'Captain joined' : 'No captain yet'}</p></div>
                <div className="flex gap-2">
                  {organizer && !tm.captainUserId && <button className={ghostBtn + ' !py-2 text-sm'} onClick={() => invite(tm._id)}>Captain link</button>}
                  <button className={ghostBtn + ' !py-2 text-sm'} aria-expanded={shown} onClick={() => setOpen((p) => ({ ...p, [tm._id]: !shown }))}>{mine || organizer ? 'Squad' : 'View squad'}</button>
                  {organizer && <button className="px-2 text-sm text-slate-400 underline hover:text-red-300" onClick={() => removeTeam(tm._id)}>Delete</button>}
                </div>
              </div>
              {links[tm._id] && <div className="mt-3"><input readOnly className={inputCls + ' text-xs'} value={links[tm._id]} onFocus={(e) => e.currentTarget.select()} aria-label="Captain invitation link" /><p className="mt-1 text-xs text-slate-500">Shown once. Expires in 7 days.</p></div>}
              {shown && <Squad team={tm} canManage={mine || organizer} onChange={refresh} />}
            </Card>);
        })}</div>}
    </section>
  );
}

function Manage({ d, reload }: { d: any; reload: () => void }) {
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function patch(body: object, ask?: string) { if (ask && !confirm(ask)) return; setBusy(true); setErr(''); try { await api(`/tournaments/${d.id ?? d._id}`, { method: 'PATCH', body }); reload(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); } }
  return (
    <Card className="flex flex-wrap items-center gap-2 p-3 text-sm">
      {d.status === 'draft' && <button className={primaryBtn + ' !py-2'} disabled={busy} onClick={() => patch({ status: 'active' }, 'Publish this tournament? It becomes visible to everyone unless it is private.')}>Publish</button>}
      {d.status === 'active' && <button className={ghostBtn + ' !py-2'} disabled={busy} onClick={() => patch({ status: 'completed' }, 'Mark this tournament as completed?')}>Mark completed</button>}
      {d.status === 'completed' && <button className={ghostBtn + ' !py-2'} disabled={busy} onClick={() => patch({ status: 'active' })}>Reopen</button>}
      <button className={ghostBtn + ' !py-2'} disabled={busy} onClick={() => patch({ visibility: d.visibility === 'private' ? 'public' : 'private' })}>{d.visibility === 'private' ? 'Make public' : 'Make private'}</button>
      {err && <span role="alert" className="text-red-400">{err}</span>}
    </Card>
  );
}

export function TournamentDetail() {
  const { id } = useParams();
  const tid = String(id);
  const [sp, setSp] = useSearchParams();
  const t = useFetch<any>(`/tournaments/${tid}`);
  const teams = useFetch<any[]>(`/tournaments/${tid}/teams`, 15_000);
  const auction = useFetch<any>(`/tournaments/${tid}/auction-status`, 10_000);
  useTitle(t.data?.name ?? 'Tournament');
  const tab = (sp.get('tab') as Tab) || 'matches';
  const setTab = (v: Tab) => setSp(v === 'matches' ? {} : { tab: v }, { replace: true });
  const refresh = () => { teams.reload(); auction.reload(); };

  if (t.loading && !t.data) return <Skeleton className="h-48" />;
  if (t.error || !t.data) return <ErrorBox message={t.error || 'Not found'} retry={t.reload} />;
  const d = t.data;
  const organizer = String(d.organizerUserId) === currentUserId();
  const tabs: { v: Tab; t: string }[] = [{ v: 'matches', t: 'Matches' }, { v: 'table', t: 'Points table' }, { v: 'stats', t: 'Stats' }, { v: 'teams', t: 'Teams' }, ...(d.auctionEnabled ? [{ v: 'auction' as Tab, t: 'Auction' }] : []), { v: 'history' as Tab, t: 'Seasons' }, ...(organizer ? [{ v: 'season' as Tab, t: 'Season & awards' }] : [])];
  return (
    <div className="space-y-5">
      <PageTitle title={seasonTitle(d.name, d.seasonNo)} sub={`${d.ground}, ${d.city}`} />
      <div className="-mt-3"><SeasonNav tid={tid} /></div>
      <div className="-mt-3 flex justify-end"><ShareButton text={`${d.name}${d.seasonNo ? ` Season ${d.seasonNo}` : ''} on CricketOS`} filename="tournament.png" card={() => ({ kicker: `${d.city} · ${label(d.format)}`, title: d.seasonNo ? `${d.name} Season ${d.seasonNo}` : d.name, rows: [{ left: d.ground }], footer: 'Fixtures, points table and live scores · CricketOS' })} /></div>
      <div className="flex flex-wrap gap-1.5"><Chip tone="emerald">{label(d.category)}</Chip><Chip>{label(d.format)}</Chip>{['limited_overs', 'box_cricket', 'pair_cricket'].includes(d.format) && d.oversPerInnings && <Chip>{d.oversPerInnings} overs</Chip>}<Chip>{label(d.ballType)} ball</Chip><Chip>{label(d.pitchType)}</Chip>{d.freeHitOnNoBall && <Chip>Free hit</Chip>}{d.auctionEnabled && <Chip tone="amber">Auction</Chip>}{d.status === 'draft' && <Chip tone="amber">Draft</Chip>}{d.status === 'completed' && <Chip>Completed</Chip>}{d.visibility === 'private' && <Chip>Private</Chip>}{organizer && <Chip tone="sky">You organize this</Chip>}</div>
      <Card className="p-4 text-sm text-slate-300"><p>{fmtDate(d.startDate)}{d.endDate ? ` – ${fmtDate(d.endDate)}` : ''} · {d.timezone}</p>{d.description && <p className="mt-2 whitespace-pre-line text-slate-400">{d.description}</p>}</Card>
      {organizer && <Manage d={d} reload={t.reload} />}
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'matches' && <Matches tid={tid} d={d} organizer={organizer} teams={teams.data ?? []} />}
      {tab === 'table' && <Standings tid={tid} />}
      {tab === 'stats' && <Stats tid={tid} />}
      {tab === 'teams' && <Teams tid={tid} d={d} organizer={organizer} teams={teams} refresh={refresh} />}
      {tab === 'history' && <HistoryTab tid={tid} />}
      {tab === 'season' && organizer && <SeasonPanel tid={tid} d={d} teams={teams.data ?? []} reload={t.reload} />}
      {tab === 'auction' && d.auctionEnabled && (auction.data ? <AuctionPanel tid={tid} isOrganizer={organizer} status={auction.data} reload={refresh} /> : <Skeleton className="h-32" />)}
    </div>
  );
}
