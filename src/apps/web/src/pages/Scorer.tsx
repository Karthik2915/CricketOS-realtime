import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { OverStrip } from '../components/Scorecard';
import { Card, Chip, ErrorBox, Modal, Skeleton, ghostBtn, inputCls, primaryBtn } from '../components/ui';
import { label, useTitle } from '../hooks';
import { all, clearMatch, enqueue, Queued, remove } from '../offlineQueue';
import { chaseFor, deriveInnings, Derived, ServerInnings, uid, applyEntry } from '../scoring/derive';
import { DISMISSALS, Pickable, PlayerPicker } from '../scoring/Pickers';

type Mode = 'normal' | 'wide' | 'noball' | 'bye' | 'legbye';
type Sheet = null | 'batter' | 'bowler' | 'wicket' | 'undo' | 'more' | 'retire' | 'end' | 'declared' | 'penalty';

const MODES: { v: Mode; t: string }[] = [{ v: 'wide', t: 'Wide' }, { v: 'noball', t: 'No ball' }, { v: 'bye', t: 'Bye' }, { v: 'legbye', t: 'Leg bye' }];
const UNDO_REASONS = ['Wrong runs', 'Wrong batter', 'Mis-tap', 'Wrong extra type'];
const END_REASONS = ['Declared', 'Time up', 'Rain / bad light', 'Other'];

export function Scorer() {
  const { matchId } = useParams();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [queue, setQueue] = useState<Queued[]>([]);
  const [online, setOnline] = useState(navigator.onLine);
  const [msg, setMsg] = useState('');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [mode, setMode] = useState<Mode>('normal');
  const [nbType, setNbType] = useState<'bat' | 'bye' | 'legbye'>('bat');
  const [ran, setRan] = useState(false);
  const flushing = useRef(false);
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [authExpired, setAuthExpired] = useState(false);

  const refreshQueue = useCallback(async () => setQueue((await all()).filter((q) => q.matchId === matchId)), [matchId]);
  const load = useCallback(async () => {
    try { setData((await api(`/matches/${matchId}/scoring`)).data); setError(''); } catch (e) { setError((e as Error).message); }
  }, [matchId]);

  // Send queued events strictly in order. A network failure leaves the rest queued; a server rejection stops the line for review.
  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    let reload = false;
    try {
      for (const q of (await all()).filter((x) => x.matchId === matchId && x.status === 'pending')) {
        try {
          const r = await api(`/matches/${q.matchId}/innings/${q.inningsNo}/events`, { body: q.body });
          setAuthExpired(false);
          await remove(q.id);
          // The innings or the match just ended (or restarted): "what happens next" only comes from the server.
          if (r.state?.completed || r.status === 'innings_break' || r.status === 'completed') reload = true;
          // Fold the stored row into the server ledger so the screen never flickers back.
          setData((d: any) => d && ({ ...d, innings: d.innings.map((i: any) => (i.inningsNo === q.inningsNo && !i.entries.some((e: any) => e.seq === r.data.seq) ? { ...i, entries: [...i.entries, { seq: r.data.seq, entry: r.data.entry, payload: r.data.payload, computed: r.data.computed }] } : i)), match: { ...d.match, version: r.version ?? d.match.version, status: r.status ?? d.match.status, result: r.result ? { text: r.result } : r.status && r.status !== 'completed' ? null : d.match.result } }));
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) {
            setAuthExpired(true);
            break;
          }
          if (e instanceof ApiError) {
            await enqueue({ ...q, status: 'rejected', error: e.message });
            if (e.code === 'CONFLICT' || e.code === 'INNINGS_LOCKED') void load();
            break;
          }
          break; // offline: keep pending
        }
      }
    } finally { flushing.current = false; await refreshQueue(); if (reload) void load(); }
  }, [matchId, refreshQueue, load]);

  useEffect(() => {
    void load(); void refreshQueue(); void flush();
    const on = () => { setOnline(true); void flush(); }, off = () => setOnline(false);
    const vis = () => { if (!document.hidden && !flushing.current) void flush(); };
    window.addEventListener('online', on); window.addEventListener('offline', off); document.addEventListener('visibilitychange', vis);
    const t = setInterval(() => { if (navigator.onLine) void flush(); }, 15_000); // retry quietly in case the 'online' event never fires
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); document.removeEventListener('visibilitychange', vis); clearInterval(t); };
  }, [load, refreshQueue, flush]);

  const names = useMemo(() => {
    const m: Record<string, string> = {};
    if (data) for (const t of [data.teams.a, data.teams.b]) for (const p of t.players) m[p.id] = p.name;
    return m;
  }, [data]);
  const team = (id: string) => (data.teams.a.id === id ? data.teams.a : data.teams.b);
  const derived: Derived[] = useMemo(() => (data ? data.innings.map((i: ServerInnings) => deriveInnings(i, queue, names, team(i.battingTeamId).players.map((p: any) => p.id))) : []), [data, queue, names]); // eslint-disable-line react-hooks/exhaustive-deps
  const innings: ServerInnings | undefined = data?.innings[data.innings.length - 1];
  const cur: Derived | undefined = derived[derived.length - 1];
  useTitle(data ? `Score · ${data.teams.a.name} v ${data.teams.b.name}` : 'Scorer');

  const state = cur?.state;
  const retried = useRef(0);
  // Safety net: the innings is over locally but the server's "next innings" hint has not arrived yet.
  useEffect(() => {
    if (!data || !state?.completed || data.next || queue.some((q) => q.status === 'pending')) return;
    if (['completed', 'abandoned', 'cancelled'].includes(data.match.status) || retried.current >= 3) return;
    retried.current += 1;
    void load();
  }, [data, state?.completed, queue, load]);
  useEffect(() => { if (data?.next) retried.current = 0; }, [data?.next]);

  const blocked = !!state && !state.completed && (state.needsNewBatter || state.needsNewBowler);
  const live = !!innings && !!state && !state.completed;
  // Prompt for the next batter / bowler the moment the engine needs one.
  useEffect(() => {
    if (!live || sheet) return;
    if (state!.needsNewBatter) setSheet('batter'); else if (state!.needsNewBowler) setSheet('bowler');
  }, [live, sheet, state?.needsNewBatter, state?.needsNewBowler]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Validate with the engine locally, store on the device, then sync. */
  async function send(entry: string, payload: object): Promise<boolean> {
    if (!innings || !cur || sending.current) return false;
    const id = uid();
    const body = { entry, payload: { ...payload, idempotencyKey: id } };
    try { applyEntry(cur.state, body, innings.rules); } catch (e) { setMsg((e as Error).message); return false; }
    sending.current = true;
    setBusy(true);
    setMsg('');
    try {
      await enqueue({ id, matchId: matchId!, inningsNo: innings.inningsNo, body, status: 'pending', at: Date.now() });
      await refreshQueue();
      void flush();
      return true;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const resetMode = () => { setMode('normal'); setRan(false); };
  async function pad(n: number) {
    const base: any = { kind: mode, runs: n };
    if (mode === 'noball') base.noBallRunsType = nbType;
    if (ran && (n === 4 || n === 6)) base.boundary = false;
    if (await send('delivery', base)) resetMode();
  }

  async function undo(reason: string) {
    setBusy(true);
    try {
      // Wait for any in-flight sync to settle so we never void an earlier synced ball while a newer one is still queued.
      while (flushing.current) {
        await new Promise((r) => setTimeout(r, 50));
      }
      const freshPending = (await all()).filter((q) => q.matchId === matchId && q.status === 'pending' && q.inningsNo === innings!.inningsNo);
      if (freshPending.length) {
        await remove(freshPending[freshPending.length - 1].id); // never reached the server: just drop it
        await refreshQueue();
      } else {
        const r = await api(`/matches/${matchId}/innings/${innings!.inningsNo}/undo`, { body: { reason } });
        void r; await load();
      }
      setSheet(null); setMsg('');
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  }

  const pend = queue.filter((q) => q.status === 'pending').length;
  const rejected = queue.filter((q) => q.status === 'rejected');

  if (!data) return error ? <div className="mx-auto max-w-md p-4"><ErrorBox message={error} retry={load} /><Link to={`/matches/${matchId}`} className="mt-3 block text-center text-sm underline">Open the public scorecard</Link></div> : <div className="mx-auto max-w-md p-4"><Skeleton className="h-64" /></div>;
  const m = data.match;
  const header = (
    <div className="flex items-center justify-between gap-2 text-xs">
      <Link to={`/matches/${matchId}`} className="text-emerald-300 hover:underline">← Scorecard</Link>
      <span className={online ? 'text-emerald-400' : 'text-amber-400'}>{online ? (pend ? `Syncing ${pend}…` : 'All synced') : `Offline · ${pend} saved on this device`}</span>
    </div>
  );

  const matchOver = ['completed', 'abandoned', 'cancelled'].includes(m.status);
  const inningsDone = !!innings && !!state?.completed;
  // ----------------------------------------------------------------- before the first ball / between innings / after the match
  if (!innings || inningsDone || matchOver) {
    return (
      <main className="mx-auto w-full max-w-md space-y-4 p-3 md:max-w-xl md:p-6">
        {header}
        <h1 className="text-xl font-bold">{data.teams.a.name} <span className="text-slate-500">vs</span> {data.teams.b.name}</h1>
        {m.status === 'completed' && <ResultCard m={m} id={matchId!} />}
        {['abandoned', 'cancelled'].includes(m.status) && <Card className="p-4 text-center text-slate-300">This match was {m.status}.</Card>}
        {innings && inningsDone && <InningsEnd derived={derived} data={data} />}
        {inningsDone && !data.next && !matchOver && (
          <Card className="space-y-3 p-4 text-center">
            <p className="text-sm text-slate-300">{pend > 0 ? `Syncing ${pend} ball(s)… the second innings can start once they are saved.` : 'Innings complete. Checking what comes next…'}</p>
            <button className={ghostBtn + ' w-full'} onClick={() => void load()}>Refresh</button>
          </Card>
        )}
        {!m.toss && !['completed', 'abandoned', 'cancelled'].includes(m.status) && <TossForm data={data} onDone={load} />}
        {data.next && <StartInnings data={data} onDone={load} />}
        {innings && (inningsDone || m.status === 'completed') && <button className={ghostBtn + ' w-full'} onClick={() => setSheet('undo')}>Undo last ball</button>}
        {sheet === 'undo' && <UndoSheet busy={busy} onClose={() => setSheet(null)} onUndo={undo} msg={msg} />}
      </main>
    );
  }

  const bpo = innings.rules.ballsPerOver;
  const battingTeam = team(innings.battingTeamId), bowlingTeam = team(innings.bowlingTeamId);
  const card = cur!.card;
  const striker = card.batting.find((b) => b.onStrike), nonStriker = card.batting.find((b) => b.atCrease && !b.onStrike);
  const bowler = card.bowling.find((b) => b.current);
  const chase = innings.inningsNo === 2 ? chaseFor(derived[0] ?? null, cur!, innings.rules) : null;
  const freeHit = !!state!.freeHit && innings.rules.freeHitOnNoBall;
  const padBtn = 'h-16 rounded-2xl md:h-20 md:text-3xl bg-slate-800 text-2xl font-bold transition active:scale-95 active:bg-slate-700 disabled:opacity-30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400';

  const batterOptions: Pickable[] = battingTeam.players.map((p: any) => {
    const line = card.batting.find((b) => b.playerId === p.id);
    const out = line?.status === 'out', atCrease = !!line?.atCrease;
    return { ...p, disabled: out || atCrease, note: out ? 'Out' : atCrease ? 'At crease' : line?.status === 'retired_hurt' ? 'Retired hurt · can return' : undefined };
  });
  const bowlerOptions: Pickable[] = bowlingTeam.players.map((p: any) => {
    const line = card.bowling.find((b) => b.playerId === p.id);
    const last = state!.lastOverBowler === p.id;
    return { ...p, disabled: last, note: last ? 'Bowled last over' : line ? `${line.overs} ov · ${line.runs}/${line.wickets}` : undefined };
  });
  const atCrease: Pickable[] = [striker, nonStriker].filter(Boolean).map((b: any) => ({ id: b.playerId, name: b.name, note: b.onStrike ? 'On strike' : undefined }));

  return (
    <main className="mx-auto w-full max-w-md space-y-3 p-3 pb-[max(2.5rem,env(safe-area-inset-bottom))] md:max-w-4xl md:p-5 lg:max-w-5xl">
      {header}

      {/* Phone: one column. Tablet / laptop: scoreboard on the left, scoring pad on the right. */}
      <div className="space-y-3 md:grid md:grid-cols-2 md:items-start md:gap-5 md:space-y-0 lg:grid-cols-[1fr_1.15fr]">
      <div className="space-y-3 md:sticky md:top-3">
      <Card className="p-4 md:p-6">
        <div className="flex items-baseline justify-between"><p className="font-semibold">{battingTeam.name} <span className="text-xs font-normal text-slate-500">innings {innings.inningsNo}</span></p>{freeHit && <Chip tone="amber">FREE HIT</Chip>}</div>
        <p className="mt-1 text-5xl font-bold tabular-nums md:text-6xl">{card.runs}/{card.wickets} <span className="text-lg font-normal text-slate-400">({card.overs}/{innings.rules.maxOvers} ov)</span></p>
        <p className="mt-1 text-sm text-slate-400">{chase ? <span className="text-amber-300">{chase.text}</span> : `CRR ${card.runRate ?? '–'}`}{chase?.requiredRate != null && ` · RRR ${chase.requiredRate}`}</p>
        <div className="mt-3 space-y-1 text-sm">
          {[striker, nonStriker].map((b, i) => b ? <p key={b.playerId} className="flex justify-between"><span className={i === 0 ? 'font-semibold' : ''}>{b.name}{b.onStrike && <span className="text-emerald-400"> *</span>}</span><span className="tabular-nums">{b.runs} <span className="text-slate-500">({b.balls})</span></span></p> : <p key={i} className="text-slate-500">Waiting for batter…</p>)}
          {bowler && <p className="flex justify-between border-t border-slate-800 pt-1 text-slate-300"><span>{bowler.name}</span><span className="tabular-nums">{bowler.overs}-{bowler.maidens}-{bowler.runs}-{bowler.wickets}</span></p>}
        </div>
        <div className="mt-3"><OverStrip balls={card.thisOver} /></div>
      </Card>

      {authExpired && pend > 0 && (
        <div role="alert" className="rounded-xl border border-amber-700 bg-amber-950/60 p-3 text-sm text-amber-200">
          Your session expired — {pend} ball(s) are saved safely on this device. <Link to="/login" className="font-semibold underline">Sign in to sync</Link>
        </div>
      )}
      {rejected.length > 0 && (
        <div role="alert" className="rounded-xl border border-red-800 bg-red-950/60 p-3 text-sm">
          The server rejected a ball: {rejected[0].error}. {pend > 0 && `${pend} later ball(s) are on hold.`}
          <button className="ml-2 font-semibold underline" onClick={async () => { await clearMatch(matchId!); await refreshQueue(); await load(); }}>Discard unsynced balls &amp; reload</button>
        </div>
      )}
      {cur!.invalid.length > 0 && <p role="alert" className="rounded-xl bg-amber-950 p-3 text-sm text-amber-200">A saved ball no longer fits the scorecard ({cur!.invalid[0].message}). Undo or discard it to continue.</p>}
      {msg && <p role="alert" className="rounded-xl bg-red-950 p-3 text-sm text-red-200">{msg}</p>}
      {blocked && <button className={primaryBtn + ' w-full'} onClick={() => setSheet(state!.needsNewBatter ? 'batter' : 'bowler')}>{state!.needsNewBatter ? 'Choose the incoming batter' : 'Choose the next bowler'}</button>}
      </div>

      <div className="space-y-3">
      {/* extras selector */}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Delivery type">
        {MODES.map((x) => <button key={x.v} aria-pressed={mode === x.v} onClick={() => setMode(mode === x.v ? 'normal' : x.v)} className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${mode === x.v ? 'border-amber-500 bg-amber-950 text-amber-300' : 'border-slate-700 text-slate-300 hover:bg-slate-800'}`}>{x.t}</button>)}
        <button aria-pressed={ran} onClick={() => setRan(!ran)} className={`rounded-full border px-4 py-2 text-sm transition ${ran ? 'border-sky-500 bg-sky-950 text-sky-300' : 'border-slate-700 text-slate-400 hover:bg-slate-800'}`} title="Tap before 4 or 6 when the batters ran every run">Ran all</button>
      </div>
      {mode === 'noball' && (
        <div className="flex items-center gap-2 text-xs text-slate-400" role="group" aria-label="Runs off the no-ball">Runs off the no-ball were:
          {(['bat', 'bye', 'legbye'] as const).map((t) => <button key={t} aria-pressed={nbType === t} onClick={() => setNbType(t)} className={`rounded-full px-3 py-1 ${nbType === t ? 'bg-amber-900 text-amber-200' : 'bg-slate-800'}`}>{t === 'bat' ? 'off the bat' : t === 'bye' ? 'byes' : 'leg byes'}</button>)}
        </div>
      )}
      {mode !== 'normal' && <p className="text-sm text-amber-300">{mode === 'wide' ? 'Wide' : mode === 'noball' ? 'No ball' : mode === 'bye' ? 'Byes' : 'Leg byes'}: tap the runs {mode === 'wide' || mode === 'noball' ? '(0 = penalty only)' : ''}</p>}

      <div className="grid grid-cols-4 gap-2">
        {[0, 1, 2, 3, 4, 5, 6].map((n) => (
          <button key={n} className={padBtn + (n === 4 ? ' text-sky-300' : n === 6 ? ' text-emerald-300' : '')} disabled={blocked || (n === 0 && (mode === 'bye' || mode === 'legbye')) || busy} onClick={() => pad(n)} aria-label={`${n} run${n === 1 ? '' : 's'}`}>{mode === 'wide' || mode === 'noball' ? `+${n}` : n}</button>
        ))}
        <button className={padBtn + ' bg-red-900 text-lg active:bg-red-800'} disabled={blocked || busy} onClick={() => setSheet('wicket')}>Wicket</button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <button className={ghostBtn} onClick={() => setSheet('undo')} disabled={busy}>↶ Undo</button>
        <button className={ghostBtn} onClick={() => setSheet('declared')} disabled={blocked}>1D · 2D · 3D</button>
        <button className={ghostBtn} onClick={() => setSheet('more')}>More…</button>
      </div>
      </div>
      </div>

      {sheet === 'batter' && <PlayerPicker title="Incoming batter" players={batterOptions} onClose={() => setSheet(null)} onPick={async (id) => { if (id && (await send('new_batter', { playerId: id }))) setSheet(null); }} hint={msg} />}
      {sheet === 'bowler' && <PlayerPicker title={`Over ${Math.floor(card.legalBalls / bpo) + 1}: choose the bowler`} players={bowlerOptions} onClose={() => setSheet(null)} onPick={async (id) => { if (id && (await send('new_bowler', { bowlerId: id }))) setSheet(null); }} hint={msg} />}
      {sheet === 'wicket' && <WicketSheet mode={mode} freeHit={freeHit} atCrease={atCrease} fielders={bowlingTeam.players} bowlerName={bowler?.name} onClose={() => setSheet(null)} onSubmit={async (p) => { if (await send('delivery', { ...p, ...(mode === 'noball' ? { noBallRunsType: nbType } : {}) })) { setSheet(null); resetMode(); } }} />}
      {sheet === 'undo' && <UndoSheet busy={busy} onClose={() => setSheet(null)} onUndo={undo} msg={msg} local={queue.some((q) => q.status === 'pending')} />}
      {sheet === 'declared' && (
        <Modal title="Declared runs" onClose={() => setSheet(null)}>
          <p className="mb-3 text-sm text-slate-400">Custom 1D / 2D / 3D runs. Strike does not change.</p>
          <div className="grid grid-cols-3 gap-2">{[1, 2, 3].map((n) => <button key={n} className={padBtn} onClick={async () => { if (await send('delivery', { kind: 'declared', runs: n })) setSheet(null); }}>{n}D</button>)}</div>
        </Modal>
      )}
      {sheet === 'penalty' && (
        <Modal title="Penalty runs" onClose={() => setSheet(null)}>
          <p className="mb-3 text-sm text-slate-400">Award penalty runs to the batting side (1–7).</p>
          <div className="grid grid-cols-4 gap-2">{[1, 2, 3, 4, 5, 6, 7].map((n) => <button key={n} className={padBtn} disabled={busy} onClick={async () => { if (await send('delivery', { kind: 'penalty', runs: n })) setSheet(null); }}>+{n}</button>)}</div>
        </Modal>
      )}
      {sheet === 'more' && (
        <Modal title="More" onClose={() => setSheet(null)}>
          <div className="space-y-2">
            <button className={ghostBtn + ' w-full'} onClick={() => setSheet('retire')} disabled={blocked}>Batter retires hurt</button>
            <button className={ghostBtn + ' w-full'} onClick={() => setSheet('penalty')} disabled={blocked}>Penalty runs…</button>
            <button className={ghostBtn + ' w-full border-red-900 text-red-300'} onClick={() => setSheet('end')}>End innings…</button>
            <Link to={`/matches/${matchId}`} className={ghostBtn + ' w-full'}>View full scorecard</Link>
          </div>
        </Modal>
      )}
      {sheet === 'retire' && <PlayerPicker title="Who is retiring hurt?" players={atCrease} onClose={() => setSheet(null)} onPick={async (id) => { if (id && (await send('retire', { playerId: id }))) setSheet(null); }} hint="They are not out and can bat again later." />}
      {sheet === 'end' && (
        <Modal title="End this innings?" onClose={() => setSheet(null)}>
          <p className="mb-3 text-sm text-slate-400">The innings closes at {card.runs}/{card.wickets} ({card.overs} ov). You can undo this.</p>
          <div className="grid gap-2">{END_REASONS.map((r) => <button key={r} className={ghostBtn} onClick={async () => { if (await send('end_innings', { reason: r })) setSheet(null); }}>{r}</button>)}</div>
        </Modal>
      )}
    </main>
  );
}

function ResultCard({ m, id }: { m: any; id: string }) {
  return <Card className="space-y-3 p-5 text-center"><p className="text-lg font-bold text-emerald-300">{m.result?.text}</p><Link to={`/matches/${id}`} className={primaryBtn}>View scorecard</Link></Card>;
}

function InningsEnd({ derived, data }: { derived: Derived[]; data: any }) {
  const d = derived[derived.length - 1];
  const t = data.teams.a.id === data.innings[data.innings.length - 1].battingTeamId ? data.teams.a : data.teams.b;
  return <Card className="p-4 text-center"><p className="text-sm text-slate-400">Innings complete</p><p className="text-3xl font-bold tabular-nums">{t.name} {d.card.runs}/{d.card.wickets}</p><p className="text-sm text-slate-400">({d.card.overs} overs){d.state.endedReason ? ` · ${d.state.endedReason}` : ''}</p></Card>;
}

function TossForm({ data, onDone }: { data: any; onDone: () => void }) {
  const [winner, setWinner] = useState('');
  const [decision, setDecision] = useState<'bat' | 'bowl'>('bat');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true); setErr('');
    try { await api(`/matches/${data.match.id}/toss`, { body: { winner, decision } }); onDone(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Card className="space-y-4 p-4">
      <h2 className="font-bold">Toss</h2>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Toss winner">{[data.teams.a, data.teams.b].map((t: any) => <button key={t.id} role="radio" aria-checked={winner === t.id} onClick={() => setWinner(t.id)} className={`rounded-xl border px-3 py-3 font-semibold ${winner === t.id ? 'border-emerald-500 bg-emerald-950 text-emerald-300' : 'border-slate-700'}`}>{t.name}</button>)}</div>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Decision">{(['bat', 'bowl'] as const).map((d) => <button key={d} role="radio" aria-checked={decision === d} onClick={() => setDecision(d)} className={`rounded-xl border px-3 py-3 font-semibold ${decision === d ? 'border-emerald-500 bg-emerald-950 text-emerald-300' : 'border-slate-700'}`}>Chose to {d}</button>)}</div>
      {err && <p role="alert" className="text-sm text-red-400">{err}</p>}
      <button className={primaryBtn + ' w-full'} disabled={!winner || busy} onClick={save}>Save toss</button>
    </Card>
  );
}

function StartInnings({ data, onDone }: { data: any; onDone: () => void }) {
  const n = data.next;
  const bat = data.teams.a.id === n.battingTeamId ? data.teams.a : data.teams.b;
  const bowl = data.teams.a.id === n.bowlingTeamId ? data.teams.a : data.teams.b;
  const [striker, setStriker] = useState('');
  const [non, setNon] = useState('');
  const [bowler, setBowler] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function start() {
    setBusy(true); setErr('');
    try { await api(`/matches/${data.match.id}/innings`, { body: { inningsNo: n.inningsNo, striker, nonStriker: non, bowler } }); onDone(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const sel = (value: string, set: (v: string) => void, players: any[], ph: string, skip?: string) => (
    <select className={inputCls} value={value} onChange={(e) => set(e.target.value)} aria-label={ph}><option value="">{ph}</option>{players.filter((p) => p.id !== skip).map((p) => <option key={p.id} value={p.id}>{p.name}{p.role ? ` (${label(p.role)})` : ''}</option>)}</select>
  );
  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-bold">{n.inningsNo === 1 ? 'Start the match' : 'Start the second innings'}</h2>
      <p className="text-sm text-slate-400">{bat.name} bat · {bowl.name} bowl</p>
      {bat.players.length < 2 ? <p role="alert" className="text-sm text-amber-300">{bat.name} needs at least 2 players in its squad.</p> : <>
        {sel(striker, setStriker, bat.players, 'Opening batter (on strike)', non)}
        {sel(non, setNon, bat.players, 'Opening batter (non-striker)', striker)}
        {sel(bowler, setBowler, bowl.players, 'Opening bowler')}
      </>}
      {err && <p role="alert" className="text-sm text-red-400">{err}</p>}
      <button className={primaryBtn + ' w-full'} disabled={!striker || !non || !bowler || busy} onClick={start}>{busy ? 'Starting…' : 'Start innings'}</button>
    </Card>
  );
}

function UndoSheet({ onUndo, onClose, busy, msg, local }: { onUndo: (reason: string) => void; onClose: () => void; busy: boolean; msg: string; local?: boolean }) {
  const [reason, setReason] = useState('');
  return (
    <Modal title="Undo last ball" onClose={onClose}>
      {local ? <><p className="mb-4 text-sm text-slate-400">The last ball is only saved on this device, so it is simply removed.</p><button className={primaryBtn + ' w-full'} disabled={busy} onClick={() => onUndo('')}>Remove it</button></> : (
        <>
          <p className="mb-3 text-sm text-slate-400">The ball is voided, not deleted. The reason is kept in the audit log.</p>
          <div className="mb-3 flex flex-wrap gap-2">{UNDO_REASONS.map((r) => <button key={r} onClick={() => setReason(r)} className={`rounded-full border px-3 py-1.5 text-sm ${reason === r ? 'border-emerald-500 bg-emerald-950 text-emerald-300' : 'border-slate-700'}`}>{r}</button>)}</div>
          <input className={inputCls + ' mb-3'} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (3+ characters)" aria-label="Reason" />
          {msg && <p role="alert" className="mb-3 text-sm text-red-400">{msg}</p>}
          <button className={primaryBtn + ' w-full'} disabled={busy || reason.trim().length < 3} onClick={() => onUndo(reason.trim())}>{busy ? 'Undoing…' : 'Undo ball'}</button>
        </>
      )}
    </Modal>
  );
}

function WicketSheet({ mode, freeHit, atCrease, fielders, bowlerName, onSubmit, onClose }: { mode: Mode; freeHit: boolean; atCrease: Pickable[]; fielders: Pickable[]; bowlerName?: string; onSubmit: (p: object) => void; onClose: () => void }) {
  const allowed = useMemo(() => {
    if (freeHit || mode === 'noball') return ['run_out', 'obstructing_field'];
    if (mode === 'wide') return ['run_out', 'stumped', 'hit_wicket', 'obstructing_field'];
    return DISMISSALS.map((d) => d.v as string);
  }, [mode, freeHit]);
  const [type, setType] = useState('');
  const [out, setOut] = useState(atCrease[0]?.id ?? '');
  const [fielder, setFielder] = useState('');
  const [runs, setRuns] = useState(0);
  const needsFielder = type === 'caught' || type === 'stumped';
  const canPickOut = type === 'run_out' || type === 'obstructing_field';
  const submit = () => {
    const wicket: any = { type };
    if (canPickOut) wicket.dismissedPlayerId = out;
    if (needsFielder || (type === 'run_out' && fielder)) wicket.fielderId = fielder;
    onSubmit({ kind: mode === 'normal' ? 'normal' : mode, runs: type === 'run_out' ? runs : 0, wicket });
  };
  return (
    <Modal title="Wicket" onClose={onClose} wide>
      {(freeHit || mode !== 'normal') && <p className="mb-3 rounded-lg bg-amber-950 p-2 text-xs text-amber-200">{freeHit ? 'Free hit: ' : `${label(mode)}: `}only some dismissals are possible.</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="How out">
        {DISMISSALS.filter((d) => allowed.includes(d.v)).map((d) => <button key={d.v} role="radio" aria-checked={type === d.v} onClick={() => { setType(d.v); setFielder(''); }} className={`rounded-xl border px-3 py-3 text-sm font-semibold ${type === d.v ? 'border-red-500 bg-red-950 text-red-200' : 'border-slate-700 hover:bg-slate-800'}`}>{d.t}</button>)}
      </div>
      {type === 'caught_and_bowled' && bowlerName && <p className="mt-3 text-sm text-slate-400">Caught by the bowler, {bowlerName}.</p>}
      {canPickOut && <div className="mt-4"><p className="mb-1.5 text-sm font-medium">Who is out?</p><div className="flex gap-2">{atCrease.map((p) => <button key={p.id} aria-pressed={out === p.id} onClick={() => setOut(p.id)} className={`flex-1 rounded-xl border px-3 py-2 text-sm ${out === p.id ? 'border-red-500 bg-red-950' : 'border-slate-700'}`}>{p.name}{p.note ? ` (${p.note.toLowerCase()})` : ''}</button>)}</div></div>}
      {type === 'run_out' && <div className="mt-4"><p className="mb-1.5 text-sm font-medium">Runs completed before the run-out</p><div className="flex gap-2">{[0, 1, 2, 3].map((n) => <button key={n} aria-pressed={runs === n} onClick={() => setRuns(n)} className={`h-11 flex-1 rounded-xl border font-semibold ${runs === n ? 'border-emerald-500 bg-emerald-950 text-emerald-300' : 'border-slate-700'}`}>{n}</button>)}</div></div>}
      {(needsFielder || type === 'run_out') && (
        <div className="mt-4"><label className="mb-1.5 block text-sm font-medium" htmlFor="fielder">{type === 'stumped' ? 'Wicketkeeper' : type === 'caught' ? 'Caught by' : 'Fielder (optional)'}</label>
          <select id="fielder" className={inputCls} value={fielder} onChange={(e) => setFielder(e.target.value)}><option value="">{needsFielder ? 'Choose a fielder' : 'Not recorded'}</option>{fielders.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
      )}
      <button className={primaryBtn + ' mt-5 w-full !bg-red-700 hover:!bg-red-600'} disabled={!type || (needsFielder && !fielder) || (canPickOut && !out)} onClick={submit}>Confirm wicket</button>
    </Modal>
  );
}
