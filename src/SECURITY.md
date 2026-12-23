# Security
- Passwords: argon2. Access JWT 15 min, refresh JWT 30 d with rotation and reuse detection.
- Every protected route checks resource-level permission (`assertOrganizer`, `assertScorer`); captains bid only for the team they captain.
- helmet, CORS allow-list, global + auth rate limits, 200 KB JSON body cap, zod validation on all inputs.
- Organizer contact is `select:false` and served only by the organizer endpoint.
- Invitation tokens hashed at rest, expiring, single use.
- Refresh token: httpOnly SameSite=Strict cookie (path /api/auth), rotated, 15 s grace for racing tabs, reuse revokes the family, max 10 sessions. Non-browser clients can opt in to body transport with `x-token-transport: body`.
- CSP via helmet, compression, `/health` + `/ready`, graceful shutdown, production refuses placeholder JWT secrets.
- Private/draft tournaments are invisible to non-involved users and excluded from public feeds.
- Password reset: emailed link with a 256-bit random token in the URL fragment (never reaches logs/Referer); only its SHA-256 is stored; 1 hour expiry, single use; completing it signs out every session. `forgot-password` always answers 204 so it cannot enumerate accounts.
- Login/forgot-password are throttled per IP and per account (email) to slow distributed guessing.
- Auctions follow the visibility of their tournament on REST and Socket.IO (a private tournament's auction is a 404 for strangers). Sockets are capped at 12 rooms.
- Container runs as non-root, read-only filesystem, no-new-privileges, loopback-only port in the compose file; MongoDB is not published.

## Known gaps / follow-ups
- **Dependency advisory:** the MongoDB Node driver advisories (GHSA-qmhq-mh7j-xr7c, GHSA-77w5-j825-v4qm, GHSA-c5cf-gf4q-92vj) are fixed only in driver 7 / Mongoose 9. Mongoose 9 tightens query typings (~18 compile errors in this codebase) and must be validated against the integration suite on MongoDB, so it was not done blind. Do it in a branch with CI's Mongo service; until then `npm audit` reports 2 critical and the CI audit step stays red on purpose. Mitigation meanwhile: do not use `mongodb+srv://` URIs or OIDC auth with untrusted DNS, and keep MongoDB on a private network.
- Rate limiting is in-process memory: with more than one app instance use a shared store (e.g. rate-limit-redis).
- Email verification, upload validation, audit-log coverage for all privileged actions.
