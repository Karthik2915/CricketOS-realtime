import { Schema, model, Types } from 'mongoose';

const ts = { timestamps: true };

export const ROLES = ['admin', 'organizer', 'captain', 'scorer', 'umpire', 'player', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const User = model(
  'User',
  new Schema(
    {
      name: { type: String, required: true, trim: true },
      email: { type: String, required: true, unique: true, lowercase: true },
      passwordHash: { type: String, required: true, select: false },
      platformRole: { type: String, enum: ['admin', 'user'], default: 'user' },
      playerId: { type: Types.ObjectId, ref: 'Player' },
      refreshTokenHashes: { type: [String], default: [], select: false },
      /** Recently rotated refresh tokens: a second tab racing the rotation is not mistaken for token theft. */
      refreshGrace: { type: [{ hash: String, until: Date, _id: false }], default: [], select: false },
      /** SHA-256 of the emailed password-reset token (single use, short-lived). */
      passwordResetHash: { type: String, select: false, index: true, sparse: true },
      passwordResetExpires: { type: Date, select: false },
    },
    ts,
  ),
);

/** Canonical, tournament-independent identity. */
export const Player = model(
  'Player',
  new Schema(
    {
      fullName: { type: String, required: true },
      normalizedName: { type: String, required: true, index: true },
      dob: Date,
      role: { type: String, enum: ['batter', 'bowler', 'allrounder', 'keeper'] },
      battingStyle: String,
      bowlingStyle: String,
      verified: { type: Boolean, default: false },
      mergedInto: { type: Types.ObjectId, ref: 'Player' },
    },
    ts,
  ),
);

/** One small JPEG (data URL, resized in the browser) per player, kept apart so player queries stay light. Used on auction cards. */
export const PlayerPhoto = model(
  'PlayerPhoto',
  new Schema(
    {
      playerId: { type: Types.ObjectId, ref: 'Player', required: true, unique: true },
      data: { type: String, required: true },
      uploadedBy: { type: Types.ObjectId, ref: 'User' },
    },
    ts,
  ),
);

/** A league that runs season after season. Seasons are Tournaments that share a leagueId. */
export const League = model(
  'League',
  new Schema(
    {
      name: { type: String, required: true, trim: true },
      organizerUserId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    },
    ts,
  ),
);

export const Tournament = model(
  'Tournament',
  new Schema(
    {
      name: { type: String, required: true, trim: true },
      description: { type: String, maxlength: 2000 },
      city: { type: String, required: true },
      ground: { type: String, required: true },
      organizerUserId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
      organizerName: String,
      organizerContact: { type: String, select: false }, // private by default
      category: { type: String, enum: ['open', 'corporate', 'community', 'school', 'other', 'series', 'college', 'university'], default: 'open' },
      ballType: { type: String, enum: ['tennis', 'leather', 'other'], default: 'tennis' },
      pitchType: { type: String, enum: ['rough', 'cement', 'turf', 'astroturf', 'matting'], default: 'turf' },
      oversPerInnings: { type: Number, default: 20, min: 1, max: 100 },
      format: { type: String, enum: ['limited_overs', 'box_cricket', 'pair_cricket', 'test', 'the_hundred'], default: 'limited_overs' },
      startDate: Date,
      endDate: Date,
      timezone: { type: String, default: 'Asia/Kolkata' },
      visibility: { type: String, enum: ['public', 'private'], default: 'public' },
      status: { type: String, enum: ['draft', 'active', 'completed'], default: 'draft' },
      auctionEnabled: { type: Boolean, default: false },
      /** After a no-ball the next ball is a free hit (only run-outs can dismiss). */
      freeHitOnNoBall: { type: Boolean, default: false },
      captainCount: { type: Number, min: 2, max: 32 }, // how many captains/teams the organizer expects
      /** Season chain: every season of one league shares a leagueId; seasonNo counts 1, 2, 3... */
      leagueId: { type: Types.ObjectId, ref: 'League', index: true },
      seasonNo: { type: Number, min: 1 },
      previousSeasonId: { type: Types.ObjectId, ref: 'Tournament' },
      /** Season winner and runner-up. Suggested from the final / points table, confirmed by the organizer. */
      champion: { teamId: { type: Types.ObjectId, ref: 'Team' }, runnerUpTeamId: { type: Types.ObjectId, ref: 'Team' }, decidedBy: { type: String, enum: ['final', 'table', 'organizer'] } },
      /** Organizer's pick for Player of the Tournament (the other awards are computed from the ledger). */
      playerOfTournamentId: { type: Types.ObjectId, ref: 'Player' },
      /** Set when the season's stats were frozen into HistoricalPerformance. */
      statsSnapshotAt: Date,
      officials: [{ userId: { type: Types.ObjectId, ref: 'User' }, role: { type: String, enum: ['scorer', 'umpire'] }, _id: false }],
    },
    ts,
  ).index({ visibility: 1, status: 1, startDate: 1 }).index({ name: 'text' }),
);

export const Team = model(
  'Team',
  new Schema(
    {
      tournamentId: { type: Types.ObjectId, ref: 'Tournament', required: true, index: true },
      name: { type: String, required: true },
      shortName: String,
      captainUserId: { type: Types.ObjectId, ref: 'User' },
      captainName: String, // historical/imported captain when no platform account exists
      squad: [{ type: Types.ObjectId, ref: 'Player' }],
      purse: { type: Number, default: 0 },
      /** Look of the team's auction cards (key from CARD_THEME_KEYS). Each team in a tournament has its own. */
      cardTheme: String,
    },
    ts,
  ).index({ tournamentId: 1, name: 1 }, { unique: true }).index({ tournamentId: 1, cardTheme: 1 }, { unique: true, partialFilterExpression: { cardTheme: { $type: 'string' } } }).index({ squad: 1 }).index({ captainUserId: 1 }),
);

/** Immutable per-player tournament snapshots imported from earlier tournaments. */
export const HistoricalPerformance = model(
  'HistoricalPerformance',
  new Schema({
    tournamentId: { type: Types.ObjectId, ref: 'Tournament', required: true, index: true },
    playerId: { type: Types.ObjectId, ref: 'Player', required: true, index: true },
    teamId: { type: Types.ObjectId, ref: 'Team', required: true },
    battingInnings: { type: Number, default: 0 }, runs: { type: Number, default: 0 }, battingAverage: { type: Number, default: 0 }, strikeRate: { type: Number, default: 0 },
    bowlingInnings: { type: Number, default: 0 }, wickets: { type: Number, default: 0 }, economy: { type: Number, default: 0 }, bowlingAverage: { type: Number, default: 0 },
    dismissals: { type: Number, default: 0 }, catches: { type: Number, default: 0 },
    // Added for season carry-over (all optional so earlier imports stay valid).
    matches: { type: Number, default: 0 }, highScore: { type: Number, default: 0 }, notOuts: { type: Number, default: 0 },
    fours: { type: Number, default: 0 }, sixes: { type: Number, default: 0 }, ballsFaced: { type: Number, default: 0 },
    legalBalls: { type: Number, default: 0 }, runsConceded: { type: Number, default: 0 },
    bestBowling: { wickets: { type: Number, default: 0 }, runs: { type: Number, default: 0 } },
    motm: { type: Number, default: 0 },
    /** Award keys earned that season, e.g. orange_cap, purple_cap, player_of_tournament. */
    awards: { type: [String], default: [] },
    /** Whether this player's team won the title that season. */
    champion: { type: Boolean, default: false },
    source: { type: String, enum: ['import', 'ledger'], default: 'import' },
  }, ts).index({ tournamentId: 1, playerId: 1 }, { unique: true }),
);

export const Invitation = model(
  'Invitation',
  new Schema(
    {
      tournamentId: { type: Types.ObjectId, ref: 'Tournament', required: true, index: true },
      teamId: { type: Types.ObjectId, ref: 'Team' },
      role: { type: String, enum: ['captain', 'scorer', 'umpire'], required: true },
      tokenHash: { type: String, required: true, unique: true },
      expiresAt: { type: Date, required: true },
      status: { type: String, enum: ['pending', 'accepted', 'revoked'], default: 'pending' },
      recipientEmail: String,
    },
    ts,
  ),
);

export const Match = model(
  'Match',
  new Schema(
    {
      tournamentId: { type: Types.ObjectId, ref: 'Tournament', required: true, index: true },
      teamA: { type: Types.ObjectId, ref: 'Team', required: true },
      teamB: { type: Types.ObjectId, ref: 'Team', required: true },
      scheduledAt: Date,
      ground: String,
      overs: { type: Number, default: 20 },
      status: {
        type: String,
        enum: ['draft', 'scheduled', 'ready', 'in_progress', 'innings_break', 'completed', 'postponed', 'abandoned', 'cancelled'],
        default: 'scheduled',
      },
      scorers: [{ type: Types.ObjectId, ref: 'User' }],
      /** Players per side for this match (box cricket may be 6 a side). Limits the wickets available. Defaults to the batting squad size. */
      playersPerSide: { type: Number, min: 2, max: 11 },
      result: {
        winnerTeamId: { type: Types.ObjectId, ref: 'Team' },
        tie: Boolean,
        marginType: { type: String, enum: ['runs', 'wickets'] },
        margin: Number,
        ballsLeft: Number,
        text: String,
        reason: String, // for abandoned / no-result matches
      },
      toss: {
        winner: { type: Types.ObjectId, ref: 'Team' },
        decision: { type: String, enum: ['bat', 'bowl'] },
        coin: { type: String, enum: ['heads', 'tails'] },
        recordedBy: { type: Types.ObjectId, ref: 'User' },
        recordedAt: Date,
      },
      /** True for a past match entered from its scorecard instead of being scored ball by ball. */
      manual: Boolean,
      /** League matches vs playoff stages. */
      stage: { type: String, enum: ['league', 'semi', 'final'], default: 'league' },
      label: String, // e.g. "Semi-final 1"
      /** Man of the match, chosen by the organizer or scorer once the match is completed. */
      motm: { playerId: { type: Types.ObjectId, ref: 'Player' }, by: { type: Types.ObjectId, ref: 'User' }, at: Date },
      version: { type: Number, default: 0 }, // bumps on every state change
      fixtureKey: { type: String, unique: true, sparse: true }, // blocks duplicate fixtures
    },
    ts,
  ).index({ status: 1, updatedAt: -1 }).index({ scorers: 1, status: 1 }).index({ tournamentId: 1, scheduledAt: 1 }),
);

/** Append-only ledger. Corrections void an event; they never delete it. */
export const BallEventModel = model(
  'BallEvent',
  new Schema(
    {
      matchId: { type: Types.ObjectId, ref: 'Match', required: true },
      inningsNo: { type: Number, required: true },
      seq: { type: Number, required: true },
      idempotencyKey: { type: String, required: true },
      entry: { type: String, enum: ['delivery', 'new_batter', 'new_bowler', 'retire', 'end_innings'], default: 'delivery' },
      payload: Schema.Types.Mixed, // DeliveryInput | {playerId,end} | {bowlerId}
      computed: Schema.Types.Mixed, // BallEvent from engine
      scorerId: { type: Types.ObjectId, ref: 'User' },
      voided: { type: Boolean, default: false },
      voidReason: String,
      voidedBy: { type: Types.ObjectId, ref: 'User' },
    },
    ts,
  )
    .index({ matchId: 1, inningsNo: 1, seq: 1 }, { unique: true })
    .index({ matchId: 1, idempotencyKey: 1 }, { unique: true })
    // Career stats and leaderboards scan by batter / bowler.
    .index({ voided: 1, entry: 1, 'computed.strikerBefore': 1 })
    .index({ voided: 1, entry: 1, 'computed.bowlerId': 1 })
    .index({ voided: 1, entry: 1, 'computed.wicket.dismissedPlayerId': 1 }),
);

export const Innings = model(
  'Innings',
  new Schema(
    {
      matchId: { type: Types.ObjectId, ref: 'Match', required: true },
      inningsNo: { type: Number, required: true },
      battingTeam: { type: Types.ObjectId, ref: 'Team', required: true },
      bowlingTeam: { type: Types.ObjectId, ref: 'Team', required: true },
      opening: { striker: String, nonStriker: String, bowler: String },
      /** Rules frozen when the innings starts (wickets available, target), so later squad edits cannot change a live innings. */
      rules: Schema.Types.Mixed,
      state: Schema.Types.Mixed, // cached InningsState, rebuildable from ledger
      /** A scorecard entered after the fact (no ball-by-ball ledger). See manualCard.ts. */
      manual: Schema.Types.Mixed,
    },
    ts,
  ).index({ matchId: 1, inningsNo: 1 }, { unique: true }),
);

export const Auction = model(
  'Auction',
  new Schema(
    {
      tournamentId: { type: Types.ObjectId, ref: 'Tournament', required: true, index: true },
      name: String,
      status: { type: String, enum: ['setup', 'live', 'paused', 'completed', 'cancelled'], default: 'setup' },
      scheduledAt: Date, // organizer-chosen start time; the scheduler flips status to 'live' at this moment
      startedAt: Date,
      config: {
        initialPurse: { type: Number, default: 1000 },
        minBid: { type: Number, default: 10 },
        increment: { type: Number, default: 10 },
        maxSquad: { type: Number, default: 15 },
        minSquad: { type: Number, default: 11 },
        // Category base bids: the first bid on a player is exactly this amount.
        baseBids: { marquee: { type: Number, default: 100 }, set1: { type: Number, default: 50 }, set2: { type: Number, default: 20 } },
      },
      pool: [{
        playerId: { type: Types.ObjectId, ref: 'Player' },
        age: Number,
        category: { type: String, enum: ['marquee', 'set1', 'set2'], default: 'set2' },
        basePrice: Number,
        state: { type: String, enum: ['pending', 'sold', 'unsold', 'withdrawn'], default: 'pending' },
        soldTeamId: { type: Types.ObjectId, ref: 'Team' },
        soldPrice: Number,
        resolvedAt: Date,
        returned: Boolean, // an unsold player is put back in the pool once, when the rest of their set is resolved
      }],
      currentLot: {
        playerId: { type: Types.ObjectId, ref: 'Player' },
        highBid: { type: Number, default: 0 },
        highTeamId: { type: Types.ObjectId, ref: 'Team' },
        bidVersion: { type: Number, default: 0 },
        backedOff: { type: [{ type: Types.ObjectId, ref: 'Team' }], default: [] }, // captains who dropped out of this lot
      },
      selectionHistory: [{ playerId: Types.ObjectId, at: Date }],
    },
    ts,
  ).index({ status: 1, scheduledAt: 1 }),
);

export const Bid = model(
  'Bid',
  new Schema(
    {
      auctionId: { type: Types.ObjectId, ref: 'Auction', required: true, index: true },
      playerId: { type: Types.ObjectId, ref: 'Player', required: true },
      teamId: { type: Types.ObjectId, ref: 'Team', required: true },
      amount: { type: Number, required: true },
      userId: { type: Types.ObjectId, ref: 'User' },
    },
    ts,
  ).index({ auctionId: 1, playerId: 1, createdAt: -1 }),
);

export const PurseLedger = model(
  'PurseLedger',
  new Schema(
    {
      auctionId: { type: Types.ObjectId, required: true, index: true },
      teamId: { type: Types.ObjectId, required: true },
      delta: Number,
      reason: String,
      playerId: Types.ObjectId,
    },
    ts,
  ),
);

export const AuditLog = model(
  'AuditLog',
  new Schema(
    {
      actorId: { type: Types.ObjectId, ref: 'User' },
      action: { type: String, required: true, index: true },
      entity: String,
      entityId: String,
      reason: String,
      before: Schema.Types.Mixed,
      after: Schema.Types.Mixed,
    },
    ts,
  ),
);
