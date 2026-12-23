import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { InningsTables, OverByOver, OverStrip } from '../components/Scorecard';
import { Card, Chip, Empty, ErrorBox, LiveDot, Skeleton, Tabs, primaryBtn } from '../components/ui';
import { MotmPanel } from '../components/SeasonParts';
import { ShareButton } from '../components/ShareButton';
import { fmtDateTime, label, useDebounced, useTitle } from '../hooks';
import { useRoom } from '../socket';

type Tab = 'scorecard' | 'overs' | 'info';

export function MatchPage() {
  const { id } = useParams();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [perm, setPerm] = useState<{ canScore: boolean; isOrganizer: boolean }>({ canScore: false, isOrganizer: false });
  const [conn, setConn] = useState(false);
  const [tab, setTab] = useState<Tab>('scorecard');
  const [inn, setInn] = useState<number | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try { const r = await api(`/matches/${id}/scorecard`); setData(r.data); setPerm(r.permissions); setError(''); } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }, [id]);
  const reload = load;
  useEffect(() => { void load(); }, [load]);
  const refetch = useDebounced(load, 400);
  useRoom({ join: 'match:join', leave: 'match:leave', id, event: 'match:event', onEvent: refetch, onSync: refetch, onStatus: setConn });
  // Safety net while a match is live: poll in case a socket event was lost.
  const live = data?.status === 'in_progress' || data?.status === 'innings_break';
  useEffect(() => { if (!live) return; const t = setInterval(() => { if (!document.hidden) void load(); }, 20_000); return () => clearInterval(t); }, [live, load]);
  useTitle(data ? `${data.teamA.name} vs ${data.teamB.name}` : 'Match');

  if (loading && !data) return <Skeleton className="h-72" />;
  if (error && !data) return <ErrorBox message={error} retry={reload} />;
  if (!data) return <Empty title="Match not found" />;
  const d = data;
  const innings: any[] = d.innings;
  const cur = innings[innings.length - 1];
  const shown = innings.find((i) => i.inningsNo === (inn ?? cur?.inningsNo)) ?? cur;
  const striker = cur?.card.batting.find((b: any) => b.onStrike);
  const nonStriker = cur?.card.batting.find((b: any) => b.atCrease && !b.onStrike);
  const bowler = cur?.card.bowling.find((b: any) => b.current);

  return (
    <div className="space-y-5">
      <div>
        <Link to={`/tournaments/${d.tournament.id}`} className="text-sm text-emerald-300 hover:underline">{d.tournament.name}</Link>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">{d.teamA.name} <span className="text-slate-500">vs</span> {d.teamB.name}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-400">
          {live ? <span className="flex items-center gap-1.5 font-semibold text-red-400"><LiveDot />{d.status === 'innings_break' ? 'INNINGS BREAK' : 'LIVE'}</span> : <Chip tone={d.status === 'completed' ? 'emerald' : 'slate'}>{label(d.status)}</Chip>}
          <span>{fmtDateTime(d.scheduledAt)}</span>{d.ground && <span>· {d.ground}</span>}<span>· {d.overs} overs</span>
          {live && <span className="text-xs text-slate-500">{conn ? 'updating live' : 'reconnecting…'}</span>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <ShareButton text={`${d.teamA.name} vs ${d.teamB.name}: ${d.result?.text ?? d.headline}`} filename="match.png" card={() => ({
          kicker: d.tournament.name, title: `${d.teamA.name} vs ${d.teamB.name}`,
          rows: innings.map((i: any, n: number) => ({ left: i.battingTeam.name, right: `${i.card.runs}/${i.card.wickets} (${i.card.overs})`, strong: n === innings.length - 1 && !d.result })),
          highlight: d.result?.text ?? (live ? `LIVE · ${cur?.chase?.text ?? d.headline}` : undefined), note: d.motm ? `⭐ Man of the match: ${d.motm.name}` : undefined })} />
        {perm.isOrganizer && <button className="text-sm text-slate-400 underline hover:text-emerald-300" onClick={() => { const url = `${location.origin}/overlay/${d.id}`; navigator.clipboard?.writeText(url).then(() => setNote('Overlay link copied. In OBS add a Browser Source with this link and a transparent background.'), () => setNote(url)); }} title="Add as a Browser Source in OBS">📺 Copy stream overlay link</button>}
      </div>
      {note && <p role="status" className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm text-slate-300">{note}</p>}
      {perm.canScore && !['completed', 'abandoned', 'cancelled'].includes(d.status) && <Link to={`/score/${d.id}`} className={primaryBtn + ' w-full sm:w-auto'}>{innings.length ? 'Continue scoring' : 'Start scoring'}</Link>}
      {perm.canScore && d.status === 'completed' && <Link to={`/score/${d.id}`} className="text-sm text-slate-400 underline">Open scorer (to correct the last ball)</Link>}

      {/* Summary */}
      <Card className="p-5">
        {!cur ? (
          <div className="text-center"><p className="text-lg font-semibold">{d.status === 'abandoned' || d.status === 'postponed' ? d.result?.text : 'Match has not started'}</p>{d.toss && <p className="mt-1 text-sm text-slate-400">{d.toss.winner.name} won the toss and chose to {d.toss.decision}.</p>}</div>
        ) : (
          <div className="space-y-4">
            {innings.map((i) => (
              <div key={i.inningsNo} className={`flex items-baseline justify-between gap-3 ${i.inningsNo === cur.inningsNo && !d.result ? '' : 'opacity-80'}`}>
                <p className="font-semibold">{i.battingTeam.name}</p>
                <p className="text-3xl font-bold tabular-nums">{i.card.runs}/{i.card.wickets}<span className="ml-2 text-sm font-normal text-slate-400">({i.card.overs} ov)</span></p>
              </div>
            ))}
            {d.result?.text ? <p className="rounded-xl bg-emerald-950 p-3 text-center font-semibold text-emerald-300">{d.result.text}</p>
              : cur.chase ? <p className="rounded-xl bg-slate-950 p-3 text-center text-sm"><span className="font-semibold text-amber-300">{cur.chase.text}</span>{cur.chase.requiredRate !== null && <span className="text-slate-400"> · RRR {cur.chase.requiredRate} · CRR {cur.chase.currentRate ?? '–'}</span>}</p>
              : <p className="text-sm text-slate-400">Run rate {cur.card.runRate ?? '–'}{cur.state.freeHit ? ' · ' : ''}{cur.state.freeHit && <span className="font-semibold text-amber-300">FREE HIT</span>}</p>}
            {live && !cur.state.completed && (
              <div className="grid gap-3 border-t border-slate-800 pt-4 text-sm sm:grid-cols-2">
                <div className="space-y-1">
                  {[striker, nonStriker].filter(Boolean).map((b: any) => <p key={b.playerId} className="flex justify-between"><span>{b.name}{b.onStrike && <span className="text-emerald-400"> *</span>}</span><span className="tabular-nums text-slate-300">{b.runs} <span className="text-slate-500">({b.balls})</span></span></p>)}
                </div>
                <div>{bowler && <p className="flex justify-between"><span>{bowler.name}</span><span className="tabular-nums text-slate-300">{bowler.overs}-{bowler.maidens}-{bowler.runs}-{bowler.wickets}</span></p>}<div className="mt-2"><OverStrip balls={cur.card.thisOver} /></div></div>
              </div>
            )}
            {d.toss && <p className="text-xs text-slate-500">{d.toss.winner.name} won the toss and chose to {d.toss.decision}.</p>}
          </div>
        )}
      </Card>

      {d.motm && <p className="rounded-xl border border-amber-800 bg-amber-950/30 p-3 text-center text-sm">⭐ Man of the match: <b>{d.motm.name}</b>{d.motm.team && <span className="text-slate-400"> · {d.motm.team}</span>}</p>}
      {perm.canScore && d.status === 'completed' && <MotmPanel matchId={d.id} current={d.motm} onChange={load} />}

      <Tabs value={tab} onChange={setTab} tabs={[{ v: 'scorecard', t: 'Scorecard' }, ...(shown?.card.overList.length ? [{ v: 'overs' as Tab, t: 'Overs' }] : []), { v: 'info', t: 'Info' }]} />
      {tab !== 'info' && innings.length > 1 && (
        <div className="-mt-2 mb-3 flex gap-2">{innings.map((i) => <button key={i.inningsNo} onClick={() => setInn(i.inningsNo)} className={`rounded-lg px-3 py-1.5 text-sm ${shown?.inningsNo === i.inningsNo ? 'bg-slate-700 font-semibold' : 'text-slate-400 hover:bg-slate-800'}`}>{i.battingTeam.shortName || i.battingTeam.name} innings</button>)}</div>
      )}
      {tab === 'scorecard' && (shown ? <InningsTables card={shown.card} title={`${shown.battingTeam.name} innings`} /> : <Empty title="No scorecard yet" hint="It appears as soon as the first innings starts." />)}
      {tab === 'overs' && (shown ? <OverByOver overs={shown.card.overList} /> : <Empty title="No overs yet" />)}
      {tab === 'info' && (
        <Card className="divide-y divide-slate-800 text-sm">
          {[['Tournament', d.tournament.name], ['Teams', `${d.teamA.name} vs ${d.teamB.name}`], ['When', fmtDateTime(d.scheduledAt)], ['Venue', d.ground || '—'], ['Format', `${label(d.format)} · ${d.overs} overs`], ['Toss', d.toss ? `${d.toss.winner.name} chose to ${d.toss.decision}` : 'Not yet'], ['Status', label(d.status)]].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 p-3"><span className="text-slate-400">{k}</span><span className="text-right">{v}</span></div>
          ))}
        </Card>
      )}
    </div>
  );
}
