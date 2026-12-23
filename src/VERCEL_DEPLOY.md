# Deploying CricketOS on Vercel

One Vercel project serves everything: the React app is static, and the Express API runs as a serverless function
(`api/index.js`) on the **same domain**, so the login cookie works with no CORS setup.

## 1. Database (MongoDB Atlas)
Vercel has no database, and the app's data (tournaments, players, matches, auctions, users) lives in MongoDB. Data
"not appearing" on Vercel almost always means the function has no database, or an empty one.

1. Create a free **Atlas** cluster (it is a replica set, which auction settlement needs).
2. *Database Access*: add a user. *Network Access*: allow `0.0.0.0/0` (Vercel's IPs are not fixed).
3. Copy the connection string, with a database name: `mongodb+srv://USER:PASS@cluster0.xxxx.mongodb.net/cricketos?retryWrites=true&w=majority`.
4. To load demo data once, from your machine:
   `MONGO_URI="..." JWT_ACCESS_SECRET=x JWT_REFRESH_SECRET=y ALLOW_SEED_IN_PRODUCTION=true NODE_ENV=production npm run seed`
   (this **wipes** the database it points at; logins: `organizer@example.com` / `password1234`).
   To restore your real data, `mongorestore` a dump into the same Atlas database.
5. Optional, once per new database: `MONGO_URI="..." npm run db:indexes`.

## 2. Vercel project
1. Import the repo. Leave *Root Directory* at the repo root (the project is an npm-workspaces monorepo).
   `vercel.json` already sets the install/build commands and the output folder; do not override them.
2. Environment variables (Production *and* Preview):

| Name | Value |
|---|---|
| `MONGO_URI` | the Atlas connection string above |
| `JWT_ACCESS_SECRET` | `openssl rand -base64 48` |
| `JWT_REFRESH_SECRET` | a *different* `openssl rand -base64 48` |
| `SMTP_URL`, `MAIL_FROM` | optional, only for password-reset emails |

   `CLIENT_ORIGIN`, `TRUST_PROXY` and `NODE_ENV` are filled in automatically on Vercel.
3. Deploy. Open `https://<your-app>.vercel.app/api/ready`... a JSON `{"ok":true}` means the API and database work.
   If something is wrong the response is a plain-English JSON message (missing variable, cannot reach MongoDB).

## What differs from the Docker deployment
- **Live updates use polling, not WebSockets** (serverless functions cannot hold sockets open). Scorecards refresh every
  ~5 s, the home page every ~15 s, auction rooms every ~2.5 s, only while the tab is visible. The build sets
  `VITE_REALTIME=poll`; the Docker image keeps Socket.IO.
- **Scheduled auction start** is checked on incoming requests (at most every 5 s) instead of a background timer.
- Rate limits are per function instance (in memory). Add a shared store (Upstash/Redis) if you need strict global limits.

## Troubleshooting
| Symptom | Cause |
|---|---|
| Login says "Not Found" / "Unexpected token <" | the API function is not deployed: check *Functions* in the Vercel dashboard and that `vercel.json` was not overridden |
| `SERVER_NOT_READY` JSON mentioning variables | set `MONGO_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` and redeploy |
| `SERVER_NOT_READY` mentioning MongoDB | wrong connection string, wrong password, or Atlas Network Access blocks Vercel |
| Login works but pages are empty | the database is empty: seed it or restore your dump |

## Live auction updates

- **Vercel (current `vercel.json`)**: no sockets. Each auction screen checks `/api/auctions/:id/version` about once a second and reloads only when it changes. Expect updates in roughly 1-2 s, more on a cold start or a distant database. Keep the function region next to MongoDB. Every viewer costs about 60 function calls and several database queries a minute while the page is visible.
- **Persistent server (Docker, `docker-compose.prod.yml`, Render, Railway, a VPS)**: Socket.IO pushes updates immediately, with a 5 s version check as a safety net. Run ONE server instance (there is no Redis adapter), and let the proxy forward WebSocket upgrades on `/socket.io/`.
- Vercel's own WebSocket support (public beta) is not used: it would need a Socket.IO function route and a shared pub/sub such as Redis.
- No new environment variables. No database migration.
