import { buildMatchView } from './matchService.js';
import { Match, Team, Tournament } from './models.js';
import { isPublic } from './access.js';
import { isObjectId } from './http.js';

/**
 * Link previews. WhatsApp, Telegram and Facebook read <meta> tags from the first HTML response and never run
 * the React app, so the server writes the right title and description into index.html for match and
 * tournament links. Only public tournaments are described; everything else keeps the generic tags.
 */
export interface OgMeta { title: string; description: string }

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function injectMeta(html: string, meta: OgMeta, url: string, image?: string): string {
  const t = escapeHtml(meta.title), d = escapeHtml(meta.description), u = escapeHtml(url);
  const tags = [
    `<meta property="og:title" content="${t}" />`,
    `<meta property="og:description" content="${d}" />`,
    `<meta property="og:url" content="${u}" />`,
    ...(image ? [`<meta property="og:image" content="${escapeHtml(image)}" />`] : []),
    `<meta name="twitter:card" content="summary" />`,
  ].join('\n    ');
  return html
    .replace(/<meta property="og:title"[^>]*>\s*/i, '')
    .replace(/<meta property="og:description"[^>]*>\s*/i, '')
    // Function replacers: a "$&" in a team name must not be read as a replacement pattern.
    .replace(/<meta name="description"[^>]*>/i, () => `<meta name="description" content="${d}" />`)
    .replace(/<title>[^<]*<\/title>/i, () => `<title>${t} · CricketOS</title>`)
    .replace('</head>', () => `    ${tags}\n  </head>`);
}

export async function ogFor(path: string): Promise<OgMeta | null> {
  const m = /^\/(matches|tournaments)\/([a-f\d]{24})\/?$/i.exec(path);
  if (!m || !isObjectId(m[2])) return null;
  if (m[1] === 'tournaments') {
    const t: any = await Tournament.findById(m[2]).select('name city ground visibility status champion seasonNo startDate').lean();
    if (!t || !isPublic(t)) return null;
    let champion = '';
    if (t.champion?.teamId) {
      const team: any = await Team.findById(t.champion.teamId).select('name').lean();
      if (team) champion = ` Champions: ${team.name}.`;
    }
    return { title: `${t.name}${t.seasonNo ? ` · Season ${t.seasonNo}` : ''}`, description: `${t.ground}, ${t.city}.${champion} Fixtures, points table and live scores on CricketOS.` };
  }
  const match: any = await Match.findById(m[2]);
  if (!match) return null;
  const t: any = await Tournament.findById(match.tournamentId);
  if (!t || !isPublic(t)) return null;
  const view = await buildMatchView(match, t);
  const vs = `${view.teamA.name} vs ${view.teamB.name}`;
  const scores = view.innings.map((i) => `${i.battingTeam.shortName || i.battingTeam.name} ${i.card.runs}/${i.card.wickets} (${i.card.overs})`).join(' · ');
  const live = view.status === 'in_progress' || view.status === 'innings_break';
  const head = view.result?.text ?? (live ? `LIVE: ${view.headline}` : 'Scorecard and live updates');
  const motm = view.motm ? ` Man of the match: ${view.motm.name}.` : '';
  return { title: vs, description: `${scores ? `${scores}. ` : ''}${head}.${motm}`.replace(/\.\./g, '.') };
}
