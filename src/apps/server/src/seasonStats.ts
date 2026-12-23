/**
 * Season statistics derived from the ball ledger. Pure: feed it ledger rows, get per-player numbers back.
 * The same numbers feed the carry-over snapshot (HistoricalPerformance), the awards and the auction room.
 */

/** The parts of a stored ball event this module reads. */
export interface LedgerRow {
  matchId: string;
  inningsNo: number;
  computed: {
    kind: string;
    strikerBefore: string | null;
    nonStrikerBefore: string | null;
    bowlerId: string | null;
    batterRuns: number;
    boundaryRuns: number;
    bowlerRuns: number;
    legal: boolean;
    wicket: null | { type: string; dismissedPlayerId: string; fielderId?: string; bowlerCredited: boolean };
  };
}

export interface PlayerSeason {
  playerId: string;
  battingInnings: number; runs: number; ballsFaced: number; fours: number; sixes: number; highScore: number; notOuts: number;
  battingAverage: number; strikeRate: number;
  bowlingInnings: number; wickets: number; legalBalls: number; runsConceded: number; economy: number; bowlingAverage: number;
  bestBowling: { wickets: number; runs: number };
  catches: number; stumpings: number; runOuts: number; dismissals: number;
}

const BAT_FACED = new Set(['normal', 'noball', 'bye', 'legbye']);
const r2 = (n: number) => Math.round(n * 100) / 100;

const blank = (playerId: string): PlayerSeason => ({
  playerId, battingInnings: 0, runs: 0, ballsFaced: 0, fours: 0, sixes: 0, highScore: 0, notOuts: 0, battingAverage: 0, strikeRate: 0,
  bowlingInnings: 0, wickets: 0, legalBalls: 0, runsConceded: 0, economy: 0, bowlingAverage: 0, bestBowling: { wickets: 0, runs: 0 },
  catches: 0, stumpings: 0, runOuts: 0, dismissals: 0,
});

/**
 * `ballsPerOver` is only used for economy (The Hundred has 5-ball overs). Voided rows must already be filtered out.
 *
 * Batting average is runs per dismissal. A player who was never out has no real average, so we store their runs
 * (the usual scoreboard convention) and `notOuts` tells the reader the number is not a true average.
 */
export function reduceSeason(rows: LedgerRow[], ballsPerOver = 6): Map<string, PlayerSeason> {
  const out = new Map<string, PlayerSeason>();
  const get = (id: string) => { let p = out.get(id); if (!p) { p = blank(id); out.set(id, p); } return p; };

  // Per (player, innings) accumulators.
  const batInn = new Map<string, { runs: number; out: boolean }>(); // key player|match|innings
  const bowlInn = new Map<string, { wickets: number; runs: number }>();
  const bestSeen = new Map<string, { wickets: number; runs: number }>();
  const key = (...p: (string | number)[]) => p.join('|');

  for (const r of rows) {
    const c = r.computed;
    if (!c) continue;
    const inn = `${r.matchId}|${r.inningsNo}`;
    for (const id of [c.strikerBefore, c.nonStrikerBefore]) {
      if (id && !batInn.has(key(id, inn))) batInn.set(key(id, inn), { runs: 0, out: false });
    }
    if (c.strikerBefore) {
      const p = get(c.strikerBefore);
      const b = batInn.get(key(c.strikerBefore, inn))!;
      p.runs += c.batterRuns; b.runs += c.batterRuns;
      if (BAT_FACED.has(c.kind)) p.ballsFaced += 1;
      if (c.boundaryRuns && c.batterRuns === 4) p.fours += 1;
      if (c.boundaryRuns && c.batterRuns === 6) p.sixes += 1;
    }
    if (c.bowlerId) {
      const p = get(c.bowlerId);
      const k = key(c.bowlerId, inn);
      const b = bowlInn.get(k) ?? { wickets: 0, runs: 0 };
      if (c.legal) p.legalBalls += 1;
      p.runsConceded += c.bowlerRuns; b.runs += c.bowlerRuns;
      if (c.wicket?.bowlerCredited) { p.wickets += 1; b.wickets += 1; }
      bowlInn.set(k, b);
    }
    const w = c.wicket;
    if (w) {
      const gone = batInn.get(key(w.dismissedPlayerId, inn));
      if (gone) gone.out = true; else batInn.set(key(w.dismissedPlayerId, inn), { runs: 0, out: true });
      if (w.type === 'caught' && w.fielderId) get(w.fielderId).catches += 1;
      else if (w.type === 'caught_and_bowled' && c.bowlerId) get(c.bowlerId).catches += 1;
      else if (w.type === 'stumped' && w.fielderId) get(w.fielderId).stumpings += 1;
      else if (w.type === 'run_out' && w.fielderId) get(w.fielderId).runOuts += 1;
    }
  }

  const outsOf = new Map<string, number>();
  for (const [k, b] of batInn) {
    const id = k.split('|')[0];
    const p = get(id);
    p.battingInnings += 1;
    p.highScore = Math.max(p.highScore, b.runs);
    if (b.out) outsOf.set(id, (outsOf.get(id) ?? 0) + 1); else p.notOuts += 1;
  }
  for (const [k, b] of bowlInn) {
    const p = get(k.split('|')[0]);
    const seen = bestSeen.get(p.playerId);
    p.bowlingInnings += 1;
    // Best figures: most wickets, then fewest runs.
    if (!seen || b.wickets > seen.wickets || (b.wickets === seen.wickets && b.runs < seen.runs)) bestSeen.set(p.playerId, { wickets: b.wickets, runs: b.runs });
    p.bestBowling = bestSeen.get(p.playerId)!;
  }
  for (const p of out.values()) {
    const outs = outsOf.get(p.playerId) ?? 0;
    p.battingAverage = outs ? r2(p.runs / outs) : p.runs;
    p.strikeRate = p.ballsFaced ? r2((p.runs / p.ballsFaced) * 100) : 0;
    p.economy = p.legalBalls ? r2(p.runsConceded / (p.legalBalls / ballsPerOver)) : 0;
    p.bowlingAverage = p.wickets ? r2(p.runsConceded / p.wickets) : 0;
    p.dismissals = p.catches + p.stumpings + p.runOuts;
  }
  return out;
}

// ---------------------------------------------------------------- awards
export const AWARD_TITLES: Record<string, string> = {
  orange_cap: 'Orange Cap · Most runs',
  purple_cap: 'Purple Cap · Most wickets',
  most_sixes: 'Most sixes',
  best_strike_rate: 'Best strike rate',
  best_economy: 'Best economy',
  best_fielder: 'Best fielder',
  player_of_tournament: 'Player of the Tournament',
};

/** Minimums so one lucky cameo cannot win a rate award. 24 balls = 4 overs batting, 12 balls = 2 overs bowling. */
export const QUALIFY = { ballsFaced: 24, legalBalls: 12 };

export interface AwardWinner { key: string; title: string; playerId: string; value: number; detail: string }

export function computeAwards(stats: PlayerSeason[], q = QUALIFY): AwardWinner[] {
  const wins: AwardWinner[] = [];
  const best = (list: PlayerSeason[], better: (a: PlayerSeason, b: PlayerSeason) => number) => (list.length ? [...list].sort(better)[0] : null);
  const add = (key: string, p: PlayerSeason | null, value: number, detail: string) => { if (p) wins.push({ key, title: AWARD_TITLES[key], playerId: p.playerId, value, detail }); };

  const bat = best(stats.filter((s) => s.runs > 0), (a, b) => b.runs - a.runs || a.ballsFaced - b.ballsFaced);
  add('orange_cap', bat, bat?.runs ?? 0, bat ? `${bat.runs} runs in ${bat.battingInnings} inns` : '');
  const bowl = best(stats.filter((s) => s.wickets > 0), (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);
  add('purple_cap', bowl, bowl?.wickets ?? 0, bowl ? `${bowl.wickets} wickets, economy ${bowl.economy}` : '');
  const six = best(stats.filter((s) => s.sixes > 0), (a, b) => b.sixes - a.sixes || b.runs - a.runs);
  add('most_sixes', six, six?.sixes ?? 0, six ? `${six.sixes} sixes` : '');
  const sr = best(stats.filter((s) => s.ballsFaced >= q.ballsFaced && s.runs > 0), (a, b) => b.strikeRate - a.strikeRate || b.runs - a.runs);
  add('best_strike_rate', sr, sr?.strikeRate ?? 0, sr ? `${sr.strikeRate} off ${sr.ballsFaced} balls` : '');
  const eco = best(stats.filter((s) => s.legalBalls >= q.legalBalls), (a, b) => a.economy - b.economy || b.wickets - a.wickets);
  add('best_economy', eco, eco?.economy ?? 0, eco ? `${eco.economy} runs an over` : '');
  const fld = best(stats.filter((s) => s.dismissals > 0), (a, b) => b.dismissals - a.dismissals || b.catches - a.catches);
  add('best_fielder', fld, fld?.dismissals ?? 0, fld ? `${fld.catches} catches, ${fld.stumpings} stumpings, ${fld.runOuts} run-outs` : '');
  return wins;
}

// ---------------------------------------------------------------- man of the match
/** A transparent points score for suggesting man of the match. The organizer or scorer makes the final call. */
export function impactPoints(s: Pick<PlayerSeason, 'runs' | 'wickets' | 'dismissals' | 'sixes' | 'fours'>): number {
  return s.runs + s.wickets * 25 + s.dismissals * 10 + s.sixes * 2 + s.fours;
}

export interface MotmCandidate { playerId: string; points: number; summary: string }

/** Rank everyone who took part in one match. `rows` are that match's ledger rows only. */
export function suggestMotm(rows: LedgerRow[], winners?: Set<string>, ballsPerOver = 6, limit = 3): MotmCandidate[] {
  const season = reduceSeason(rows, ballsPerOver);
  return [...season.values()]
    .map((s) => {
      const parts: string[] = [];
      if (s.battingInnings && (s.runs || s.ballsFaced)) parts.push(`${s.runs}${s.notOuts ? '*' : ''} (${s.ballsFaced})`);
      if (s.legalBalls) parts.push(`${s.wickets}/${s.runsConceded}`);
      if (s.dismissals) parts.push(`${s.dismissals} fielding`);
      // A small nudge towards the winning side breaks near-ties, never overrules a big performance.
      const bonus = winners?.has(s.playerId) ? 5 : 0;
      return { playerId: s.playerId, points: impactPoints(s) + bonus, summary: parts.join(' · ') };
    })
    .filter((c) => c.points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, limit);
}
