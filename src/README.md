# CricketOS

Cricket tournament, player-auction, live-scoring and analytics platform. TypeScript monorepo: React + Vite web app, Express + Mongoose + Socket.IO API, and a pure scoring engine shared by both (so the scorer keeps working offline).

## What's in it
- **Home page** – one cached feed (`/api/home/feed`) with live matches (scores patched over Socket.IO, no reload), recent results, fixtures, auctions, ongoing/upcoming tournaments, top performers, debounced search with city/when/format filters, and a personalised "For you" panel (matches you score, your next match).
- **Scorer** – mobile pad: runs, Wide/No-ball/Bye/Leg-bye (+N), ran-all boundaries, wicket sheet with fielder pickers, batter/bowler pickers, retire hurt, penalty/declared runs, end innings, undo, free hit, offline queue (IndexedDB) replayed through the same engine, rejected-ball recovery.
- **Scorecards & results** – full batting/bowling cards, extras, fall of wickets, partnerships, over-by-over, chase text, win margins, points table with NRR, per-tournament and global leaderboards.
- **Match lifecycle** – fixtures, toss, innings start with a frozen rules snapshot, innings break, results, abandon/postpone/cancel, per-match scorer assignment, undo that reopens a finished innings/match.
- **Auction tables** – live lot with bid history, team squads, filterable player pool, results, stats; organizer pause/resume, re-auction unsold, withdraw, CSV export.
- **PWA** – installable, app-shell service worker (API/socket traffic is never cached).

## Run locally
```bash
cp .env.example .env                 # edit secrets
docker compose up                    # dev: mongo replica set, API :4000, web :5173
npm run seed                         # demo data; logins organizer@/priya@/arjun@example.com, password "password1234"
npm test                             # engine + server unit tests
TEST_MONGO_URI=mongodb://127.0.0.1:27017 npm test   # + API integration tests
```

### Historical data
The PPL league (seasons 1 to 4: teams, players, scorecards and per-player stats) lives in the database, not in the repository, so there are no PPL import scripts. Players' past seasons are read from the `HistoricalPerformance` collection and shown on player pages and in the auction room. From the last season's page the organizer creates the next season (PPL 5) with one button; see ARCHITECTURE.md.

## Deploy
```bash
cp .env.example .env                 # set NODE_ENV=production values, CLIENT_ORIGIN, two different 32+ char JWT secrets
docker compose -f docker-compose.prod.yml up -d --build
```
One container serves API, realtime and the web app (`/health`, `/ready` for probes). The compose file binds it to `127.0.0.1:4000`: put TLS in front (nginx / load balancer) and keep `TRUST_PROXY=1`. Set `SMTP_URL` so password-reset emails can be delivered, and schedule `scripts/backup.sh` (mongodump) with the dumps copied off the machine. MongoDB must be a replica set: auction settlement uses transactions. The server refuses to start in production with placeholder secrets, and `seed` refuses to run unless `ALLOW_SEED_IN_PRODUCTION=true`.

### Vercel
See [VERCEL_DEPLOY.md](VERCEL_DEPLOY.md): static web app + one serverless API function, MongoDB Atlas, polling instead of WebSockets.

## Layout
- `packages/scoring-engine` – rules, scorecard, result and standings logic (52 tests).
- `apps/server` – API (19 tests; integration tests need `TEST_MONGO_URI`).
- `apps/web` – React app.

## Design decisions
- The server never accepts totals: clients send deliveries, the engine computes state from the append-only `BallEvent` ledger. Undo voids an event.
- Idempotency key per event: offline retries are safe.
- Rules (max wickets, free hit, target) are snapshotted per innings at start.
- Auction bids use compare-and-set; settlement runs in a transaction.
- Refresh token in an httpOnly SameSite=Strict cookie with rotation, a short grace window for racing tabs and reuse detection; access JWT lives 15 minutes.
- Draft and private tournaments are 404 to everyone not involved and are excluded from every public feed and ranking.

## Known limits
Test, Pair and Box formats are stored but scored with standard limited-overs rules; no DLS, super over or powerplays; no email verification yet (password reset by email is supported).

See SCORING_RULES.md, AUCTION_RULES.md, SECURITY.md, ARCHITECTURE.md, API_DOCUMENTATION.md, TESTING.md.
