import type { ManualInnings } from './manualCard.js';

/**
 * Paradise Youth Star Cup, season 1 (27 Sep 2026): scorecards typed in from the CricHeroes screenshots.
 * Players are written by name and matched to the imported Player records.
 */
export interface NamedBatter { name: string; runs: number; balls: number; fours: number; sixes: number; minutes?: number; dismissal: string; out: boolean; tag?: string }
export interface NamedBowler { name: string; legalBalls: number; maidens: number; runs: number; wickets: number; wides?: number; noBalls?: number }
export interface NamedInnings { batting: NamedBatter[]; yetToBat?: string[]; bowling: NamedBowler[]; extras: ManualInnings['extras'] }

export interface NamedMatch { label: string; /** Defaults to a league match. Playoffs do not count in the points table. */ stage?: 'league' | 'semi' | 'final'; teams: [string, string]; /** Overs a side could bat. ASSUMED, please confirm. */ overs: number; playersPerSide: number; playedAt: string | null; innings: [NamedInnings, NamedInnings] }

/** Not stated in the scorecards, but match 3 shows both sides batting a full 4.0 overs without being all out. Only affects net run rate. */
export const BOX_OVERS = 4;
/** Date and time of the match, ISO with offset (e.g. '2026-09-27T09:00:00+05:30'). */
export const MATCH1_PLAYED_AT: string | null = null;
export const MATCH2_PLAYED_AT: string | null = null;
export const MATCH3_PLAYED_AT: string | null = null;
export const MATCH4_PLAYED_AT: string | null = null;
export const MATCH5_PLAYED_AT: string | null = null;
export const MATCH6_PLAYED_AT: string | null = null;
export const QUALIFIER1_PLAYED_AT: string | null = null;
export const ELIMINATOR_PLAYED_AT: string | null = null;

export const match1: NamedMatch = {
  label: 'Match 1', teams: ['The Invincibles', 'Dhuranders'], overs: BOX_OVERS, playersPerSide: 6, playedAt: MATCH1_PLAYED_AT,
  innings: [
    {
      batting: [
        { name: 'Pranav Markar', runs: 10, balls: 9, fours: 0, sixes: 1, minutes: 10, dismissal: 'run out † Vikash Singh', out: true },
        { name: 'Abhinay Ohal', runs: 3, balls: 4, fours: 0, sixes: 0, minutes: 7, dismissal: 'c Abhijeet Rajpurohit b Vikash Singh', out: true },
        { name: 'Aditya Shukla', tag: 'c', runs: 1, balls: 3, fours: 0, sixes: 0, minutes: 3, dismissal: 'b Vikash Singh', out: true },
        { name: 'Nikunj Patil', tag: 'wk', runs: 2, balls: 5, fours: 0, sixes: 0, minutes: 3, dismissal: 'run out Vedant Chavan', out: true },
        { name: 'Piyush Singh', runs: 0, balls: 2, fours: 0, sixes: 0, minutes: 1, dismissal: 'b Om Patil', out: true },
        { name: 'Siddharth Mishra', runs: 1, balls: 1, fours: 0, sixes: 0, minutes: 1, dismissal: 'not out', out: false },
      ],
      bowling: [
        { name: 'Harsh Shah', legalBalls: 6, maidens: 0, runs: 7, wickets: 0, wides: 2 },
        { name: 'Prasham Doshi', legalBalls: 6, maidens: 0, runs: 8, wickets: 0 },
        { name: 'Vikash Singh', legalBalls: 6, maidens: 0, runs: 3, wickets: 2, wides: 1 },
        { name: 'Om Patil', legalBalls: 5, maidens: 0, runs: 3, wickets: 1, noBalls: 1 },
      ],
      extras: { wides: 3, noBalls: 1 },
    },
    {
      batting: [
        { name: 'Abhijeet Rajpurohit', runs: 0, balls: 1, fours: 0, sixes: 0, minutes: 1, dismissal: 'b Aditya Shukla', out: true },
        { name: 'Prasham Doshi', tag: 'c', runs: 11, balls: 10, fours: 1, sixes: 0, minutes: 8, dismissal: 'not out', out: false },
        { name: 'Om Patil', runs: 1, balls: 3, fours: 0, sixes: 0, minutes: 1, dismissal: 'c Abhinay Ohal b Aditya Shukla', out: true },
        { name: 'Vikash Singh', tag: 'wk', runs: 2, balls: 4, fours: 0, sixes: 0, minutes: 3, dismissal: 'c Aditya Shukla b Nikunj Patil', out: true },
        { name: 'Harsh Shah', runs: 3, balls: 3, fours: 0, sixes: 0, minutes: 2, dismissal: 'not out', out: false },
      ],
      yetToBat: ['Vedant Chavan'],
      bowling: [
        { name: 'Aditya Shukla', legalBalls: 6, maidens: 0, runs: 8, wickets: 2 },
        { name: 'Nikunj Patil', legalBalls: 6, maidens: 0, runs: 6, wickets: 1 },
        { name: 'Abhinay Ohal', legalBalls: 5, maidens: 0, runs: 8, wickets: 0 },
      ],
      extras: { noBalls: 4, wides: 1 },
    },
  ],
};

/** The Boys batted first (16/5 in 3.2 overs); Dev11 chased 17 and got there at 17/3 in 2.0 overs. */
export const match2: NamedMatch = {
  label: 'Match 2', teams: ['The Boys', 'Dev11'], overs: BOX_OVERS, playersPerSide: 6, playedAt: MATCH2_PLAYED_AT,
  innings: [
    {
      batting: [
        { name: 'Amit Chaube', runs: 1, balls: 2, fours: 0, sixes: 0, minutes: 2, dismissal: 'c Dev Lad b Rishi Shukla', out: true },
        { name: 'Kaushik Shetty', runs: 7, balls: 8, fours: 0, sixes: 0, minutes: 8, dismissal: 'b Dev Lad', out: true },
        { name: 'Karthik Shetty', runs: 0, balls: 1, fours: 0, sixes: 0, minutes: 1, dismissal: 'b Rishi Shukla', out: true },
        { name: 'Gaurav', runs: 6, balls: 6, fours: 0, sixes: 0, minutes: 4, dismissal: 'run out Jayesh Parmar', out: true },
        { name: 'Arjun Rathod', tag: 'wk', runs: 0, balls: 1, fours: 0, sixes: 0, minutes: 2, dismissal: 'not out', out: false },
        { name: 'Mann Rawal', runs: 1, balls: 3, fours: 0, sixes: 0, minutes: 1, dismissal: 'st † Vedant (Kaalu) b Deepak Singh', out: true },
      ],
      bowling: [
        { name: 'Rishi Shukla', legalBalls: 6, maidens: 0, runs: 4, wickets: 2 },
        { name: 'Jayesh Parmar', legalBalls: 6, maidens: 0, runs: 7, wickets: 0 },
        { name: 'Deepak Singh', legalBalls: 2, maidens: 0, runs: 0, wickets: 1 },
        { name: 'Dev Lad', legalBalls: 6, maidens: 0, runs: 5, wickets: 1 },
      ],
      extras: { noBalls: 1 },
    },
    {
      batting: [
        { name: 'Deepak Singh', runs: 9, balls: 8, fours: 0, sixes: 1, minutes: 6, dismissal: 'b Amit Chaube', out: true },
        { name: 'Jayesh Parmar', runs: 2, balls: 3, fours: 0, sixes: 0, minutes: 3, dismissal: 'run out Gaurav', out: true },
        { name: 'Dev Lad', runs: 1, balls: 2, fours: 0, sixes: 0, minutes: 3, dismissal: 'not out', out: false },
        { name: 'Rishi Shukla', runs: 0, balls: 1, fours: 0, sixes: 0, minutes: 1, dismissal: 'st † Arjun Rathod b Amit Chaube', out: true },
        { name: 'Vedant (Kaalu)', tag: 'wk', runs: 0, balls: 0, fours: 0, sixes: 0, minutes: 1, dismissal: 'not out', out: false },
      ],
      yetToBat: ['Sarvesh Mishra'],
      bowling: [
        { name: 'Amit Chaube', legalBalls: 6, maidens: 0, runs: 3, wickets: 2 },
        { name: 'Kaushik Shetty', legalBalls: 6, maidens: 0, runs: 14, wickets: 0 },
      ],
      extras: { noBalls: 2, wides: 3 },
    },
  ],
};

/** Dev11 batted first (53/2 in 4.0); The Invincibles chased 54 and finished on 42/4. */
export const match3: NamedMatch = {
  label: 'Match 3', teams: ['Dev11', 'The Invincibles'], overs: BOX_OVERS, playersPerSide: 6, playedAt: MATCH3_PLAYED_AT,
  innings: [
    {
      batting: [
        { name: 'Deepak Singh', runs: 26, balls: 13, fours: 2, sixes: 2, minutes: 7, dismissal: 'c Pranav Markar b Abhinay Ohal', out: true },
        { name: 'Dev Lad', tag: 'c', runs: 25, balls: 9, fours: 0, sixes: 3, minutes: 8, dismissal: 'not out', out: false },
        { name: 'Rishi Shukla', runs: 0, balls: 1, fours: 0, sixes: 0, minutes: 1, dismissal: 'c Pranav Markar b Abhinay Ohal', out: true },
        { name: 'Sarvesh Mishra', runs: 1, balls: 1, fours: 0, sixes: 0, minutes: 1, dismissal: 'not out', out: false },
      ],
      yetToBat: ['Jayesh Parmar', 'Vedant (Kaalu)'],
      bowling: [
        { name: 'Aditya Shukla', legalBalls: 6, maidens: 0, runs: 5, wickets: 0 },
        { name: 'Nikunj Patil', legalBalls: 6, maidens: 0, runs: 16, wickets: 0 },
        { name: 'Pranav Markar', legalBalls: 6, maidens: 0, runs: 21, wickets: 0 },
        { name: 'Abhinay Ohal', legalBalls: 6, maidens: 0, runs: 11, wickets: 2 },
      ],
      extras: { wides: 1 },
    },
    {
      batting: [
        { name: 'Aditya Shukla', tag: 'c', runs: 1, balls: 2, fours: 0, sixes: 0, minutes: 3, dismissal: 'c Sarvesh Mishra b Vedant (Kaalu)', out: true },
        { name: 'Pranav Markar', runs: 0, balls: 1, fours: 0, sixes: 0, minutes: 1, dismissal: 'c Dev Lad b Rishi Shukla', out: true },
        { name: 'Abhinay Ohal', runs: 30, balls: 16, fours: 1, sixes: 2, minutes: 9, dismissal: 'not out', out: false },
        { name: 'Piyush Singh', runs: 3, balls: 3, fours: 0, sixes: 0, minutes: 1, dismissal: 'run out Dev Lad', out: true },
        { name: 'Siddharth Mishra', runs: 4, balls: 4, fours: 0, sixes: 0, minutes: 5, dismissal: 'run out Dev Lad', out: true },
        { name: 'Nikunj Patil', runs: 1, balls: 1, fours: 0, sixes: 0, minutes: 1, dismissal: 'not out', out: false },
      ],
      bowling: [
        { name: 'Rishi Shukla', legalBalls: 6, maidens: 0, runs: 8, wickets: 1 },
        { name: 'Vedant (Kaalu)', legalBalls: 6, maidens: 0, runs: 5, wickets: 1 },
        { name: 'Sarvesh Mishra', legalBalls: 6, maidens: 0, runs: 10, wickets: 0 },
        { name: 'Jayesh Parmar', legalBalls: 6, maidens: 0, runs: 19, wickets: 0 },
      ],
      extras: { noBalls: 3 },
    },
  ],
};

/** The Boys batted first (34/3 in 4.0); Dhuranders chased 35 and finished on 33/2. */
export const match4: NamedMatch = {
  label: 'Match 4', teams: ['The Boys', 'Dhuranders'], overs: BOX_OVERS, playersPerSide: 6, playedAt: MATCH4_PLAYED_AT,
  innings: [
    {
      batting: [
        { name: 'Amit Chaube', runs: 4, balls: 5, fours: 0, sixes: 0, minutes: 4, dismissal: 'c Vikash Singh b Prasham Doshi', out: true },
        { name: 'Karthik Shetty', runs: 8, balls: 10, fours: 0, sixes: 0, minutes: 8, dismissal: 'run out Vedant Chavan', out: true },
        { name: 'Kaushik Shetty', tag: 'c', runs: 16, balls: 8, fours: 1, sixes: 1, minutes: 5, dismissal: 'not out', out: false },
        { name: 'Gaurav', runs: 0, balls: 1, fours: 0, sixes: 0, minutes: 1, dismissal: 'c Vedant Chavan b Vikash Singh', out: true },
        { name: 'Arjun Rathod', runs: 2, balls: 2, fours: 0, sixes: 0, minutes: 1, dismissal: 'not out', out: false },
      ],
      yetToBat: ['Mann Rawal'],
      bowling: [
        { name: 'Harsh Shah', legalBalls: 6, maidens: 0, runs: 7, wickets: 0 },
        { name: 'Prasham Doshi', legalBalls: 6, maidens: 0, runs: 7, wickets: 1 },
        { name: 'Vikash Singh', legalBalls: 6, maidens: 0, runs: 6, wickets: 1 },
        { name: 'Abhijeet Rajpurohit', legalBalls: 6, maidens: 0, runs: 14, wickets: 0 },
      ],
      extras: { noBalls: 2, wides: 2 },
    },
    {
      batting: [
        { name: 'Vikash Singh', runs: 1, balls: 3, fours: 0, sixes: 0, minutes: 2, dismissal: 'b Amit Chaube', out: true },
        { name: 'Abhijeet Rajpurohit', runs: 13, balls: 10, fours: 0, sixes: 1, minutes: 8, dismissal: 'run out Amit Chaube', out: true },
        { name: 'Prasham Doshi', tag: 'c', runs: 10, balls: 14, fours: 0, sixes: 0, minutes: 8, dismissal: 'not out', out: false },
        { name: 'Harsh Shah', runs: 2, balls: 2, fours: 0, sixes: 0, minutes: 2, dismissal: 'not out', out: false },
      ],
      yetToBat: ['Vedant Chavan', 'Om Patil'],
      bowling: [
        { name: 'Amit Chaube', legalBalls: 6, maidens: 0, runs: 5, wickets: 1 },
        { name: 'Gaurav', legalBalls: 6, maidens: 0, runs: 5, wickets: 0 },
        { name: 'Kaushik Shetty', legalBalls: 6, maidens: 0, runs: 15, wickets: 0 },
        { name: 'Arjun Rathod', legalBalls: 6, maidens: 0, runs: 8, wickets: 0 },
      ],
      extras: { wides: 2, noBalls: 5 },
    },
  ],
};

/** Dhuranders batted first (53/2 in 4.0); Dev11 chased 54 and were all out for 22/5 in 2.2 overs. */
export const match5: NamedMatch = {
  label: 'Match 5', teams: ['Dhuranders', 'Dev11'], overs: BOX_OVERS, playersPerSide: 6, playedAt: MATCH5_PLAYED_AT,
  innings: [
    {
      batting: [
        { name: 'Vikash Singh', runs: 25, balls: 14, fours: 2, sixes: 1, minutes: 8, dismissal: 'not out', out: false },
        { name: 'Prasham Doshi', tag: 'c', runs: 21, balls: 14, fours: 0, sixes: 2, minutes: 7, dismissal: 'c Dev Lad b Sarvesh Mishra', out: true },
        { name: 'Abhijeet Rajpurohit', runs: 0, balls: 2, fours: 0, sixes: 0, minutes: 1, dismissal: 'c Dev Lad b Sarvesh Mishra', out: true },
      ],
      yetToBat: ['Vedant Chavan', 'Om Patil', 'Harsh Shah'],
      bowling: [
        { name: 'Rishi Shukla', legalBalls: 6, maidens: 0, runs: 15, wickets: 0 },
        { name: 'Deepak Singh', legalBalls: 6, maidens: 0, runs: 19, wickets: 0 },
        { name: 'Dev Lad', legalBalls: 6, maidens: 0, runs: 7, wickets: 0 },
        { name: 'Sarvesh Mishra', legalBalls: 6, maidens: 0, runs: 12, wickets: 2 },
      ],
      extras: { noBalls: 6, wides: 1 },
    },
    {
      batting: [
        { name: 'Deepak Singh', runs: 0, balls: 1, fours: 0, sixes: 0, minutes: 1, dismissal: 'b Prasham Doshi', out: true },
        { name: 'Rishi Shukla', runs: 5, balls: 5, fours: 0, sixes: 0, minutes: 5, dismissal: 'run out Vedant Chavan', out: true },
        { name: 'Dev Lad', tag: 'c', runs: 12, balls: 6, fours: 0, sixes: 1, minutes: 3, dismissal: 'c Harsh Shah b Vikash Singh', out: true },
        { name: 'Sarvesh Mishra', runs: 2, balls: 3, fours: 0, sixes: 0, minutes: 2, dismissal: 'not out', out: false },
        { name: 'Jayesh Parmar', runs: 0, balls: 1, fours: 0, sixes: 0, minutes: 1, dismissal: 'c Abhijeet Rajpurohit b Harsh Shah', out: true },
        { name: 'Vedant (Kaalu)', runs: 0, balls: 1, fours: 0, sixes: 0, minutes: 1, dismissal: 'c&b Harsh Shah', out: true },
      ],
      bowling: [
        { name: 'Prasham Doshi', legalBalls: 6, maidens: 0, runs: 8, wickets: 1 },
        { name: 'Vikash Singh', legalBalls: 6, maidens: 0, runs: 12, wickets: 1 },
        { name: 'Harsh Shah', legalBalls: 2, maidens: 0, runs: 2, wickets: 2 },
      ],
      extras: { noBalls: 3 },
    },
  ],
};

/** The Boys batted first (38/3 in 4.0); The Invincibles chased 39 and got there on 39/3 in 3.4 overs. */
export const match6: NamedMatch = {
  label: 'Match 6', teams: ['The Boys', 'The Invincibles'], overs: BOX_OVERS, playersPerSide: 6, playedAt: MATCH6_PLAYED_AT,
  innings: [
    {
      batting: [
        { name: 'Amit Chaube', runs: 16, balls: 10, fours: 2, sixes: 0, minutes: 5, dismissal: 'st † Siddharth Mishra b Nikunj Patil', out: true },
        { name: 'Gaurav', runs: 10, balls: 10, fours: 0, sixes: 0, minutes: 9, dismissal: 'run out Abhinay Ohal', out: true },
        { name: 'Kaushik Shetty', tag: 'c', runs: 7, balls: 3, fours: 0, sixes: 1, minutes: 1, dismissal: 'c&b Abhinay Ohal', out: true },
        { name: 'Karthik Shetty', runs: 1, balls: 2, fours: 0, sixes: 0, minutes: 1, dismissal: 'not out', out: false },
      ],
      yetToBat: ['Arjun Rathod', 'Mann Rawal'],
      bowling: [
        { name: 'Aditya Shukla', legalBalls: 6, maidens: 0, runs: 6, wickets: 0 },
        { name: 'Pranav Markar', legalBalls: 6, maidens: 0, runs: 9, wickets: 0 },
        { name: 'Nikunj Patil', legalBalls: 6, maidens: 0, runs: 12, wickets: 1 },
        { name: 'Abhinay Ohal', legalBalls: 6, maidens: 0, runs: 11, wickets: 1 },
      ],
      extras: { wides: 3, noBalls: 1 },
    },
    {
      batting: [
        { name: 'Aditya Shukla', tag: 'c', runs: 3, balls: 5, fours: 0, sixes: 0, minutes: 5, dismissal: 'c Amit Chaube b Kaushik Shetty', out: true },
        { name: 'Abhinay Ohal', runs: 18, balls: 12, fours: 1, sixes: 1, minutes: 10, dismissal: 'c&b Arjun Rathod', out: true },
        { name: 'Pranav Markar', runs: 12, balls: 7, fours: 2, sixes: 0, minutes: 6, dismissal: 'not out', out: false },
        { name: 'Siddharth Mishra', runs: 1, balls: 1, fours: 0, sixes: 0, minutes: 1, dismissal: 'run out Karthik Shetty / Arjun Rathod', out: true },
        { name: 'Nikunj Patil', runs: 0, balls: 0, fours: 0, sixes: 0, minutes: 1, dismissal: 'not out', out: false },
      ],
      yetToBat: ['Piyush Singh'],
      bowling: [
        { name: 'Amit Chaube', legalBalls: 6, maidens: 0, runs: 13, wickets: 0 },
        { name: 'Kaushik Shetty', legalBalls: 6, maidens: 0, runs: 10, wickets: 1 },
        { name: 'Gaurav', legalBalls: 6, maidens: 0, runs: 9, wickets: 0 },
        { name: 'Arjun Rathod', legalBalls: 4, maidens: 0, runs: 7, wickets: 1 },
      ],
      extras: { wides: 2, noBalls: 3 },
    },
  ],
};

/** Dhuranders (1st) v Dev11 (2nd) after the league. Dhuranders batted first (35/3 in 4.0); Dev11 chased 36 and got there on 36/1 in 3.0. */
export const qualifier1: NamedMatch = {
  label: 'Qualifier 1', stage: 'semi', teams: ['Dhuranders', 'Dev11'], overs: BOX_OVERS, playersPerSide: 6, playedAt: QUALIFIER1_PLAYED_AT,
  innings: [
    {
      batting: [
        { name: 'Vikash Singh', runs: 17, balls: 13, fours: 0, sixes: 1, minutes: 9, dismissal: 'not out', out: false },
        { name: 'Prasham Doshi', tag: 'c', runs: 9, balls: 9, fours: 1, sixes: 0, minutes: 6, dismissal: 'c Dev Lad b Rishi Shukla', out: true },
        { name: 'Abhijeet Rajpurohit', runs: 5, balls: 3, fours: 0, sixes: 0, minutes: 1, dismissal: 'run out Rishi Shukla', out: true },
        { name: 'Harsh Shah', runs: 0, balls: 1, fours: 0, sixes: 0, minutes: 1, dismissal: 'b Dev Lad', out: true },
      ],
      yetToBat: ['Vedant Chavan', 'Om Patil'],
      bowling: [
        { name: 'Deepak Singh', legalBalls: 6, maidens: 0, runs: 6, wickets: 0 },
        { name: 'Dev Lad', legalBalls: 6, maidens: 0, runs: 7, wickets: 1 },
        { name: 'Sarvesh Mishra', legalBalls: 6, maidens: 0, runs: 16, wickets: 0 },
        { name: 'Rishi Shukla', legalBalls: 6, maidens: 0, runs: 6, wickets: 1 },
      ],
      extras: { wides: 2, noBalls: 2 },
    },
    {
      batting: [
        { name: 'Dev Lad', tag: 'c', runs: 24, balls: 13, fours: 0, sixes: 2, minutes: 6, dismissal: 'not out', out: false },
        { name: 'Sarvesh Mishra', runs: 1, balls: 2, fours: 0, sixes: 0, minutes: 1, dismissal: 'c † Vedant Chavan b Prasham Doshi', out: true },
        { name: 'Rishi Shukla', runs: 6, balls: 6, fours: 0, sixes: 0, minutes: 4, dismissal: 'not out', out: false },
      ],
      yetToBat: ['Deepak Singh', 'Jayesh Parmar', 'Vedant (Kaalu)'],
      bowling: [
        { name: 'Prasham Doshi', legalBalls: 6, maidens: 0, runs: 6, wickets: 1 },
        { name: 'Vikash Singh', legalBalls: 6, maidens: 0, runs: 19, wickets: 0 },
        { name: 'Harsh Shah', legalBalls: 6, maidens: 0, runs: 10, wickets: 0 },
        { name: 'Om Patil', legalBalls: 0, maidens: 0, runs: 1, wickets: 0 },
      ],
      extras: { wides: 2, noBalls: 3 },
    },
  ],
};

/** The Invincibles (3rd) v The Boys (4th) after the league. The Invincibles batted first (45/1 in 4.0); The Boys chased 46 and finished on 27/4. */
export const eliminator: NamedMatch = {
  label: 'Eliminator', stage: 'semi', teams: ['The Invincibles', 'The Boys'], overs: BOX_OVERS, playersPerSide: 6, playedAt: ELIMINATOR_PLAYED_AT,
  innings: [
    {
      batting: [
        { name: 'Abhinay Ohal', runs: 0, balls: 1, fours: 0, sixes: 0, minutes: 10, dismissal: 'run out Gaurav', out: true },
        { name: 'Aditya Shukla', tag: 'c', runs: 15, balls: 13, fours: 0, sixes: 1, minutes: 28, dismissal: 'not out', out: false },
        { name: 'Pranav Markar', runs: 18, balls: 11, fours: 0, sixes: 2, minutes: 17, dismissal: 'not out', out: false },
      ],
      yetToBat: ['Siddharth Mishra', 'Nikunj Patil', 'Piyush Singh'],
      bowling: [
        { name: 'Arjun Rathod', legalBalls: 6, maidens: 0, runs: 11, wickets: 0 },
        { name: 'Amit Chaube', legalBalls: 6, maidens: 0, runs: 6, wickets: 0 },
        { name: 'Gaurav', legalBalls: 6, maidens: 0, runs: 18, wickets: 0 },
        { name: 'Kaushik Shetty', legalBalls: 6, maidens: 0, runs: 10, wickets: 0 },
      ],
      extras: { wides: 11, noBalls: 1 },
    },
    {
      batting: [
        { name: 'Amit Chaube', runs: 3, balls: 8, fours: 0, sixes: 0, minutes: 7, dismissal: 'c Aditya Shukla b Pranav Markar', out: true },
        { name: 'Kaushik Shetty', tag: 'c', runs: 18, balls: 10, fours: 1, sixes: 1, minutes: 11, dismissal: 'not out', out: false },
        { name: 'Gaurav', runs: 2, balls: 2, fours: 0, sixes: 0, minutes: 1, dismissal: 'c Abhinay Ohal b Pranav Markar', out: true },
        { name: 'Karthik Shetty', runs: 0, balls: 3, fours: 0, sixes: 0, minutes: 2, dismissal: 'st † Siddharth Mishra b Abhinay Ohal', out: true },
        { name: 'Arjun Rathod', runs: 0, balls: 1, fours: 0, sixes: 0, minutes: 1, dismissal: 'c&b Abhinay Ohal', out: true },
        { name: 'Mann Rawal', runs: 0, balls: 2, fours: 0, sixes: 0, minutes: 1, dismissal: 'not out', out: false },
      ],
      bowling: [
        { name: 'Aditya Shukla', legalBalls: 6, maidens: 0, runs: 4, wickets: 0 },
        { name: 'Nikunj Patil', legalBalls: 6, maidens: 0, runs: 13, wickets: 0 },
        { name: 'Pranav Markar', legalBalls: 6, maidens: 0, runs: 6, wickets: 2 },
        { name: 'Abhinay Ohal', legalBalls: 6, maidens: 0, runs: 4, wickets: 2 },
      ],
      extras: { wides: 2, noBalls: 2 },
    },
  ],
};

export const paradiseMatches: NamedMatch[] = [match1, match2, match3, match4, match5, match6, qualifier1, eliminator];
