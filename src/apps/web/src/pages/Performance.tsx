import { FormEvent, useState } from 'react';
import { api } from '../api';
import { Card, Empty, ErrorBox, PageTitle, Skeleton, ghostBtn, inputCls, primaryBtn } from '../components/ui';
import { fmtOvers, label, useFetch } from '../hooks';

const Stat = ({ k, v }: { k: string; v: string | number | null }) => (
  <div className="rounded-xl bg-slate-950 p-3"><p className="text-xs text-slate-400">{k}</p><p className="mt-0.5 text-2xl font-bold tabular-nums">{v ?? '–'}</p></div>
);

function CreateProfile({ done }: { done: () => void }) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('batter');
  const [cands, setCands] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  async function find(e: FormEvent) {
    e.preventDefault(); setErr('');
    try { setCands((await api(`/me/player-candidates?name=${encodeURIComponent(name)}`)).data); } catch (x) { setErr((x as Error).message); }
  }
  async function save(linkPlayerId?: string) {
    try { await api('/me/player', { body: { fullName: name, role, linkPlayerId } }); done(); } catch (x) { setErr((x as Error).message); }
  }
  return (
    <Card className="p-5">
      <h2 className="font-bold">Set up your player profile</h2>
      <p className="mt-1 text-sm text-slate-400">Your stats come from matches you played. If you already appear in a scorecard, link that profile instead of creating a duplicate.</p>
      <form onSubmit={find} className="mt-4 space-y-3">
        <input className={inputCls} value={name} onChange={(e) => { setName(e.target.value); setCands(null); }} placeholder="Your full name as on the scorecard" aria-label="Full name" required />
        <select className={inputCls} value={role} onChange={(e) => setRole(e.target.value)} aria-label="Playing role">{['batter', 'bowler', 'allrounder', 'keeper'].map((r) => <option key={r} value={r}>{label(r)}</option>)}</select>
        <button className={primaryBtn}>Find my profile</button>
      </form>
      {cands && (
        <div className="mt-4 space-y-2">
          {cands.length ? <p className="text-sm">Is one of these you?</p> : <p className="text-sm text-slate-400">New Player — No historical records available in CricketOS.</p>}
          {cands.map((c) => <div key={c.id} className="flex items-center justify-between rounded-xl border border-slate-700 p-3"><span>{c.fullName} <span className="text-xs text-slate-500">{label(c.role)}</span></span><button className={ghostBtn + ' !py-1.5 text-sm'} onClick={() => save(c.id)}>That’s me</button></div>)}
          <button className={ghostBtn} onClick={() => save()}>{cands.length ? 'None of these, create new' : 'Create my profile'}</button>
        </div>
      )}
      {err && <p role="alert" className="mt-3 text-sm text-red-400">{err}</p>}
    </Card>
  );
}

export function Performance() {
  const { data, loading, error, reload } = useFetch<any>('/me/performance');
  if (loading) return <Skeleton className="h-60" />;
  if (error) return <ErrorBox message={error} retry={reload} />;
  return (
    <div className="space-y-6">
      <PageTitle title="My Performance" sub={data ? `${data.player.fullName} · ${label(data.player.role)}` : 'Career batting, bowling and team history.'} />
      {!data ? <CreateProfile done={reload} /> : (
        <>
          <section><h2 className="mb-2 font-bold">Batting</h2>
            {data.batting.innings ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat k="Innings" v={data.batting.innings} /><Stat k="Runs" v={data.batting.runs} /><Stat k="Balls faced" v={data.batting.balls} /><Stat k="Strike rate" v={data.batting.strikeRate} />
              <Stat k="Average" v={data.batting.average} /><Stat k="Fours" v={data.batting.fours} /><Stat k="Sixes" v={data.batting.sixes} /><Stat k="Not outs" v={data.batting.notOuts} /><Stat k="High score" v={data.batting.highScore} />
            </div> : <Empty title="No batting records yet" hint="Stats appear once you bat in a scored match." />}</section>
          <section><h2 className="mb-2 font-bold">Bowling</h2>
            {data.bowling.innings ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat k="Overs" v={fmtOvers(data.bowling.legalBalls)} /><Stat k="Wickets" v={data.bowling.wickets} /><Stat k="Runs conceded" v={data.bowling.runs} /><Stat k="Economy" v={data.bowling.economy} />
              <Stat k="Average" v={data.bowling.average} /><Stat k="Wides" v={data.bowling.wides} /><Stat k="No-balls" v={data.bowling.noBalls} /><Stat k="Innings" v={data.bowling.innings} />
            </div> : <Empty title="No bowling records yet" />}</section>
          <section><h2 className="mb-2 font-bold">Teams</h2>
            {data.teams.length ? <div className="space-y-2">{data.teams.map((t: any, i: number) => <Card key={i} className="p-3 text-sm">{t.team} <span className="text-slate-500">· {t.tournament}</span></Card>)}</div> : <Empty title="Not in any squad yet" />}</section>
        </>
      )}
    </div>
  );
}
