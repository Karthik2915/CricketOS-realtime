import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, download } from '../api';
import { CATEGORIES } from '../components/PlayerSheet';
import { CareerStrip, SeasonLine, PlayerLink } from '../components/HistoryParts';
import { PlayerCardModal } from '../components/PlayerCard';
import { TeamCardPicker } from '../components/TeamCardPicker';
import { CardData, THEMES, renderPlayerCard } from '../playerCard';
import { Card, Chip, Empty, ErrorBox, LiveDot, PageTitle, Skeleton, Stat, Table, Tabs, ghostBtn, inputCls, primaryBtn, td, th } from '../components/ui';
import { label, relTime, useFetch, useTitle } from '../hooks';
import { useAuctionLive } from '../socket';

const catTitle = (k?: string) => CATEGORIES.find((c) => c.key === k)?.title ?? label(k);
const STATE_CHIP: Record<string, { text: string; tone: 'slate' | 'emerald' | 'amber' | 'sky' }> = {
  leading: { text: 'Highest bidder', tone: 'emerald' },
  deciding: { text: 'Deciding', tone: 'sky' },
  backed_off: { text: 'Backed off', tone: 'slate' },
  cannot_bid: { text: 'Cannot bid', tone: 'amber' },
};

function LiveCardPreview({ auctionId, playerId, refreshKey, onOpen }: { auctionId: string; playerId: string; refreshKey: string; onOpen: () => void }) {
  const [d, setD] = useState<CardData | null>(null);
  const [side, setSide] = useState<'front' | 'back'>('front');
  const [url, setUrl] = useState('');

  useEffect(() => {
    let dead = false;
    api(`/auctions/${auctionId}/cards/${playerId}`).then((r) => { if (!dead) setD(r.data); }).catch(() => {});
    return () => { dead = true; };
  }, [auctionId, playerId, refreshKey]);

  useEffect(() => {
    if (!d) return;
    let dead = false; let made = '';
    renderPlayerCard(d, side).then((c) => c.toBlob((b) => { if (b && !dead) { made = URL.createObjectURL(b); setUrl(made); } }, 'image/png')).catch(() => {});
    return () => { dead = true; if (made) URL.revokeObjectURL(made); };
  }, [d, side]);

  return (
    <div className="mx-auto mt-3 flex flex-col items-center gap-2">
      <button type="button" onClick={onOpen} className="w-44 overflow-hidden rounded-2xl bg-slate-950 shadow-lg ring-1 ring-slate-700 transition hover:scale-[1.02]" style={{ aspectRatio: '660 / 900' }} aria-label="Open full player card">
        {url ? <img src={url} alt={d ? `${d.name} card` : 'Player card'} className="h-full w-full" /> : <Skeleton className="h-full w-full" />}
      </button>
      <div className="flex items-center gap-1.5">
        <button type="button" onClick={() => setSide('front')} className={`rounded-md px-2.5 py-1 text-xs font-medium ${side === 'front' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:text-white'}`}>Front</button>
        <button type="button" onClick={() => setSide('back')} className={`rounded-md px-2.5 py-1 text-xs font-medium ${side === 'back' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:text-white'}`}>Back</button>
        <button type="button" onClick={onOpen} className="rounded-md bg-slate-800 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:text-white">Full card</button>
      </div>
    </div>
  );
}

function SquadTables({ d, openCard }: { d: any; openCard: (id: string) => void }) {
  return (
    <div className="space-y-4">
      {d.squads.map((sq: any) => {
        const team = d.teams.find((t: any) => t.id === sq.teamId);
        const thTheme = THEMES.find((x) => x.key === team?.cardTheme);
        const bought = sq.players.filter((p: any) => p.price !== null).reduce((n: number, p: any) => n + p.price, 0);
        return (
          <Card key={sq.teamId} className={sq.teamId === d.myTeamId ? 'border-emerald-700' : ''}>
            <div className="flex flex-wrap items-center justify-between gap-2 p-4 pb-2">
              <p className="flex items-center gap-2 font-semibold">
                <span title={thTheme ? `Card: ${thTheme.name}` : 'White card'} className="inline-block h-3 w-3 rounded-full border border-slate-500" style={{ background: thTheme ? `linear-gradient(135deg, ${thTheme.a}, ${thTheme.b})` : '#fff' }} />
                {sq.name}{sq.teamId === d.myTeamId && <span className="text-xs text-emerald-300">You</span>}
              </p>
              <p className="text-xs text-slate-400">{sq.players.length} / {d.config.maxSquad} players{team?.purse != null && ` · Purse left ${team.purse}`}{bought > 0 && ` · Spent ${bought}`}</p>
            </div>
            {sq.players.length ? (
              <Table><thead><tr><th className={th}>Player</th><th className={th}>Category</th><th className={th}>Price</th><th className={th}>Card</th></tr></thead>
                <tbody>{sq.players.map((p: any) => <tr key={p.playerId} className="border-t border-slate-800"><td className={td + ' font-medium'}>{p.name}</td><td className={td}>{p.category ? catTitle(p.category) : <span className="text-slate-500">Captain / pre-added</span>}</td><td className={td}>{p.price ?? '–'}</td><td className={td}><button className="text-xs text-emerald-300 underline" onClick={() => openCard(p.playerId)}>🃏 View</button></td></tr>)}</tbody></Table>
            ) : <p className="p-4 pt-0 text-sm text-slate-500">No players yet.</p>}
          </Card>
        );
      })}
    </div>
  );
}

const STATE_LABEL: Record<string, { text: string; tone: 'slate' | 'emerald' | 'amber' | 'sky' }> = {
  pending: { text: 'Pending', tone: 'slate' }, sold: { text: 'Sold', tone: 'emerald' }, unsold: { text: 'Unsold', tone: 'amber' }, withdrawn: { text: 'Withdrawn', tone: 'slate' },
};

function PoolTable({ d, act, busy, scout, openCard }: { d: any; act: (p: string, b?: unknown) => void; busy: boolean; scout: Record<string, any>; openCard: (id: string) => void }) {
  const [q, setQ] = useState(''); const [cat, setCat] = useState(''); const [state, setState] = useState(''); const [onlyHistory, setOnlyHistory] = useState(false);
  const rows = d.pool.filter((p: any) => (!q || p.name.toLowerCase().includes(q.toLowerCase())) && (!cat || p.category === cat) && (!state || p.state === state) && (!onlyHistory || scout[p.playerId]));
  return (
    <Card>
      <div className="flex flex-wrap gap-2 p-3">
        <input className={inputCls + ' min-w-0 flex-1'} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search players" aria-label="Search players" />
        <select className={inputCls + ' !w-auto'} value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category"><option value="">All categories</option>{CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.title}</option>)}</select>
        <select className={inputCls + ' !w-auto'} value={state} onChange={(e) => setState(e.target.value)} aria-label="Status"><option value="">Any status</option>{Object.entries(STATE_LABEL).map(([k, v]) => <option key={k} value={k}>{v.text}</option>)}</select>
        {Object.keys(scout).length > 0 && <label className="flex items-center gap-2 px-1 text-sm text-slate-300"><input type="checkbox" checked={onlyHistory} onChange={(e) => setOnlyHistory(e.target.checked)} />Returning players</label>}
      </div>
      <Table className="max-h-[70vh]">
        <thead><tr><th className={th}>Player</th><th className={th}>Age</th><th className={th}>Category</th><th className={th}>Base</th><th className={th + ' !text-left'}>Past record</th><th className={th}>Status</th><th className={th}>Team</th><th className={th}>Price</th><th className={th}>Card</th>{d.isOrganizer && <th className={th} />}</tr></thead>
        <tbody>{rows.map((p: any) => (
          <tr key={p.playerId} className={`border-t border-slate-800 ${p.onBlock ? 'bg-emerald-950/40' : ''}`}>
            <td className={td + ' font-medium'}>{scout[p.playerId] ? <PlayerLink id={p.playerId} name={p.name} /> : p.name}{p.onBlock && <span className="ml-2"><LiveDot /></span>}</td><td className={td}>{p.age}</td><td className={td}>{catTitle(p.category)}</td><td className={td}>{p.basePrice}</td>
            <td className={td + ' !text-left text-xs text-slate-300'}>{scout[p.playerId] ? <span className="whitespace-nowrap">{scout[p.playerId].career.runs} runs · {scout[p.playerId].career.wickets} wkts{scout[p.playerId].career.titles > 0 && ` · 🏆${scout[p.playerId].career.titles}`}{scout[p.playerId].career.motm > 0 && ` · ⭐${scout[p.playerId].career.motm}`}</span> : <span className="text-slate-600">New</span>}</td>
            <td className={td}><Chip tone={STATE_LABEL[p.state]?.tone}>{STATE_LABEL[p.state]?.text ?? p.state}</Chip></td><td className={td}>{p.teamName ?? '–'}</td><td className={td}>{p.price ?? '–'}</td>
            <td className={td}><button className="text-xs text-emerald-300 underline" onClick={() => openCard(p.playerId)} aria-label={`Card for ${p.name}`}>{p.hasPhoto ? '🃏 View' : d.isOrganizer ? '🃏 Add photo' : '🃏 View'}</button></td>
            {d.isOrganizer && <td className={td}>{p.state === 'pending' && !p.onBlock && <button className="text-xs text-slate-400 underline hover:text-red-300" disabled={busy} onClick={() => window.confirm(`Withdraw ${p.name} from the auction?`) && act('withdraw', { playerId: p.playerId })}>Withdraw</button>}</td>}
          </tr>))}</tbody>
      </Table>
      {!rows.length && <p className="p-6 text-center text-sm text-slate-500">No players match.</p>}
      <p className="border-t border-slate-800 p-3 text-xs text-slate-500">{rows.length} of {d.pool.length} players</p>
    </Card>
  );
}

function ResultsTab({ d, openCard }: { d: any; openCard: (id: string) => void }) {
  if (!d.results.length) return <Empty title="No results yet" hint="Sold and unsold players are listed here as lots close." />;
  return (
    <Card><Table>
      <thead><tr><th className={th}>Player</th><th className={th}>Category</th><th className={th}>Outcome</th><th className={th}>Team</th><th className={th}>Price</th></tr></thead>
      <tbody>{d.results.map((r: any) => <tr key={r.playerId} className="border-t border-slate-800"><td className={td + ' font-medium'}><button className="text-left underline decoration-slate-600 hover:text-emerald-300" onClick={() => openCard(r.playerId)}>{r.name}</button></td><td className={td}>{catTitle(r.category)}</td><td className={td}>{r.outcome === 'sold' ? <Chip tone="emerald">Sold</Chip> : <Chip tone="amber">Unsold</Chip>}</td><td className={td}>{r.teamName ?? '–'}</td><td className={td + ' font-semibold'}>{r.price ?? '–'}</td></tr>)}</tbody>
    </Table><p className="border-t border-slate-800 p-3 text-xs text-slate-500">Latest 40 results. The full table is in the Player pool tab.</p></Card>
  );
}

export function AuctionRoom() {
  const { id } = useParams();
  const st = useFetch<any>(`/auctions/${id}`);
  const scouting = useFetch<Record<string, any>>(`/auctions/${id}/scouting`, 120_000);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [cardFor, setCardFor] = useState<string | null>(null);
  const [lookFor, setLookFor] = useState<string | null>(null);

  const [tab, setTab] = useState<'live' | 'teams' | 'pool' | 'results'>('live');
  const conn = useAuctionLive(id, st.reload);
  useTitle(st.data?.name || 'Auction');

  async function act(path: string, body: unknown = {}) {
    setBusy(true); setErr('');
    try { await api(`/auctions/${id}/${path}`, { method: 'POST', body }); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); st.reload(); }
  }

  if (st.loading && !st.data) return <Skeleton className="h-64" />;
  if (st.error && !st.data) return <ErrorBox message={st.error} retry={st.reload} />;
  const d = st.data;
  const lot = d.lot;
  const me = d.teams.find((t: any) => t.id === d.myTeamId);
  const deciding = d.teams.filter((t: any) => t.state === 'deciding').map((t: any) => t.name);
  const live = d.status === 'live';
  const paused = d.status === 'paused';
  const exportCsv = () => download(`/auctions/${id}/export.csv`, `auction-${id}.csv`).catch((x) => setErr((x as Error).message));

  return (
    <div className="space-y-5">
      <PageTitle title={d.name || 'Player auction'} sub={d.tournamentName} />
      <div className="flex flex-wrap items-center gap-2">
        <Chip tone={live ? 'emerald' : 'slate'}>{label(d.status)}</Chip>
        <span role="status" className={`text-xs ${conn === 'connected' ? 'text-emerald-300' : conn === 'offline' ? 'text-red-400' : 'text-amber-300'}`}>● {label(conn)}</span>
        <Link to={`/tournaments/${d.tournamentId}`} className="ml-auto text-sm text-emerald-300 underline">Back to tournament</Link>
      </div>

      {d.isOrganizer && d.status !== 'setup' && (
        <Card className="flex flex-wrap items-center gap-2 p-3">
          {live && <button className={ghostBtn + ' !py-2 text-sm'} disabled={busy} onClick={() => act('pause')}>⏸ Pause</button>}
          {paused && <button className={primaryBtn + ' !py-2 text-sm'} disabled={busy} onClick={() => act('resume')}>▶ Resume</button>}
          {d.stats.unsold > 0 && !lot && <button className={ghostBtn + ' !py-2 text-sm'} disabled={busy} onClick={() => window.confirm(`Put ${d.stats.unsold} unsold player(s) back in the pool?`) && act('reauction-unsold')}>Re-auction {d.stats.unsold} unsold</button>}
          <button className={ghostBtn + ' !py-2 text-sm sm:ml-auto'} onClick={() => navigator.clipboard?.writeText(`${location.origin}/overlay/auction/${id}`).then(() => setNote('Overlay link copied. In OBS add a Browser Source with this link and a transparent background.'), () => setNote(`${location.origin}/overlay/auction/${id}`))}>📺 Copy stream overlay link</button>
          <button className={ghostBtn + ' !py-2 text-sm'} onClick={exportCsv}>⬇ Export CSV</button>
        </Card>
      )}
      {note && <p role="status" className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-sm text-slate-300">{note}</p>}
      {paused && <p role="status" className="rounded-xl border border-amber-800 bg-amber-950/40 p-3 text-center text-sm text-amber-200">The auction is paused. Bidding resumes when the organizer continues.</p>}

      <Tabs tabs={[{ v: 'live', t: 'Live' }, { v: 'teams', t: 'Team squads' }, { v: 'pool', t: 'Player pool' }, { v: 'results', t: 'Results' }]} value={tab} onChange={setTab} />

      {tab === 'live' && <>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat k="Sold" v={d.stats.sold} sub={`${d.stats.pending} to go`} /><Stat k="Unsold" v={d.stats.unsold} />
        <Stat k="Average price" v={d.stats.averagePrice} sub={`${d.stats.totalSpent} spent`} />
        <Stat k="Top sale" v={d.stats.topSale ? d.stats.topSale.price : '–'} sub={d.stats.topSale ? `${d.stats.topSale.name} → ${d.stats.topSale.teamName}` : undefined} />
      </div>
      <div className="grid gap-2 sm:grid-cols-3" aria-label="Progress by category">
        {CATEGORIES.map((c) => {
          const p = d.progress[c.key];
          const active = d.activeCategory === c.key;
          return (
            <Card key={c.key} className={`p-3 text-sm ${active && live ? 'border-emerald-600' : ''}`}>
              <p className="flex items-center justify-between font-semibold">{c.title}{active && live && <Chip tone="emerald">Now</Chip>}</p>
              <p className="mt-1 text-xs text-slate-400">Base bid {d.config.baseBids[c.key]} · {p.total} players</p>
              <p className="text-xs text-slate-400">{p.sold} sold · {p.unsold} unsold · {p.pending} to go</p>
            </Card>
          );
        })}
      </div>

      <Card className="p-5" >
        <div aria-live="polite">
          {d.status === 'completed' ? <p className="text-center text-lg font-semibold text-emerald-300">The auction is complete.</p>
            : d.status === 'setup' ? <p className="text-center text-slate-400">The auction hasn’t started yet.</p>
            : !lot ? (
              <div className="text-center">
                {d.results?.[0]?.outcome === 'sold' && (
                  <div className="mb-4">
                    <Chip tone="emerald">Sold to {d.results[0].teamName} · {d.results[0].price}</Chip>
                    <LiveCardPreview auctionId={String(id)} playerId={d.results[0].playerId} refreshKey={`sold-${d.results[0].playerId}-${d.results[0].teamName}-${d.results[0].price}`} onOpen={() => setCardFor(d.results[0].playerId)} />
                  </div>
                )}
                <p className="text-slate-300">{d.activeCategory ? `Waiting for the organizer to draw the next ${catTitle(d.activeCategory)} player.` : 'No players left.'}</p>
                {d.isOrganizer && d.activeCategory && <button className={primaryBtn + ' mt-4'} disabled={busy || paused} onClick={() => act('next')}>Draw next {catTitle(d.activeCategory)} player</button>}
              </div>
            ) : (
              <div className="text-center">
                <Chip tone="amber">{catTitle(lot.category)}</Chip>
                <p className="mt-2 text-3xl font-bold tracking-tight">{lot.name}</p>
                <p className="text-sm text-slate-400">Age {lot.age} · Base bid {lot.basePrice}</p>
                <LiveCardPreview auctionId={String(id)} playerId={lot.playerId} refreshKey={`lot-${lot.playerId}`} onOpen={() => setCardFor(lot.playerId)} />
                {lot.historicalStats?.length > 0 ? (
                  <div className="mx-auto mt-3 max-w-2xl space-y-3 rounded-xl border border-slate-700 bg-slate-900/70 p-3 text-left">
                    <p className="flex items-center justify-between text-xs font-bold uppercase tracking-wide text-amber-300"><span>Past seasons</span><PlayerLink id={lot.playerId} name="Full record" /></p>
                    {lot.career && lot.historicalStats.length > 1 && <CareerStrip career={lot.career} dense />}
                    {lot.historicalStats.map((h: any, i: number) => <SeasonLine key={`${h.tournamentId}-${i}`} h={h} />)}
                  </div>
                ) : <p className="mt-3 text-xs text-slate-500">New player: no earlier records on CricketOS.</p>}
                <div className="mx-auto mt-4 max-w-xs rounded-2xl bg-slate-950 p-4">
                  {lot.highBid ? <><p className="text-xs uppercase tracking-wide text-slate-500">Current bid</p><p className="text-5xl font-bold tabular-nums text-emerald-300">{lot.highBid}</p><p className="text-sm text-slate-300">{lot.leaderName}</p></>
                    : <><p className="text-xs uppercase tracking-wide text-slate-500">No bids yet</p><p className="text-lg text-slate-300">Opening bid {lot.nextBid}</p></>}
                </div>
                {lot.highBid > 0 && <p className="mt-2 text-xs text-slate-400">Next bid {lot.nextBid}</p>}
                {deciding.length > 0 && <p className="mt-3 text-xs text-slate-400">Waiting on: {deciding.join(', ')}</p>}

                {me && (
                  <div className="mt-4">
                    {me.state === 'deciding' && (
                      <div className="flex flex-wrap justify-center gap-3">
                        <button className={primaryBtn + ' min-w-40 text-lg'} disabled={busy || paused} onClick={() => act('bids', { amount: lot.nextBid, playerId: lot.playerId })}>{lot.highBid ? `Bid ${lot.nextBid}` : `Open at ${lot.nextBid}`}</button>
                        <button className={ghostBtn + ' min-w-32'} disabled={busy || paused} onClick={() => act('back-off')}>Back off</button>
                      </div>)}
                    {me.state === 'leading' && <p className="text-emerald-300">You’re the highest bidder. You win if every other captain backs off.</p>}
                    {me.state === 'backed_off' && <p className="text-slate-400">You backed off from this player.</p>}
                    {me.state === 'cannot_bid' && <p className="text-amber-300">You can’t bid on this player (not enough purse or your squad is full).</p>}
                  </div>
                )}
                {!me && !d.isOrganizer && <p className="mt-4 text-xs text-slate-500">You’re watching. Only team captains can bid.</p>}
                {d.isOrganizer && <div className="mt-4 flex flex-wrap justify-center gap-3">
                  {lot.highBid > 0 && <button className={ghostBtn} disabled={busy} onClick={() => window.confirm(`Assign ${lot.name} to ${lot.leaderName} for ${lot.highBid} now?`) && act('assign-lot')}>Assign to highest bidder ({lot.leaderName})</button>}
                  <button className={ghostBtn} disabled={busy} onClick={() => window.confirm(`Mark ${lot.name} as unsold? ${lot.highBid ? 'The current bid is discarded. ' : ''}They come back once the rest of the set is done.`) && act('unsold-lot')}>Unsold</button>
                </div>}
              </div>
            )}
        </div>
        {err && <p role="alert" className="mt-3 text-center text-sm text-red-400">{err}</p>}
      </Card>


      {d.bids?.length > 0 && lot && (
        <Card className="p-4"><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Bid history · {lot.name}</p>
          <ol className="space-y-1 text-sm">{d.bids.map((b: any, i: number) => <li key={i} className="flex justify-between"><span>{b.teamName}</span><span className="tabular-nums"><span className="font-semibold">{b.amount}</span> <span className="text-xs text-slate-500">{relTime(b.at)}</span></span></li>)}</ol></Card>
      )}
      <section>
        <h2 className="mb-2 text-lg font-bold">Teams</h2>
        <div className="space-y-2">
          {d.teams.map((t: any) => (
            <Card key={t.id} className={`flex items-center justify-between gap-3 p-3 text-sm ${t.id === d.myTeamId ? 'border-emerald-700' : ''}`}>
              <div><p className="flex items-center gap-2 font-semibold">{(() => { const th = THEMES.find((x) => x.key === t.cardTheme); return <span title={th ? `Card: ${th.name}` : 'No card look chosen yet'} className="inline-block h-3 w-3 rounded-full border border-slate-500" style={{ background: th ? `linear-gradient(135deg, ${th.a}, ${th.b})` : '#fff' }} />; })()}{t.name}{t.id === d.myTeamId && <span className="text-xs text-emerald-300">You</span>}</p><p className="text-xs text-slate-400">{t.squadCount} / {d.config.maxSquad} players{t.purse !== null && ` · Purse ${t.purse}`}{!t.hasCaptain && ' · No captain'}</p></div>
              <div className="flex items-center gap-2">{(t.id === d.myTeamId || d.isOrganizer) && d.status !== 'cancelled' && <button className="text-xs text-emerald-300 underline" onClick={() => setLookFor(t.id)}>🎨 {t.cardTheme ? 'Change card' : 'Choose card'}</button>}{lot && t.state && <Chip tone={STATE_CHIP[t.state].tone}>{STATE_CHIP[t.state].text}</Chip>}</div>
            </Card>
          ))}
        </div>
      </section>
      </>}

      {tab === 'teams' && <SquadTables d={d} openCard={setCardFor} />}
      {tab === 'pool' && <PoolTable d={d} act={act} busy={busy} scout={scouting.data ?? {}} openCard={setCardFor} />}
      {tab === 'results' && <ResultsTab d={d} openCard={setCardFor} />}
      {lookFor && (() => { const t = d.teams.find((x: any) => x.id === lookFor); return t ? <TeamCardPicker auctionId={String(id)} team={t} teams={d.teams} onClose={() => setLookFor(null)} onChanged={st.reload} /> : null; })()}
      {cardFor && <PlayerCardModal auctionId={String(id)} playerId={cardFor} isOrganizer={d.isOrganizer} onClose={() => setCardFor(null)} onChanged={st.reload} />}
    </div>
  );
}
