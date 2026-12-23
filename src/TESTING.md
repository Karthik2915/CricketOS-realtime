# Testing
- `npm test` runs vitest in every workspace: engine (52), server rules (9).
- API integration tests (10, supertest) run when `TEST_MONGO_URI` is set; they cover visibility, permissions, a full scored match with standings and undo, the home feed and the whole auction flow. CI sets this against a MongoDB service (standalone, so `USE_TRANSACTIONS=false`; the transaction path needs a replica set and should be exercised in staging).
- `npm run typecheck` type-checks all workspaces. The web app has no unit tests; the UI was exercised with Playwright (home live updates, scorer, tournament tabs, auction room).

`security.integration.test.ts` (needs `TEST_MONGO_URI`) covers password reset (single use, expiry, no enumeration, sessions revoked) and auction visibility for private tournaments. `hardening.test.ts` runs without a database.
