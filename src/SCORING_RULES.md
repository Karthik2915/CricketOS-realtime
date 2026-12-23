# Scoring rules (CricketOS convention)

| Button | Batter | Extra | Team | Legal ball |
|---|---|---|---|---|
| Normal N | N | – | N | yes |
| No+N | N (or byes/leg-byes via `noBallRunsType`) | 1 no-ball | N+1 | no |
| Wide+N | 0 | N+1 wides | N+1 | no |
| Bye / Leg-bye N | 0 | N | N | yes |
| 1D / 2D / 3D | 0 | declared N | N | **yes** (`declaredCountsAsLegalBall`, default true): a declared-run delivery is a ball bowled, so it counts towards the over, the bowler's overs and the innings' overs. It is not a ball faced by the batter. |

- Over ends after `ballsPerOver` legal balls (6 standard; 5 for The Hundred, ends swap every 10 balls).
- Strike swaps on odd **completed runs** (`completedRuns`, overridable for overthrows), not on odd team totals. Boundaries don't rotate. Declared runs never rotate. End of over swaps.
- Wickets: dismissal types are validated per delivery kind (no bowled/lbw/caught on no-balls or wides). Run-out and obstructing-the-field do not credit the bowler. Caught-and-bowled sets the bowler as catcher. A run-out may dismiss the non-striker.
- After a wicket or at over end the next ball is refused until a batter/bowler is selected. No consecutive overs by one bowler.
- Free hit (tournament option `freeHitOnNoBall`): after a no-ball the next legal ball can only dismiss by run-out (wides/no-balls carry the free hit over).
- Retired hurt is not a dismissal; the batter may return. A target reached ends the chase immediately. Max wickets = min(10, players per side or squad size - 1), frozen per innings.
- Results: win by runs/wickets (with balls left), tie, no result. Points: 2 win, 1 tie/no result; NRR counts an all-out innings as the full quota of overs.
- Known gaps: Test/Pair/Box format rules, DLS, super over, powerplays.
