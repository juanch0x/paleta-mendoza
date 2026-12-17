# 28: Public polling and the header live dot from the database

**What to build:** The public page of the tournament in progress refreshes itself every 120 seconds while visible, and the header live dot comes from the database instead of the `PUBLIC_TOURNAMENT_ACTIVE` env var, so starting or finishing a tournament needs no redeploy. Decisions: spec "Decisions for the live federation tournament", "Public" and "Reads before caching" (owner, 2026-12-11; ADR "`in_progress`").

- **Polling:** the tournament page island (`src/components/tournament/TournamentFromEndpoint.tsx`) re-fetches `/api/torneos/<slug>.json` every 120 seconds only for a tournament in progress. Paused while the tab is hidden (`visibilitychange`); on becoming visible again it fetches at once if the last fetch is older than 120 seconds, then resumes. A failed fetch keeps the data on screen and tries again at the next tick. Finished tournaments do not poll.
- **Live dot endpoint:** a small on-demand endpoint (for example `/api/torneo-en-juego.json`) that answers whether a federation tournament is `in_progress` and, if so, its name and slug. One indexed read (the `tournaments_single_in_progress` partial index).
- **Header** (`src/components/Header.astro`): fetches that endpoint once per page load (no polling) and shows the dot linking to the tournament in progress. Static pages stay static.
- **Remove `PUBLIC_TOURNAMENT_ACTIVE` from the header path:** `Header.astro` stops using `hasActiveTournament` (`src/data/tournament-availability.ts`). Other users of that function (`src/pages/index.astro`, `src/pages/torneos/index.astro` and the Sheets-based `/torneo` pages) are listed in the PR; move each to the database where it is about the live tournament, and leave the `/torneo` Sheets pages to phase 6. Update `.env.example` and the README section about the variable.
- **No caching up front.** Keep the endpoint's current cache headers; issue 29 measures before any caching decision.

**Who:** an agent. No migration. No production step.

**Blocked by:** 25

**Status:** ready-for-agent

- [ ] The page of the tournament in progress shows a result loaded in the admin within about 120 seconds, without a reload
- [ ] With the tab hidden, no request is made; on return it fetches once and resumes
- [ ] A failed fetch keeps the last data and retries at the next tick
- [ ] A finished tournament's page makes no periodic requests
- [ ] Starting a tournament turns the header dot on, and finishing it or sending it back to draft turns it off, with no redeploy
- [ ] The header fetches the live-dot endpoint once per page load
- [ ] `Header.astro` no longer reads `PUBLIC_TOURNAMENT_ACTIVE`; every remaining use is either removed or left to phase 6 and listed in the PR
- [ ] Tests with fake timers for the polling and the visibility pause
- [ ] Checked by hand on `astro dev` against local D1, on a phone-sized screen

**Out of scope:**

- Caching the tournament endpoint or the live-dot endpoint (decided after 29).
- Push updates (WebSocket, SSE) and per-point live score (v2).
- Deleting the Sheets `/torneo` pages (phase 6).

**Notes and constraints:**

- **Reads.** Every open tab of the tournament in progress reads the endpoint every 2 minutes, and every page view reads the live-dot endpoint once. D1 Free allows 5M rows read a day, account-wide and shared with production; issue 29 measures this before production.
- **Production database.** Agents never run remote commands against the D1 databases.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments

- 2026-12-15 (agent, from the issue 25 review): since issue 25 the tournament in progress is public, and its reads have no shared cache. Each call of `/api/torneos/<slug>.json` reads about 250 to 400 rows, plus the page's summary query; `max-age=10` only helps one browser. 100 spectators polling every 30 seconds would use up the 5M rows a day (account-wide, shared with production) in about 3 hours, and then admin writes fail too. This issue must add a shared short cache (Workers Cache, or `caches.default` keyed by slug) or a cheap version check before the full read, and pollers must stop on a 404 (the tournament went back to draft).
- 2026-12-17 (owner decision): no shared cache and no snapshot table in this issue. Expected traffic is about 4 to 5 people with the page open, a rare peak of about 50, and few of them keep the tab open waiting. At 120-second polling that is about 0.6M rows on a 10-hour day for 5 viewers, plus about 0.6M for a one-hour peak of 50: well under the 5M daily limit. Issue 29 measures the real reads during the dress rehearsal. Plan B if it measures badly: a snapshot table (one row per tournament with the ready JSON, rebuilt on every admin or operator write). Keep from the issue 25 review: pollers stop on a 404 (the tournament went back to draft).
