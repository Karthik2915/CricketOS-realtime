import { buildStandings } from '@cricketos/scoring-engine';
import { Innings, Match, Team } from './models.js';

/** Points table for one tournament: 2 for a win, 1 each for a tie or no result, ranked by points then net run rate. */
export async function tournamentStandings(tournamentId: unknown) {
  const [teams, ms]: any[] = await Promise.all([
    Team.find({ tournamentId }).select('name shortName').lean(),
    // Playoff matches do not count towards the league table.
    Match.find({ tournamentId, status: { $in: ['completed', 'abandoned'] }, stage: { $in: ['league', null] } }).sort({ scheduledAt: 1 }).lean(),
  ]);
  const inns: any[] = await Innings.find({ matchId: { $in: ms.map((m: any) => m._id) } }).lean();
  const rows = buildStandings({
    matches: ms.map((m: any) => {
      const mine = inns.filter((i) => String(i.matchId) === String(m._id));
      const bpo = mine[0]?.rules?.ballsPerOver ?? 6;
      return {
        teamA: String(m.teamA), teamB: String(m.teamB), overs: mine[0]?.rules?.maxOvers ?? m.overs, ballsPerOver: bpo,
        status: m.status === 'abandoned' ? 'abandoned' as const : 'completed' as const,
        winnerTeamId: m.result?.winnerTeamId ? String(m.result.winnerTeamId) : null, tie: !!m.result?.tie,
        innings: mine.map((i) => ({ teamId: String(i.battingTeam), runs: i.state?.runs ?? 0, wickets: i.state?.wickets ?? 0, legalBalls: i.state?.legalBalls ?? 0, allOut: (i.state?.wickets ?? 0) >= (i.rules?.maxWickets ?? 10) })),
      };
    }),
  }, teams.map((x: any) => String(x._id)));
  const info = new Map<string, any>(teams.map((x: any) => [String(x._id), x]));
  const form = (id: string) => ms.filter((m: any) => [String(m.teamA), String(m.teamB)].includes(id) && m.status === 'completed').slice(-5)
    .map((m: any) => (m.result?.tie ? 'T' : String(m.result?.winnerTeamId) === id ? 'W' : 'L'));
  return rows.map((r, i) => ({ position: i + 1, ...r, name: info.get(r.teamId)?.name as string, shortName: info.get(r.teamId)?.shortName as string | undefined, form: form(r.teamId) }));
}
