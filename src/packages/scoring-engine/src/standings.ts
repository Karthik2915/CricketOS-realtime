import { round } from './format.js';

export interface StandingsInput {
  /** One entry per finished match. */
  matches: {
    teamA: string;
    teamB: string;
    /** Scheduled overs per side (innings length). */
    overs: number;
    ballsPerOver: number;
    status: 'completed' | 'abandoned';
    winnerTeamId?: string | null;
    tie?: boolean;
    innings: { teamId: string; runs: number; wickets: number; legalBalls: number; allOut: boolean }[];
  }[];
  points?: { win: number; tie: number; noResult: number };
}

export interface StandingRow {
  teamId: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  noResult: number;
  points: number;
  runsFor: number;
  ballsFaced: number;
  runsAgainst: number;
  ballsBowled: number;
  nrr: number;
}

export const DEFAULT_POINTS = { win: 2, tie: 1, noResult: 1 };

/**
 * Points table with net run rate. An all-out innings counts as the full quota of overs for NRR,
 * the usual convention, so a side cannot improve its rate by being bowled out cheaply.
 */
export function buildStandings(input: StandingsInput, teamIds: string[]): StandingRow[] {
  const pts = input.points ?? DEFAULT_POINTS;
  const rows = new Map<string, StandingRow>();
  for (const id of teamIds) {
    rows.set(id, { teamId: id, played: 0, won: 0, lost: 0, tied: 0, noResult: 0, points: 0, runsFor: 0, ballsFaced: 0, runsAgainst: 0, ballsBowled: 0, nrr: 0 });
  }
  const row = (id: string) => rows.get(id);

  for (const m of input.matches) {
    const a = row(m.teamA), b = row(m.teamB);
    if (!a || !b) continue;
    a.played += 1; b.played += 1;
    if (m.status === 'abandoned') {
      a.noResult += 1; b.noResult += 1; a.points += pts.noResult; b.points += pts.noResult;
      continue;
    }
    if (m.tie || !m.winnerTeamId) {
      a.tied += 1; b.tied += 1; a.points += pts.tie; b.points += pts.tie;
    } else {
      const w = m.winnerTeamId === m.teamA ? a : b;
      const l = w === a ? b : a;
      w.won += 1; w.points += pts.win; l.lost += 1;
    }
    const quota = m.overs * m.ballsPerOver;
    for (const inn of m.innings) {
      const bat = row(inn.teamId);
      const bowlTeam = inn.teamId === m.teamA ? b : a;
      if (!bat) continue;
      const balls = inn.allOut ? quota : inn.legalBalls;
      bat.runsFor += inn.runs; bat.ballsFaced += balls;
      bowlTeam.runsAgainst += inn.runs; bowlTeam.ballsBowled += balls;
    }
  }

  const list = [...rows.values()];
  for (const r of list) {
    const forRate = r.ballsFaced ? r.runsFor / r.ballsFaced : 0;
    const againstRate = r.ballsBowled ? r.runsAgainst / r.ballsBowled : 0;
    // NRR is quoted per over; six balls per over is the reporting convention for every format.
    r.nrr = round((forRate - againstRate) * 6, 3);
  }
  return list.sort((x, y) => y.points - x.points || y.nrr - x.nrr || y.won - x.won || x.teamId.localeCompare(y.teamId));
}
