import { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { Ball } from '../components/Scorecard';
import { useRoom } from '../socket';
import { useDebounced } from '../hooks';

/**
 * Live-stream overlays for OBS / Streamlabs "Browser Source". They sit on a transparent background,
 * need no sign-in, and only work for public tournaments.
 *   /overlay/<matchId>            score bug for a match      ?pos=top|bottom  ?scale=1.5  ?bar=dark|light
 *   /overlay/auction/<auctionId>  current lot and bids       ?scale=1.5
 */
function useOverlayShell() {
  const [sp] = useSearchParams();
  const scale = Math.min(3, Math.max(0.5, Number(sp.get('scale')) || 1));
  useEffect(() => {
    // The app paints the page dark; a browser source needs to be see-through.
    const prev = [document.body.style.background, document.documentElement.style.background];
    document.body.style.background = 'transparent'; document.documentElement.style.background = 'transparent';
    document.body.classList.remove('bg-slate-950');
    return () => { document.body.style.background = prev[0]; document.documentElement.style.background = prev[1]; document.body.classList.add('bg-slate-950'); };
  }, []);
  return { scale, top: sp.get('pos') === 'top', light: sp.get('bar') === 'light' };
}

const shell = (top: boolean, scale: number) => ({ position: 'fixed' as const, left: 24, right: 24, [top ? 'top' : 'bottom']: 24, transform: `scale(${scale})`, transformOrigin: top ? 'top left' : 'bottom left', width: `calc((100% - 48px) / ${scale})` });

export function MatchOverlay() {
  const { matchId } = useParams();
  const { scale, top, light } = useOverlayShell();
  const [d, setD] = useState<any>(null);
  const load = useCallback(async () => { try { setD((await api(`/matches/${matchId}/scorecard`)).data); } catch { /* keep showing the last score */ } }, [matchId]);
  useEffect(() => { void load(); const t = setInterval(load, 10_000); return () => clearInterval(t); }, [load]); // the poll covers a dropped socket
  const refetch = useDebounced(load, 250);
  useRoom({ join: 'match:join', leave: 'match:leave', id: matchId, event: 'match:event', onEvent: refetch, onSync: refetch });
  if (!d) return null;

  const cur = d.innings[d.innings.length - 1];
  const live = d.status === 'in_progress' || d.status === 'innings_break';
  const striker = cur?.card.batting.find((b: any) => b.onStrike);
  const nonStriker = cur?.card.batting.find((b: any) => b.atCrease && !b.onStrike);
  const bowler = cur?.card.bowling.find((b: any) => b.current);
  const bg = light ? 'bg-white/95 text-slate-900' : 'bg-slate-950/90 text-white';
  const dim = light ? 'text-slate-500' : 'text-slate-400';
  const line = d.result?.text ?? (d.status === 'innings_break' ? `Innings break${cur?.rules.target ? ` · target ${cur.rules.target}` : ''}` : cur?.chase?.text ?? (d.toss ? `${d.toss.winner.name} won the toss and chose to ${d.toss.decision}` : ''));

  return (
    <div style={shell(top, scale)} className="font-sans">
      <div className={`overflow-hidden rounded-2xl border border-emerald-500/40 shadow-2xl ${bg}`}>
        <div className="flex items-stretch">
          <div className="grid place-items-center bg-emerald-600 px-4 text-xs font-extrabold uppercase tracking-widest text-white">{live ? <span className="flex items-center gap-1.5"><span className="h-2 w-2 animate-pulse rounded-full bg-white" />Live</span> : d.status === 'completed' ? 'Result' : 'Match'}</div>
          <div className="flex min-w-0 flex-1 items-center gap-6 px-5 py-3">
            {!cur ? (
              <p className="text-2xl font-bold">{d.teamA.name} <span className={dim}>vs</span> {d.teamB.name}</p>
            ) : (
              <div className="min-w-0">
                {d.innings.map((i: any) => (
                  <p key={i.inningsNo} className={`flex items-baseline gap-3 leading-tight ${i.inningsNo === cur.inningsNo ? 'text-3xl font-extrabold' : `text-xl font-semibold ${dim}`}`}>
                    <span className="truncate">{i.battingTeam.shortName || i.battingTeam.name}</span>
                    <span className="tabular-nums">{i.card.runs}/{i.card.wickets}</span>
                    <span className={`text-base font-medium ${dim}`}>({i.card.overs})</span>
                  </p>
                ))}
              </div>
            )}
            {live && cur && !cur.state.completed && (
              <div className="hidden min-w-0 flex-1 gap-8 text-base md:flex">
                <div className="space-y-0.5">{[striker, nonStriker].filter(Boolean).map((b: any) => <p key={b.playerId} className="flex justify-between gap-4 whitespace-nowrap"><span className={b.onStrike ? 'font-bold' : ''}>{b.name}{b.onStrike && <span className="text-emerald-500"> *</span>}</span><span className="tabular-nums">{b.runs} <span className={dim}>({b.balls})</span></span></p>)}</div>
                <div className="space-y-1">{bowler && <p className="flex justify-between gap-4 whitespace-nowrap"><span>{bowler.name}</span><span className="tabular-nums">{bowler.overs}-{bowler.maidens}-{bowler.runs}-{bowler.wickets}</span></p>}<div className="flex gap-1">{cur.card.thisOver.map((l: string, i: number) => <Ball key={i} l={l} />)}</div></div>
              </div>
            )}
          </div>
        </div>
        {(line || d.motm) && (
          <div className={`flex flex-wrap items-center justify-between gap-x-6 border-t px-5 py-2 text-sm font-semibold ${light ? 'border-slate-200 bg-slate-100' : 'border-white/10 bg-white/5'}`}>
            <span className="text-amber-500">{line}{cur?.chase?.requiredRate != null && live && !d.result ? <span className={`ml-3 font-medium ${dim}`}>RRR {cur.chase.requiredRate} · CRR {cur.chase.currentRate ?? '–'}</span> : null}</span>
            {d.motm && d.status === 'completed' && <span>⭐ Man of the match: {d.motm.name}</span>}
          </div>
        )}
      </div>
    </div>
  );
}

export function AuctionOverlay() {
  const { auctionId } = useParams();
  const { scale, top, light } = useOverlayShell();
  const [d, setD] = useState<any>(null);
  const load = useCallback(async () => { try { setD((await api(`/overlay/auctions/${auctionId}`)).data); } catch { /* keep the last frame */ } }, [auctionId]);
  // This feed is public (no sign-in) so the live socket room is not available: poll quickly instead.
  useEffect(() => { void load(); const t = setInterval(load, 2_000); return () => clearInterval(t); }, [load]);
  if (!d) return null;
  const lot = d.lot;
  const bg = light ? 'bg-white/95 text-slate-900' : 'bg-slate-950/90 text-white';
  const dim = light ? 'text-slate-500' : 'text-slate-400';
  const c = lot?.career;
  return (
    <div style={shell(top, scale)} className="font-sans">
      <div className={`overflow-hidden rounded-2xl border border-amber-400/40 shadow-2xl ${bg}`}>
        <div className="flex items-stretch">
          <div className="grid place-items-center bg-amber-500 px-4 text-xs font-extrabold uppercase tracking-widest text-slate-950">{lot ? 'On the block' : d.status === 'completed' ? 'Done' : 'Auction'}</div>
          {lot ? (
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-8 gap-y-2 px-5 py-3">
              <div className="min-w-0">
                <p className="truncate text-3xl font-extrabold leading-tight">{lot.name}</p>
                <p className={`text-sm ${dim}`}>{({ marquee: 'Marquee', set1: 'Set 1', set2: 'Set 2' } as any)[lot.category]} · Age {lot.age} · Base {lot.basePrice}</p>
              </div>
              <div className="text-center">
                <p className={`text-xs uppercase tracking-wide ${dim}`}>{lot.highBid ? 'Current bid' : 'Opening bid'}</p>
                <p className="text-5xl font-extrabold tabular-nums text-emerald-500">{lot.highBid || lot.nextBid}</p>
                {lot.leaderName && <p className="text-sm font-semibold">{lot.leaderName}</p>}
              </div>
              {c ? (
                <div className="hidden gap-5 text-sm md:flex">
                  {[['Runs', c.runs], ['Wkts', c.wickets], ['Titles', c.titles], ['MoM', c.motm]].map(([k, v]) => <div key={k as string} className="text-center"><p className={`text-[11px] uppercase ${dim}`}>{k}</p><p className="text-xl font-bold tabular-nums">{v}</p></div>)}
                  {lot.last && <p className={`max-w-48 self-center text-xs ${dim}`}>Last: {lot.last.team}{lot.last.champion ? ' 🏆' : ''}{lot.last.captain ? ` · Capt. ${lot.last.captain}` : ''}</p>}
                </div>
              ) : <p className={`hidden self-center text-sm md:block ${dim}`}>New player: no earlier records</p>}
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-between gap-6 px-5 py-4">
              <p className="text-2xl font-bold">{d.tournamentName}{d.seasonNo ? ` · Season ${d.seasonNo}` : ''} <span className={`text-base font-medium ${dim}`}>auction</span></p>
              <p className={`text-sm ${dim}`}>{d.stats.sold} sold · {d.stats.unsold} unsold · {d.stats.pending} to go{d.stats.topSale ? ` · Top: ${d.stats.topSale.name} ${d.stats.topSale.price}` : ''}</p>
            </div>
          )}
        </div>
        {lot && d.bids.length > 0 && <div className={`flex flex-wrap gap-x-5 border-t px-5 py-2 text-sm ${light ? 'border-slate-200 bg-slate-100' : 'border-white/10 bg-white/5'}`}>{d.bids.map((b: any, i: number) => <span key={i} className={i === 0 ? 'font-bold' : dim}>{b.teamName} {b.amount}</span>)}</div>}
        {!lot && d.lastResults.length > 0 && <div className={`flex flex-wrap gap-x-5 border-t px-5 py-2 text-sm ${light ? 'border-slate-200 bg-slate-100' : 'border-white/10 bg-white/5'}`}>{d.lastResults.slice(0, 3).map((r: any, i: number) => <span key={i}>{r.name}: {r.outcome === 'sold' ? `${r.teamName} ${r.price}` : 'unsold'}</span>)}</div>}
      </div>
    </div>
  );
}
