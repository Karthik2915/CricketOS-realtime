import { League, Tournament } from './models.js';
import { cached } from './stats.js';
import { escapeRe, normalize } from './util.js';

/** Lower-case, no spaces or punctuation: "PPL 4" and "ppl4" compare equal. */
const squash = (s: string) => normalize(s).replace(/ /g, '');

/** Initials of a multi-word name ("Paradise Premier League" -> "ppl"). Numbers are skipped; one-word names have none. */
export function initials(name: string): string {
  const words = normalize(name).split(' ').filter((w) => w && !/^\d+$/.test(w));
  return words.length >= 2 ? words.map((w) => w[0]).join('') : '';
}

export interface SearchableTournament { name: string; seasonNo?: number | null; leagueName?: string | null }

/**
 * Does a search text find this tournament? A season is found by its own name ("PPL 3"), by its league's name,
 * by the league initials ("ppl" finds "Paradise Premier League" seasons) and by league plus season number ("ppl3", "ppl 3").
 */
export function matchesTournament(query: string, t: SearchableTournament): boolean {
  const q = squash(query);
  if (q.length < 2) return false;
  const season = t.seasonNo ? String(t.seasonNo) : '';
  const league = t.leagueName ?? '';
  // A text that ends in a number must not stop in the middle of a longer one ("ppl1" is not "ppl10").
  const has = (hay: string) => new RegExp(escapeRe(q) + (/\d$/.test(q) ? '(?!\\d)' : '')).test(hay);
  if (has(squash(t.name))) return true;
  if (league && has(squash(league))) return true;
  const short = [initials(t.name), initials(league)].filter(Boolean);
  const keys = [league ? squash(league) + season : '', ...short, ...(season ? short.map((s) => s + season) : [])].filter(Boolean);
  // A text ending in a number names one season ("ppl1" is not "ppl10"); otherwise any key that begins with it matches.
  return keys.some((k) => (/\d$/.test(q) ? k === q : k.startsWith(q)));
}

/** Ids of public tournaments a search text finds. Short cache: the list of names is tiny. */
export async function searchTournamentIds(query: string): Promise<string[]> {
  const rows = await cached<(SearchableTournament & { id: string })[]>('searchableTournaments', 10_000, async () => {
    const [tournaments, leagues]: any[] = await Promise.all([
      Tournament.find({ visibility: { $ne: 'private' }, status: { $ne: 'draft' } }).select('name leagueId seasonNo').lean(),
      League.find().select('name').lean(),
    ]);
    const ln = new Map<string, string>(leagues.map((l: any) => [String(l._id), l.name as string]));
    return tournaments.map((t: any) => ({ id: String(t._id), name: t.name as string, seasonNo: t.seasonNo as number | undefined, leagueName: t.leagueId ? ln.get(String(t.leagueId)) ?? null : null }));
  });
  return rows.filter((t) => matchesTournament(query, t)).slice(0, 500).map((t) => t.id);
}
