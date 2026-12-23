import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { matchOutcome } from '@cricketos/scoring-engine';
import { config } from './config.js';
import { Innings, League, Match, Player, Team, Tournament } from './models.js';
import { checkManual, manualTotals } from './manualCard.js';
import { paradiseMatches } from './paradiseCupData.js';
import { normalize } from './util.js';

/**
 * Adds the league matches of Paradise Youth Star Cup season 1 from their scorecards (see paradiseCupData.ts).
 * Run `npm run import:paradise-cup` first (it creates the tournament, teams and players). Safe to run again.
 */
await mongoose.connect(config.MONGO_URI);
try {
  const t: any = await Tournament.findOne({ name: 'Paradise Youth Star Cup', startDate: { $gte: new Date('2026-09-27T00:00:00+05:30'), $lt: new Date('2026-09-28T00:00:00+05:30') } });
  if (!t) throw new Error('Tournament not found. Run the Paradise Cup import first.');

  // Mark it as season 1 of its league, so next season carries on from here.
  if (!t.leagueId) {
    const league = await League.create({ name: t.name, organizerUserId: t.organizerUserId });
    t.leagueId = league._id;
  }
  t.seasonNo = 1;
  await t.save();

  for (const match1 of paradiseMatches) {
    const teams: any[] = await Team.find({ tournamentId: t._id, name: { $in: match1.teams } });
    const team = (n: string) => { const x = teams.find((q) => q.name === n); if (!x) throw new Error(`Team "${n}" not found in the tournament`); return x; };
    const [a, b] = [team(match1.teams[0]), team(match1.teams[1])];

    const missing: string[] = [];
    const idOf = new Map<string, string>();
    const wanted = new Set(match1.innings.flatMap((i) => [...i.batting.map((x) => x.name), ...(i.yetToBat ?? []), ...i.bowling.map((x) => x.name)]));
    for (const n of wanted) {
      const p: any = await Player.findOne({ normalizedName: normalize(n), mergedInto: { $exists: false } });
      if (p) idOf.set(n, String(p._id)); else missing.push(n);
    }
    if (missing.length) throw new Error(`These players were not found: ${missing.join(', ')}`);

    // innings[0] is played by team A (The Invincibles), innings[1] by team B.
    const built = match1.innings.map((inn) => ({
      batting: inn.batting.map((x) => ({ playerId: idOf.get(x.name)!, runs: x.runs, balls: x.balls, fours: x.fours, sixes: x.sixes, minutes: x.minutes, dismissal: x.dismissal, out: x.out, tag: x.tag })),
      yetToBat: (inn.yetToBat ?? []).map((n) => idOf.get(n)!),
      bowling: inn.bowling.map((x) => ({ playerId: idOf.get(x.name)!, legalBalls: x.legalBalls, maidens: x.maidens, runs: x.runs, wickets: x.wickets, wides: x.wides, noBalls: x.noBalls })),
      extras: inn.extras,
    }));
    const problems = built.flatMap((m, i) => checkManual(m).map((p) => `Innings ${i + 1}: ${p}`));
    if (problems.length) throw new Error(`The scorecard does not add up:\n- ${problems.join('\n- ')}`);

    const tot = built.map((m) => manualTotals(m));
    const maxWickets = match1.playersPerSide - 1;
    const totalBalls = match1.overs * 6;
    const outcome = matchOutcome(
      { teamId: String(a._id), runs: tot[0].runs, wickets: tot[0].wickets, legalBalls: tot[0].legalBalls, completed: true },
      { teamId: String(b._id), runs: tot[1].runs, wickets: tot[1].wickets, legalBalls: tot[1].legalBalls, completed: true },
      { [String(a._id)]: a.name, [String(b._id)]: b.name }, totalBalls, maxWickets, 6,
    );

    const fixtureKey = crypto.createHash('sha256').update(`${t._id}|manual|${match1.label}`).digest('hex');
    const fields = {
      tournamentId: t._id, teamA: a._id, teamB: b._id, ground: t.ground, overs: match1.overs, playersPerSide: match1.playersPerSide,
      ...(match1.playedAt ? { scheduledAt: new Date(match1.playedAt) } : {}),
      status: 'completed', stage: match1.stage ?? 'league', label: match1.label, manual: true,
      result: { winnerTeamId: outcome.winnerTeamId ?? undefined, tie: outcome.tie, marginType: outcome.marginType ?? undefined, margin: outcome.margin ?? undefined, ballsLeft: outcome.ballsLeft ?? undefined, text: outcome.text },
    };
    const m: any = await Match.findOneAndUpdate({ fixtureKey }, { $set: fields, $setOnInsert: { fixtureKey }, $inc: { version: 1 } }, { upsert: true, new: true });

    const sides = [[a, b], [b, a]];
    for (let i = 0; i < 2; i++) {
      const rules = { ballsPerOver: 6, endSwapEveryOvers: 1, declaredCountsAsLegalBall: false, widePenalty: 1, noBallPenalty: 1, maxWickets, maxOvers: match1.overs, freeHitOnNoBall: false, ...(i === 1 ? { target: tot[0].runs + 1 } : {}) };
      const state = { runs: tot[i].runs, wickets: tot[i].wickets, legalBalls: tot[i].legalBalls, deliveries: tot[i].legalBalls, striker: null, nonStriker: null, bowler: null, lastOverBowler: null, needsNewBatter: false, needsNewBowler: false, completed: true, seen: [] };
      await Innings.updateOne({ matchId: m._id, inningsNo: i + 1 }, { $set: { battingTeam: sides[i][0]._id, bowlingTeam: sides[i][1]._id, rules, state, manual: built[i] } }, { upsert: true });
    }
    console.log(`${match1.label}: ${a.name} ${tot[0].runs}/${tot[0].wickets} (${tot[0].overs}) v ${b.name} ${tot[1].runs}/${tot[1].wickets} (${tot[1].overs}). ${outcome.text}. Match ${m._id}`);
    console.log(`Assumed: ${match1.overs}-over innings, ${match1.playersPerSide} a side, date ${match1.playedAt ?? 'not set'}. Edit src/paradiseCupData.ts and run again to change.`);
  }
} finally { await mongoose.disconnect(); }
