# API (all under /api, JSON, errors `{error:{code,message,details,requestId}}`)
POST /auth/register | /auth/login | /auth/refresh | /auth/logout | /auth/forgot-password (204 always) | /auth/reset-password {token, password}
POST /tournaments · GET /tournaments · GET /tournaments/:id · GET /tournaments/:id/private (organizer)
POST|GET /tournaments/:id/teams · POST /tournaments/:id/invitations · POST /invitations/accept
POST /players (409 POSSIBLE_MATCH when name matches; resend with confirmNew)
POST /tournaments/:id/matches · GET /matches/:id · POST /matches/:id/toss
POST /matches/:id/innings · POST /matches/:id/innings/:no/events · POST .../undo · GET /matches/:id/innings/:no
POST /tournaments/:id/auctions · GET /tournaments/:id/auction-status · POST /tournaments/:id/auction/players (player sheet rows + base bids) · POST /tournaments/:id/auction/schedule · POST /tournaments/:id/auction/start · POST /tournaments/:id/auction/unschedule
GET /auctions/:id (room state) · POST /auctions/:id/next · POST /auctions/:id/bids (amount optional; always the next step) · POST /auctions/:id/back-off · POST /auctions/:id/unsold-lot (organizer) · POST /auctions/:id/assign-lot (organizer; assigns to the highest bidder, 409 NO_BIDS if none)
Squads: GET /teams/:id/players · POST /teams/:id/players · DELETE /teams/:id/players/:playerId
Socket.IO: emit `match:join` id; receive `match:event` {type, version, state}.

## Added in 0.2
- `GET /api/home/feed`, `/home/search?q=`, `/home/live`, `/home/upcoming`; `GET /api/tournaments?search&city&format&category&when&page`, `/tournaments/cities`.
- Tournament: `PATCH/DELETE /tournaments/:id`, `/tournaments/:id/standings`, `/stats`; `GET /leaderboard?type=runs|wickets|sixes&tournamentId=`.
- Matches: `POST /tournaments/:id/matches`, `PATCH/DELETE /matches/:id`, `POST /matches/:id/abandon`, `GET|POST|DELETE /matches/:id/scorers`, `GET /matches/:id` and `/scorecard` (public), `GET /matches/:id/scoring` (scorer), `POST /matches/:id/toss`, `/innings`, `/innings/:no/events`, `/innings/:no/undo`.
- Auctions: `GET /auctions/:id` (adds `squads`, `pool`, `bids`, `stats`), `POST /auctions/:id/pause|resume|reauction-unsold|withdraw`, `GET /auctions/:id/export.csv`.
- Auth: refresh cookie, `GET /auth/me`, `POST /auth/change-password`, `POST /auth/forgot-password` + `POST /auth/reset-password` (emailed single-use token, 1 h), `POST /auth/logout`.
- Sockets: rooms `home` (`home:score`, `home:refresh`), `match:<id>`, `auction:<id>` (`auction:event`).

## Seasons and search
- `GET /api/tournaments?search=` and `GET /api/home/search?q=` find a season by its name, its league's name, the league's initials and "league + season number": `ppl`, `ppl 3` and `ppl3` all work, for a league named "PPL" or "Paradise Premier League". Private and draft seasons are never returned.
- `GET /api/tournaments/:id/season-nav` (public): `{ league, seasonNo, status, prev, next, canCreateNext, suggestedName, suggestedNo, teams }`. Powers the previous/next season buttons. The next season is found through `previousSeasonId`, or through league + season number when the link is missing. `canCreateNext` is true only for the organizer of the newest season.
- `POST /api/tournaments/:id/next-season` (organizer, season must be completed): body `{ name?, startDate?, endDate?, copyTeamNames?, auctionEnabled?, captainCount? }`. The name defaults to the same pattern counted up ("PPL 4" -> "PPL 5"). The new season is a draft in the same league with `previousSeasonId` set.
- `GET /api/auctions/:id/scouting`: past seasons of every player in the pool. A full name is one person even if their earlier records sit under two Player documents; a single first name is never joined with another player.
- `GET /api/auctions/:id/cards/:playerId`: everything for one collectible player card (name, role, age, category, status, team and price if sold, career summary, photo as a small JPEG data URL). Same visibility as the auction room. The browser draws the card (front and back) on a canvas; the six back-of-card ratings (BAT, SR, PWR, BWL, ECO, FLD) are computed from the career summary in `apps/web/src/playerCard.ts`, and a new player shows dashes rather than invented numbers.
- `PUT /api/auctions/:id/players/:playerId/photo` (organizer): body `{ data: "data:image/jpeg;base64,..." }`, JPEG only, at most 150 000 characters (the web app resizes to 420x560 first). `DELETE` on the same path removes it. Photos live in the `PlayerPhoto` collection, one per player.
- `PUT /api/auctions/:id/teams/:teamId/card-theme`: body `{ theme }` where theme is one of the keys in `cardThemes.ts`, or `null` to clear. The team's captain or the organizer only. 409 `THEME_TAKEN` if another team in the tournament already has that look (also enforced by a unique partial index on `{ tournamentId, cardTheme }`). Cards are white until sold; a sold player's card uses the buying team's look (`teamTheme` in the card payload). The auction state lists each team's `cardTheme`.
- `POST /api/tournaments/:id/auction/players` now also returns `withoutHistory` (new players) and `ambiguous` (first-name-only matches).
