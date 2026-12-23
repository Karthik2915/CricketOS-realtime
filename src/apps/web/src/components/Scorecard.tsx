import type { BallEvent } from '@cricketos/scoring-engine';
import { Card, Table, td, th } from './ui';

export interface CardLike {
  runs: number; wickets: number; legalBalls: number; overs: string; runRate: number | null;
  extras: { wides: number; noBalls: number; byes: number; legByes: number; penalty: number; total: number };
  completed?: boolean; batting: any[]; yetToBat: { playerId: string; name: string }[]; bowling: any[]; fallOfWickets: any[]; partnerships: any[]; overList: any[]; thisOver: string[];
}

/** One delivery in an over strip. */
export function Ball({ l }: { l: string }) {
  const tone = l.includes('W') && !l.startsWith('Wd') ? 'bg-red-600 text-white' : l === '6' ? 'bg-emerald-500 text-slate-950' : l === '4' ? 'bg-sky-500 text-slate-950' : /^(Wd|Nb)/.test(l) ? 'bg-amber-600 text-white' : l === '0' ? 'bg-slate-800 text-slate-400' : 'bg-slate-700 text-slate-100';
  return <span className={`grid h-8 min-w-8 place-items-center rounded-full px-1.5 text-xs font-semibold ${tone}`}>{l}</span>;
}

export const OverStrip = ({ balls }: { balls: string[] }) => (
  <div className="flex flex-wrap gap-1.5" aria-label="This over">{balls.length ? balls.map((b, i) => <Ball key={i} l={b} />) : <span className="text-xs text-slate-500">New over</span>}</div>
);

export function ballLabelOf(c: BallEvent): string {
  const w = c.wicket ? 'W' : '';
  switch (c.kind) {
    case 'wide': return `Wd${c.wideExtras > 1 ? `+${c.wideExtras - 1}` : ''}${w}`;
    case 'noball': return `Nb${c.teamRuns - c.noBallExtras > 0 ? `+${c.teamRuns - c.noBallExtras}` : ''}${w}`;
    case 'bye': return `B${c.byes}${w}`;
    case 'legbye': return `Lb${c.legByes}${w}`;
    case 'declared': return `${c.declaredRuns}D`;
    case 'penalty': return `P${c.penaltyRuns}`;
    default: return w ? (c.batterRuns ? `${c.batterRuns}W` : 'W') : String(c.batterRuns);
  }
}

/** Extras as "4 (wd 3, nb 1)": only the kinds that happened, biggest first. */
const extrasText = (x: CardLike['extras']) => {
  const parts = ([['b', x.byes], ['lb', x.legByes], ['wd', x.wides], ['nb', x.noBalls], ['p', x.penalty]] as [string, number][]).filter(([, n]) => n > 0).sort((p, q) => q[1] - p[1]);
  return parts.length ? `(${parts.map(([k, n]) => `${k} ${n}`).join(', ')})` : '';
};

export function InningsTables({ card, title }: { card: CardLike; title?: string }) {
  const x = card.extras;
  const hasMinutes = card.batting.some((b) => b.minutes != null);
  const hasWdNb = card.bowling.some((b) => b.wides || b.noBalls);
  const inProgress = card.completed === false;
  return (
    <div className="space-y-4">
      <Card>
        {title && <div className="flex items-baseline justify-between border-b border-slate-800 px-4 py-3"><h3 className="font-bold">{title}</h3><span className="text-lg font-bold tabular-nums">{card.runs}/{card.wickets} <span className="text-sm font-normal text-slate-400">({card.overs} ov)</span></span></div>}
        <Table>
          <thead><tr className="border-b border-slate-800"><th className={th}>Batters</th><th className={th}>R</th><th className={th}>B</th><th className={th}>4s</th><th className={th}>6s</th><th className={th}>SR</th>{hasMinutes && <th className={th}>Min.</th>}</tr></thead>
          <tbody>
            {card.batting.map((b) => (
              <tr key={b.playerId} className="border-b border-slate-800/60 last:border-0">
                <td className={td}><p className="font-medium text-teal-300">{b.name}{b.tag && <span className="text-slate-200"> ({b.tag})</span>}{b.onStrike && <span className="ml-1 text-emerald-400" title="On strike">*</span>}</p><p className={`text-xs ${b.status === 'out' ? 'text-slate-400' : 'text-slate-400'}`}>{b.atCrease ? 'batting' : b.dismissal}</p></td>
                <td className={td + ' font-bold'}>{b.runs}</td><td className={td}>{b.balls}</td><td className={td}>{b.fours}</td><td className={td}>{b.sixes}</td><td className={td}>{b.strikeRate ?? '–'}</td>{hasMinutes && <td className={td}>{b.minutes ?? '–'}</td>}
              </tr>
            ))}
            <tr className="border-t border-slate-700"><td className={td}>Extras</td><td colSpan={hasMinutes ? 6 : 5} className={td}><span className="font-semibold">{x.total}</span> <span className="text-slate-400">{extrasText(x)}</span></td></tr>
            <tr><td className={td}>Total</td><td colSpan={hasMinutes ? 6 : 5} className={td}><span className="font-bold">{card.runs}/{card.wickets}</span> <span className="text-slate-400">({card.overs} Ov)</span> <span className="ml-2 font-bold">{inProgress ? 'CRR' : 'RR'} {card.runRate ?? '–'}</span></td></tr>
          </tbody>
        </Table>
        {card.yetToBat.length > 0 && <div className="border-t border-slate-800 px-4 py-3 text-sm"><p className="font-bold">Yet to bat:</p><p className="text-slate-400">{card.yetToBat.map((p) => p.name).join(', ')}</p></div>}
      </Card>

      <Card>
        <Table>
          <thead><tr className="border-b border-slate-800"><th className={th}>Bowlers</th><th className={th}>O</th><th className={th}>M</th><th className={th}>R</th><th className={th}>W</th><th className={th}>Eco</th>{hasWdNb && <th className={th}>Wd/Nb</th>}</tr></thead>
          <tbody>{card.bowling.map((b) => (
            <tr key={b.playerId} className="border-b border-slate-800/60 last:border-0"><td className={td + ' font-medium text-teal-300'}>{b.name}{b.current && <span className="ml-1 text-emerald-400">*</span>}</td><td className={td}>{b.overs}</td><td className={td}>{b.maidens}</td><td className={td}>{b.runs}</td><td className={td}>{b.wickets}</td><td className={td}>{b.economy != null ? b.economy.toFixed(1) : '–'}</td>{hasWdNb && <td className={td + ' text-slate-400'}>{b.wides}/{b.noBalls}</td>}</tr>
          ))}</tbody>
        </Table>
      </Card>

      {card.fallOfWickets.length > 0 && (
        <Card className="p-4 text-sm"><h4 className="mb-2 font-semibold">Fall of wickets</h4>
          <p className="text-slate-300">{card.fallOfWickets.map((f) => `${f.runs}-${f.wicketNo} (${f.name}, ${f.overs} ov)`).join(' · ')}</p></Card>
      )}
      {card.partnerships.length > 0 && (
        <Card className="p-4 text-sm"><h4 className="mb-2 font-semibold">Partnerships</h4>
          <ul className="space-y-1.5">{card.partnerships.map((p, i) => (
            <li key={i} className="flex flex-wrap items-center justify-between gap-2"><span className="text-slate-300">{p.batters.map((b: any) => `${b.name} ${b.runs}(${b.balls})`).join(' & ')}</span><span className="tabular-nums text-slate-400">{p.runs} runs, {p.balls} balls{p.endedByWicket === null ? ' · not out' : ''}</span></li>
          ))}</ul></Card>
      )}
    </div>
  );
}

export function OverByOver({ overs }: { overs: any[] }) {
  if (!overs.length) return <p className="text-sm text-slate-400">No overs bowled yet.</p>;
  return (
    <Card className="divide-y divide-slate-800">
      {[...overs].reverse().map((o) => (
        <div key={o.over} className="flex flex-wrap items-center gap-3 p-3">
          <div className="w-24 shrink-0"><p className="text-sm font-semibold">Over {o.over}</p><p className="truncate text-xs text-slate-400">{o.bowler}</p></div>
          <div className="min-w-0 flex-1"><OverStrip balls={o.balls} /></div>
          <p className="text-right text-sm tabular-nums">{o.runs} runs{o.wickets ? `, ${o.wickets} wkt` : ''}{o.maiden && <span className="ml-1 text-emerald-400">M</span>}</p>
        </div>
      ))}
    </Card>
  );
}
