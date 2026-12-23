import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useAuth } from '../api';
import { Card, Chip, Empty, ErrorBox, LiveDot, Skeleton, primaryBtn, inputCls } from '../components/ui';
import { fmtDate, fmtDateTime, fmtOvers, label, relTime, useDebounced, useFetch, useNow, useTitle } from '../hooks';
import { useRoom } from '../socket';

interface TeamLite { id: string; name: string; shortName?: string }
interface Score { inningsNo: number; battingTeamId: string; runs: number; wickets: number; legalBalls: number; ballsPerOver: number; chase: string | null; innings: { teamId: string; runs: number; wickets: number; legalBalls: number }[] }
interface M { id: string; status: string; overs: number; ground?: string; scheduledAt?: string; tournament: { id: string; name: string; city?: string }; teamA: TeamLite; teamB: TeamLite; score: Score | null; result: string | null; winnerTeamId: string | null }
interface T { id: string; name: string; city: string; ground: string; category: string; format: string; oversPerInnings?: number; startDate?: string; endDate?: string; auctionEnabled: boolean; teams?: number; seasonNo?: number | null }
interface Leader { playerId: string; name: string; team?: string; value: number; rank: number }
interface Feed {
  serverTime: string;
  stats: { tournaments: number; matchesPlayed: number; matchesLive: number; teams: number; players: number };
  live: M[]; recent: M[]; fixtures: M[]; ongoing: T[]; upcoming: T[];
  auctions: { id: string; name: string; status: string; scheduledAt?: string; tournamentId: string; tournamentName: string }[];
  leaders: { runs: Leader[]; wickets: Leader[]; sixes: Leader[] };
  me: null | { name: string; hasPlayerProfile: boolean; organizing: number; toScore: Omit<M, 'score' | 'result' | 'winnerTeamId' | 'overs'>[]; nextMatch: (Omit<M, 'score' | 'result' | 'winnerTeamId' | 'overs'>) | null };
}

const nm = (t?: TeamLite) => t?.shortName || t?.name || 'TBA';

function ScoreLines({ m }: { m: M }) {
  const s = m.score;
  if (!s) return <p className="mt-2 text-slate-400">Starting soon</p>;
  return (
    <div className="mt-2 space-y-1">
      {s.innings.map((i, k) => {
        const team = i.teamId === m.teamA.id ? m.teamA : m.teamB;
        const current = k === s.innings.length - 1;
        return (
          <p key={k} className={`flex items-baseline justify-between ${current ? 'text-2xl font-bold' : 'text-base text-slate-300'} tabular-nums`}>
            <span className="truncate pr-2 text-sm font-medium">{nm(team)}</span>
            <span>{i.runs}/{i.wickets} <span className="text-xs font-normal text-slate-400">({fmtOvers(i.legalBalls, s.ballsPerOver)})</span></span>
          </p>
        );
      })}
    </div>
  );
}

function LiveCard({ m, flash }: { m: M; flash: boolean }) {
  return (
    <Link to={`/matches/${m.id}`} className="block min-w-[260px] snap-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 sm:min-w-0">
      <Card className={`h-full p-4 transition hover:border-emerald-700 ${flash ? 'border-emerald-500' : ''}`}>
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="flex items-center gap-1.5 font-semibold text-red-400"><LiveDot />{m.status === 'innings_break' ? 'INNINGS BREAK' : 'LIVE'}</span>
          <span className="max-w-[60%] truncate text-slate-400">{m.tournament.name}</span>
        </div>
        <p className="text-sm text-slate-300">{m.teamA.name} <span className="text-slate-500">vs</span> {m.teamB.name}</p>
        <ScoreLines m={m} />
        {m.score?.chase && <p className="mt-2 text-xs text-emerald-300">{m.score.chase}</p>}
      </Card>
    </Link>
  );
}

function ResultCard({ m }: { m: M }) {
  return (
    <Link to={`/matches/${m.id}`} className="block focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400">
      <Card className="h-full p-4 transition hover:border-emerald-700">
        <p className="truncate text-xs text-slate-400">{m.tournament.name}</p>
        <p className="mt-1 text-sm font-medium">{m.teamA.name} <span className="text-slate-500">vs</span> {m.teamB.name}</p>
        <p className="mt-2 text-sm text-emerald-300">{m.result ?? 'Completed'}</p>
      </Card>
    </Link>
  );
}

function FixtureRow({ m, now }: { m: Pick<M, 'id' | 'scheduledAt' | 'tournament' | 'teamA' | 'teamB'>; now: number }) {
  return (
    <Link to={`/matches/${m.id}`} className="flex items-center gap-3 p-3 hover:bg-slate-800/50">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{nm(m.teamA)} <span className="text-slate-500">vs</span> {nm(m.teamB)}</p>
        <p className="truncate text-xs text-slate-400">{m.tournament.name}</p>
      </div>
      <div className="text-right text-xs text-slate-400">{m.scheduledAt ? <><p>{fmtDateTime(m.scheduledAt)}</p><p className="text-emerald-400">{relTime(m.scheduledAt, now)}</p></> : 'TBA'}</div>
    </Link>
  );
}

function TournamentCard({ t }: { t: T }) {
  return (
    <Link to={`/tournaments/${t.id}`} className="block focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400">
      <Card className="flex h-full flex-col p-4 transition hover:border-emerald-700">
        <div className="mb-2 flex flex-wrap gap-1.5"><Chip tone="emerald">{label(t.category)}</Chip><Chip>{label(t.format)}{t.oversPerInnings && ['limited_overs', 'box_cricket', 'pair_cricket'].includes(t.format) ? ` · ${t.oversPerInnings} ov` : ''}</Chip>{t.seasonNo ? <Chip tone="sky">Season {t.seasonNo}</Chip> : null}{t.auctionEnabled && <Chip tone="amber">Auction</Chip>}</div>
        <h3 className="text-lg font-semibold leading-snug">{t.name}</h3>
        <p className="mt-1 text-sm text-slate-400">{t.ground}, {t.city}</p>
        <div className="mt-auto flex items-center justify-between pt-4 text-xs text-slate-400">
          <span>{fmtDate(t.startDate)}{t.endDate ? ` – ${fmtDate(t.endDate)}` : ''}</span>
          {t.teams !== undefined && <span>{t.teams} team{t.teams === 1 ? '' : 's'}</span>}
        </div>
      </Card>
    </Link>
  );
}

const H = ({ id, children, right }: { id: string; children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="mb-3 flex items-end justify-between gap-3"><h2 id={id} className="text-xl font-bold">{children}</h2>{right}</div>
);
const Grid = ({ children }: { children: React.ReactNode }) => <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>;

function Leaders({ data }: { data: Feed['leaders'] }) {
  const cols: [keyof Feed['leaders'], string][] = [['runs', 'Most runs'], ['wickets', 'Most wickets'], ['sixes', 'Most sixes']];
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {cols.map(([k, t]) => (
        <Card key={k} className="p-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">{t}</p>
          {data[k].length ? <ol className="space-y-1.5">{data[k].map((r) => (
            <li key={r.playerId} className="flex items-center justify-between gap-2 text-sm"><span className="truncate"><span className="mr-2 text-slate-500">{r.rank}</span>{r.name}</span><span className="font-bold tabular-nums">{r.value}</span></li>
          ))}</ol> : <p className="text-sm text-slate-500">No data yet</p>}
        </Card>
      ))}
    </div>
  );
}

function Discover() {
  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [when, setWhen] = useState('');
  const [format, setFormat] = useState('');
  const cities = useFetch<string[]>('/tournaments/cities');
  const [items, setItems] = useState<T[] | null>(null);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const seq = useRef(0);
  const active = !!(q.trim() || city || when || format);
  const dq = useDebouncedValue(q, 300);

  const run = useCallback(async (p: number, append: boolean) => {
    const mine = ++seq.current;
    setBusy(true); setErr('');
    const qs = new URLSearchParams({ page: String(p) });
    if (dq.trim()) qs.set('search', dq.trim());
    if (city) qs.set('city', city);
    if (when) qs.set('when', when);
    if (format) qs.set('format', format);
    try {
      const r = await api<any>(`/tournaments?${qs}`);
      if (mine !== seq.current) return;
      setItems((cur) => (append && cur ? [...cur, ...r.data] : r.data)); setMore(!!r.hasMore); setPage(p);
    } catch (e) { if (mine === seq.current) setErr((e as Error).message); } finally { if (mine === seq.current) setBusy(false); }
  }, [dq, city, when, format]);

  useEffect(() => { if (!active && !dq) { setItems(null); seq.current++; setBusy(false); return; } run(1, false); }, [run, active, dq]);

  const sel = `${inputCls} !w-auto`;
  return (
    <section aria-labelledby="find-h" className="space-y-3">
      <H id="find-h">Find a tournament</H>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input className={`${inputCls} min-w-0 flex-1`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or league, e.g. PPL or PPL 3…" aria-label="Search tournaments" />
        <div className="flex flex-wrap gap-2">
          <select className={sel} value={city} onChange={(e) => setCity(e.target.value)} aria-label="City"><option value="">All cities</option>{cities.data?.map((c) => <option key={c}>{c}</option>)}</select>
          <select className={sel} value={when} onChange={(e) => setWhen(e.target.value)} aria-label="When"><option value="">Any time</option><option value="ongoing">Ongoing</option><option value="upcoming">Upcoming</option><option value="completed">Completed</option></select>
          <select className={sel} value={format} onChange={(e) => setFormat(e.target.value)} aria-label="Format"><option value="">All formats</option><option value="limited_overs">Limited overs</option><option value="box_cricket">Box cricket</option><option value="pair_cricket">Pair cricket</option><option value="test">Test</option></select>
          {active && <button className="rounded-xl px-3 text-sm text-slate-400 underline" onClick={() => { setQ(''); setCity(''); setWhen(''); setFormat(''); }}>Clear</button>}
        </div>
      </div>
      {err && <ErrorBox message={err} retry={() => run(1, false)} />}
      {items && (items.length ? <>
        <Grid>{items.map((t) => <TournamentCard key={t.id} t={t} />)}</Grid>
        {more && <div className="text-center"><button className="rounded-xl border border-slate-700 px-5 py-2 text-sm hover:bg-slate-800" disabled={busy} onClick={() => run(page + 1, true)}>{busy ? 'Loading…' : 'Load more'}</button></div>}
      </> : !busy && <Empty title="No tournaments match" hint="Try a different name, city or filter." />)}
      {busy && !items && <Skeleton className="h-24" />}
    </section>
  );
}

function useDebouncedValue<V>(v: V, ms: number) {
  const [x, setX] = useState(v);
  useEffect(() => { const t = setTimeout(() => setX(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return x;
}

export function Home() {
  useTitle('');
  const auth = useAuth();
  const { data, error, loading, reload, setData } = useFetch<Feed>('/home/feed', 60_000);
  const now = useNow(30_000);
  const [flash, setFlash] = useState<Record<string, number>>({});
  const [connected, setConnected] = useState(false);
  const refresh = useDebounced(reload, 400);

  // home:score carries a flat summary of one match: patch the card in place, or refetch if it is not on screen yet.
  useRoom({
    join: 'home:join', leave: 'home:leave', event: 'home:score',
    onEvent: (p: { matchId: string; status: string; inningsNo: number | null; battingTeamId: string | null; runs: number; wickets: number; legalBalls: number; chase: string | null; result: string | null }) => {
      setData((cur) => {
        if (!cur) return cur;
        const m = cur.live.find((x) => x.id === p.matchId);
        if (!m || !m.score || p.inningsNo !== m.score.inningsNo || p.status === 'completed') { refresh(); return cur; }
        const innings = m.score.innings.map((i, k, arr) => (k === arr.length - 1 ? { ...i, runs: p.runs, wickets: p.wickets, legalBalls: p.legalBalls } : i));
        const score = { ...m.score, runs: p.runs, wickets: p.wickets, legalBalls: p.legalBalls, chase: p.chase, innings };
        return { ...cur, live: cur.live.map((x) => (x.id === p.matchId ? { ...x, status: p.status, score } : x)) };
      });
      setFlash((f) => ({ ...f, [p.matchId]: Date.now() }));
      setTimeout(() => setFlash((f) => { const { [p.matchId]: _gone, ...rest } = f; return rest; }), 1200);
    },
    onSync: reload, onStatus: setConnected,
  });
  useRoom({ join: 'home:join', event: 'home:refresh', onEvent: refresh });

  const me = data?.me;
  const live = data?.live ?? [];
  return (
    <div className="space-y-10">
      <section className="rounded-3xl border border-emerald-900 bg-gradient-to-br from-emerald-950 via-slate-900 to-slate-950 p-6 sm:p-8">
        {me ? (
          <>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Welcome back, {me.name.split(' ')[0]}</h1>
            <p className="mt-2 max-w-xl text-slate-300">{me.toScore.length ? `You have ${me.toScore.length} match${me.toScore.length === 1 ? '' : 'es'} to score.` : me.nextMatch ? 'Your next match is coming up.' : 'Run your tournament. Score every ball.'}</p>
          </>
        ) : (
          <>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Run your tournament. Score every ball.</h1>
            <p className="mt-2 max-w-xl text-slate-300">Create a tournament in minutes, invite captains, run the auction, schedule matches and score live — even offline.</p>
          </>
        )}
        <div className="mt-5 flex flex-wrap gap-3">
          <Link to="/tournaments/new" className={primaryBtn}>＋ Add a Tournament or Series</Link>
          {!auth && <Link to="/login" className="inline-flex items-center rounded-xl border border-slate-600 px-4 py-3 font-semibold hover:bg-slate-800">Log in / Register</Link>}
        </div>
        {data && (
          <dl className="mt-6 grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
            {([['Tournaments', data.stats.tournaments], ['Matches played', data.stats.matchesPlayed], ['Teams', data.stats.teams], ['Players', data.stats.players]] as const).map(([k, v]) => (
              <div key={k} className="rounded-xl bg-slate-950/50 p-3"><dd className="text-2xl font-bold tabular-nums">{v.toLocaleString()}</dd><dt className="text-xs text-slate-400">{k}</dt></div>
            ))}
          </dl>
        )}
      </section>

      {me && (me.toScore.length > 0 || me.nextMatch) && (
        <section aria-labelledby="me-h">
          <H id="me-h">For you</H>
          <div className="grid gap-3 lg:grid-cols-2">
            {me.toScore.length > 0 && (
              <Card className="divide-y divide-slate-800">
                <p className="p-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Matches to score</p>
                {me.toScore.map((m) => (
                  <div key={m.id} className="flex items-center gap-3 p-3">
                    <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{nm(m.teamA)} vs {nm(m.teamB)}</p><p className="truncate text-xs text-slate-400">{m.tournament.name} · {m.scheduledAt ? fmtDateTime(m.scheduledAt) : 'Time TBA'}</p></div>
                    <Link to={`/score/${m.id}`} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold hover:bg-emerald-500">{m.status === 'in_progress' || m.status === 'innings_break' ? 'Resume' : 'Score'}</Link>
                  </div>
                ))}
              </Card>
            )}
            {me.nextMatch && (
              <Card className="divide-y divide-slate-800">
                <p className="p-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Your next match</p>
                <FixtureRow m={me.nextMatch} now={now} />
              </Card>
            )}
          </div>
        </section>
      )}

      <section aria-labelledby="live-h">
        <H id="live-h" right={<span className="flex items-center gap-1.5 text-xs text-slate-500"><span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-emerald-500' : 'bg-slate-600'}`} />{connected ? 'Live updates on' : 'Reconnecting…'}</span>}>Live matches</H>
        {loading && !data ? <Grid><Skeleton className="h-36" /><Skeleton className="h-36" /><Skeleton className="h-36" /></Grid>
          : error && !data ? <ErrorBox message={error} retry={reload} />
          : !live.length ? <Empty title="No matches are live right now" hint="When a scorer starts a match it appears here instantly." />
          : <div className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">{live.map((m) => <LiveCard key={m.id} m={m} flash={!!flash[m.id]} />)}</div>}
      </section>

      {!!data?.recent.length && (
        <section aria-labelledby="res-h"><H id="res-h">Recent results</H>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{data.recent.slice(0, 4).map((m) => <ResultCard key={m.id} m={m} />)}</div></section>
      )}

      {!!data?.fixtures.length && (
        <section aria-labelledby="fx-h"><H id="fx-h">Coming up</H>
          <Card className="divide-y divide-slate-800">{data.fixtures.slice(0, 6).map((m) => <FixtureRow key={m.id} m={m} now={now} />)}</Card></section>
      )}

      {!!data?.auctions.length && (
        <section aria-labelledby="au-h"><H id="au-h">Auctions</H>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{data.auctions.map((a) => (
            <Link key={a.id} to={`/auctions/${a.id}`} className="block"><Card className="p-4 transition hover:border-amber-700">
              <div className="mb-1 flex items-center gap-2 text-xs">{a.status === 'live' ? <span className="flex items-center gap-1.5 font-semibold text-red-400"><LiveDot />LIVE</span> : <Chip tone="amber">{a.status === 'paused' ? 'Paused' : 'Scheduled'}</Chip>}</div>
              <p className="font-semibold">{a.name}</p><p className="text-xs text-slate-400">{a.tournamentName}{a.scheduledAt && a.status === 'setup' ? ` · ${fmtDateTime(a.scheduledAt)}` : ''}</p>
            </Card></Link>))}</div></section>
      )}

      {!!data?.ongoing.length && (
        <section aria-labelledby="on-h"><H id="on-h">Happening now</H><Grid>{data.ongoing.map((t) => <TournamentCard key={t.id} t={t} />)}</Grid></section>
      )}

      <Discover />

      {!!data?.upcoming.length && (
        <section aria-labelledby="up-h"><H id="up-h" right={me ? <span className="text-xs text-slate-500">by other organizers</span> : undefined}>Upcoming tournaments</H><Grid>{data.upcoming.map((t) => <TournamentCard key={t.id} t={t} />)}</Grid></section>
      )}
      {data && !data.upcoming.length && !data.ongoing.length && <Empty title="No tournaments yet" hint="Be the first to create one." action={<Link to="/tournaments/new" className={primaryBtn}>Add a Tournament</Link>} />}

      {data && (data.leaders.runs.length > 0 || data.leaders.wickets.length > 0) && (
        <section aria-labelledby="ld-h"><H id="ld-h" right={<Link to="/leaderboard" className="text-sm text-emerald-400 underline">Full leaderboard</Link>}>Top performers</H><Leaders data={data.leaders} /></section>
      )}
    </div>
  );
}
