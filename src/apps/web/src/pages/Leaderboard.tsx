import { useState } from 'react';
import { Card, Empty, ErrorBox, PageTitle, Skeleton } from '../components/ui';
import { useFetch } from '../hooks';
import { inputCls } from '../components/ui';

const TABS = [{ v: 'runs', t: 'Most Runs' }, { v: 'wickets', t: 'Most Wickets' }, { v: 'sixes', t: 'Most Sixes' }];

export function Leaderboard() {
  const [tab, setTab] = useState('runs');
  const [tid, setTid] = useState('');
  const tours = useFetch<any>('/tournaments');
  const { data, loading, error, reload } = useFetch<any[]>(`/leaderboard?type=${tab}${tid ? `&tournamentId=${tid}` : ''}`);
  return (
    <div>
      <PageTitle title="Leaderboard" sub="Computed from every recorded ball across public matches." />
      <select className={inputCls + ' mb-3 !w-auto'} value={tid} onChange={(e) => setTid(e.target.value)} aria-label="Tournament"><option value="">All tournaments</option>{(tours.data ?? []).map((t: any) => <option key={t._id ?? t.id} value={t._id ?? t.id}>{t.name}</option>)}</select>
      <div role="tablist" className="mb-4 flex gap-2 overflow-x-auto">{TABS.map((x) => (
        <button key={x.v} role="tab" aria-selected={tab === x.v} onClick={() => setTab(x.v)} className={`whitespace-nowrap rounded-full border px-4 py-2 text-sm ${tab === x.v ? 'border-emerald-500 bg-emerald-950 text-emerald-300' : 'border-slate-700'}`}>{x.t}</button>))}</div>
      {loading ? <Skeleton className="h-64" /> : error ? <ErrorBox message={error} retry={reload} /> : !data?.length ? <Empty title="No records yet" hint="Rankings appear once matches are scored." /> : (
        <Card className="divide-y divide-slate-800">{data.map((r) => (
          <div key={r.playerId} className="flex items-center gap-3 p-3">
            <span className={`grid h-8 w-8 place-items-center rounded-full text-sm font-bold ${r.rank <= 3 ? 'bg-amber-500 text-slate-950' : 'bg-slate-800'}`}>{r.rank}</span>
            <div className="min-w-0 flex-1"><p className="truncate font-medium">{r.name}</p><p className="text-xs text-slate-400">{r.team ?? '—'}{tab === 'runs' && r.balls ? ` · ${r.balls} balls` : ''}</p></div>
            <span className="text-xl font-bold tabular-nums">{r.value}</span>
          </div>))}</Card>)}
    </div>
  );
}
