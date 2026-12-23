import { Link } from 'react-router-dom';
import { Chip } from './ui';

export const AWARD_TITLES: Record<string, string> = {
  orange_cap: 'Orange Cap', purple_cap: 'Purple Cap', most_sixes: 'Most sixes', best_strike_rate: 'Best strike rate',
  best_economy: 'Best economy', best_fielder: 'Best fielder', player_of_tournament: 'Player of the Tournament',
};

/** "PPL 4" + season 4 -> "PPL 4"; "PPL" + season 1 -> "PPL 1"; "Summer Cup" + season 2 -> "Summer Cup · Season 2". */
export function seasonTitle(name: string, seasonNo?: number | null): string {
  if (!seasonNo) return name;
  if (new RegExp(`(^|\\s)${seasonNo}$`).test(name.trim())) return name;
  return /^[A-Za-z]{2,6}$/.test(name.trim()) ? `${name} ${seasonNo}` : `${name} · Season ${seasonNo}`;
}

const fmt = (v: unknown) => (v === null || v === undefined || v === '' ? '–' : String(v));

/** Headline numbers for a player across every earlier season. */
export function CareerStrip({ career, dense = false }: { career: any; dense?: boolean }) {
  const items: [string, unknown][] = [
    ['Seasons', career.seasons], ['Titles', career.titles], ['Runs', career.runs], ['High score', career.highScore || '–'],
    ['Bat avg', career.battingAverage], ['Strike rate', career.strikeRate], ['Wickets', career.wickets],
    ['Best', career.bestBowling ? `${career.bestBowling.wickets}/${career.bestBowling.runs}` : null], ['Economy', career.economy], ['Catches', career.catches], ['Man of match', career.motm],
  ];
  return (
    <div>
      <div className={`grid gap-2 ${dense ? 'grid-cols-4 sm:grid-cols-6' : 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-6'}`}>
        {items.map(([k, v]) => <div key={k} className="rounded-lg bg-slate-950 p-2 text-center"><p className="text-[10px] uppercase tracking-wide text-slate-500">{k}</p><p className="font-semibold tabular-nums">{fmt(v)}</p></div>)}
      </div>
      {career.partial && <p className="mt-1.5 text-[11px] text-slate-500">Averages, strike rate and economy only count seasons scored ball by ball here. Older entered seasons add to totals only.</p>}
    </div>
  );
}

/** One earlier season: where he played, whether the team won the title, and the numbers. */
export function SeasonLine({ h }: { h: any }) {
  const cells: [string, unknown][] = [
    ['Mat', h.matches || null], ['Runs', h.runs], ['Avg', h.battingAverage], ['SR', h.strikeRate], ['HS', h.highScore || null],
    ['Wkts', h.wickets], ['Eco', h.economy], ['Bowl avg', h.bowlingAverage], ['Best', h.bestBowling ? `${h.bestBowling.wickets}/${h.bestBowling.runs}` : null], ['Catches', h.catches], ['MoM', h.motm || null],
  ];
  return (
    <div className="space-y-2">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300">
        <span className="font-medium">{seasonTitle(h.tournamentName ?? '', h.season)}</span>
        <span>· {h.previousTeam ?? 'Team unknown'}</span>
        <span>· Captain {h.previousCaptain || '—'}</span>
        {h.champion && <Chip tone="amber">🏆 Champions</Chip>}
        {(h.awards ?? []).map((a: string) => <Chip key={a} tone="emerald">{AWARD_TITLES[a] ?? a}</Chip>)}
      </p>
      <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-11">
        {cells.map(([k, v]) => <div key={k} className="rounded-lg bg-slate-950 p-1.5"><p className="text-[10px] text-slate-500">{k}</p><p className="text-sm font-semibold tabular-nums">{fmt(v)}</p></div>)}
      </div>
    </div>
  );
}

export const PlayerLink = ({ id, name }: { id: string; name: string }) => <Link className="underline decoration-slate-600 hover:text-emerald-300" to={`/players/${id}`}>{name}</Link>;
