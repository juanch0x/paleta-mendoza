# 16: Player profiles, annual tables and archive diagnostics read tournaments from D1

**What to build:** The pages that already read players from D1 also read the archived tournaments from D1, so stats, profiles and annual tables follow a correction to a finished tournament without a deploy. Today `src/server/public/sources.ts` gives them the bundled JSON (`memoizedArchives`); it switches to `createD1ArchivedTournamentRepository` from issue 14.

Affected, with no change to their own code expected:

- `/jugadores` and the profiles `/jugadores/<slug>/[...periodo]` (tournament list, stats, period views; the public profile rule's "appears in a federation tournament" now reads D1);
- `/estadisticas/[...slug]` (annual tables, periods built from the tournament dates);
- `/jugadores/registro.json` and `/sitemap-jugadores.xml` (periods come from tournaments);
- the archive player problems on `/admin/jugadores` (`listArchivePlayerProblems`), and `/torneo/diagnostico`.

- **No per-isolate memo** for D1 tournaments: the memo existed because the bundle never changes, and D1 does. Each request reads players, categories and tournaments once (`Promise.all`, as `load()` does today).
- **CPU and reads:** re-measure the heaviest pages of issue 09 (`/estadisticas` with all years, a profile with every year) on the built Worker with local D1, now that tournaments come from D1, plus rows read per request. Record both here and compare with issue 09 (domain work under 0.5 ms, requests 3 to 4 ms). If a page is near the Workers plan CPU limit, stop and report before adding any stored aggregate.
- **HTML comparison:** `scripts/compare-player-pages.ts` shows no difference over the player and stats pages. Profiles may list partner names: any difference must be one of the pair names listed in issue 14.

**Who:** an agent.

**Blocked by:** 14. Do not merge before the owner has applied the 13 migration and the 14 import to production. Can run in parallel with 15 (different files: `src/server/public/sources.ts` here, `src/pages/torneos/` there).

**Status:** ready-for-agent

- [ ] `publicSources()` returns the D1 archived tournament repository; no public page or admin check reads `jsonArchivedTournamentRepository`
- [ ] The compare script shows no unexpected difference on local D1 and on the Preview
- [ ] The archive player problems on `/admin/jugadores` come from D1 tournaments (tested with in-memory repositories)
- [ ] CPU time and rows read of the heaviest pages recorded here
- [ ] Checked by hand on `astro dev` against local D1 and on the PR's Preview against the preview database

## Comments

- 2026-12-09: Implemented in [PR #47](https://github.com/juanch0x/paleta-mendoza/pull/47) (draft), which targets `feat/d1`. **It stops here because of CPU (see below).** Not merged.
  - `publicSources()` returns `createD1ArchivedTournamentRepository`. There is no per-isolate memo, and no public page or admin check imports the archive JSON (a test scans `src/pages` and `src/server`). The pages, the archive player check on `/admin/jugadores` and `/torneo/diagnostico` needed no change of their own; `diagnostico` and the admin check still read `list()`.
  - **Each page reads only what it shows.** The repository gained a `PublicTournamentRepository`:
    - `outlines()`: every finished tournament's slug, name, edition and first match date. The date comes from an indexed `min()` subquery, so no match row is returned. With `withPlayers`, the outlines also list every pair's player slugs; only the sitemap asks for them.
    - `outlinesOf(slug)`: the tournaments one player played, with that player's pairs.
    - `records(slugs)`: full records, only for the period shown.
    - `playerSlugs()`: who played a finished tournament, through one indexed `EXISTS` per player.
    - Statistics resolve the period from outlines and then read one year at most. A profile reads the player's tournaments in the period shown. `/jugadores` and `registro.json` read only who played, and the sitemap reads no match.
  - `createInMemoryTournamentRepository(list)` is the reference implementation and the tests' stand-in. The D1 methods are tested against it on the fixtures. With the real import, every sitemap page (profiles, statistics, the player list and the sitemap itself) resolves the same from D1 as from the whole list. `publicPlayersAmong` (domain) applies the public profile rule to a set of slugs.
  - Gotcha: in a one-table select, Drizzle leaves column names unqualified, also inside `sql` templates. The first version of the `min()` subquery compared `matches.tournament_id` with `matches.id`, which gave a wrong date and a full scan. It is now written out, and the fixture test catches it.
  - HTML:
    - On local D1, a snapshot of all 269 URLs (every player and statistics page of a static `main` build, plus `registro.json` and the sitemap) from the Worker before this change (`f90f765`, JSON archives) and from this branch is byte-identical. The same holds on the Previews (before `29999f7b`, after `174eca20`). No pair name shows on these pages, so the 24 names of issue 14 never appear.
    - `scripts/compare-player-pages.ts` against a static `main` build reports 24 differences, on local D1 and on the Preview. They are identical before this change. They come from `feat/d1` itself: `erik-castro` was merged into `eric-castro` (84 players, not 85), the category change wording changed ("(ascenso)"), and the preview database's category history differs.
  - Hand check: `astro dev` and `wrangler dev` against local D1 served every page (200). An unknown category, period or player answers 404, and the no-slash URL a 301. A tournament renamed in local D1 showed on the next request with no restart, and the name was then restored. The PR's Preview (`https://feat-d1-stats-tournaments-paleta-mendoza.thejuasz.workers.dev`, preview database) serves the same 269 URLs byte-identical to the "before" Preview. It answers the same 24 differences against `main`, 404 for an unknown category or player, a 301 to the slash URL, and `public, max-age=60`. The admin list (`/admin/jugadores`) was not opened by hand. Its archive check is covered by the in-memory tests and runs on `list()`, which the parity test pins.
  - **Rows read** per request (D1 `meta.rows_read`, local D1, summed over the page's queries). "Before" is `f90f765`, which read the archives from JSON. "D1 list" is the plain switch (first commit, every page reads `list()`). "Branch" is this PR.

    | Page | Before | D1 list | Branch | Branch, 50 synthetic tournaments |
    | --- | --- | --- | --- | --- |
    | `/estadisticas/` (any category, latest year) | 346 | 1,541 | 1,575 | 3,841 (10 tournaments in the year) |
    | `/estadisticas/tercera/2026/apertura/` | — | — | — | 2,347 |
    | Profile, every year (`alvaro-zulueta`, plays every tournament) | 346 | 1,541 | 1,628 | 16,569 (worst case: plays all 50) |
    | `/jugadores/`, `registro.json` | 346 | 1,541 | 594 | 930 |
    | `/sitemap-jugadores.xml` | 346 | 1,541 | 790 | 6,230 |
    | Reference: `list()` alone | — | 1,195 | — | 14,941 |

    Workers Free includes 5 million D1 rows read per day. At 50 tournaments, the D1 list variant reads about 15,600 rows on every page (about 320 views a day before the limit). The branch keeps the player list flat and bounds statistics by one year. The profile of a player who plays every tournament still grows with every tournament.
  - **Real CPU on the Preview** (the issue 15 method): the Workers analytics GraphQL API (`workersInvocationsAdaptive`, `cpuTime` quantiles), filtered by `scriptVersion` and a time window. Each page got 3 warm-up requests, then 20 sequential requests in its own window, with versions interleaved per round. Every invocation was `success`. The Previews are throwaway ones (`wrangler preview --name i16-*`) bound to the preview database:
    - before: `29999f7b` = `f90f765`
    - D1 list: `1e4cc945` = `903fc5a`
    - branch with outlines: `47bf4ce3` = `594f23f`
    - final: `174eca20` = `5625420`

    Each cell gives the p50 range across rounds, then the p90 range, in ms.

    | Page | Before (JSON memo), 5 rounds | D1 list, 2 rounds | Outlines, 2 rounds | Final, 2 rounds |
    | --- | --- | --- | --- | --- |
    | `/estadisticas/` | 5.8–10.1 / 9.5–17.9 | 12.1–14.5 / 17.0–24.0 | 13.3–15.6 / 23.9–24.0 | 8.8–11.9 / 16.8–17.8 |
    | `/estadisticas/primera/` | 5.0–9.3 / 6.5–27.7 | 11.6–13.4 / 15.2–18.8 | 10.5–15.0 / 15.9–20.3 | 8.1–10.5 / 13.2–14.4 |
    | `/estadisticas/segunda/` | 4.2–6.1 / 6.6–9.2 | 9.5–10.5 / 13.5–15.0 | 8.9–11.3 / 11.8–18.6 | 7.2–9.8 / 11.9–12.7 |
    | `/estadisticas/tercera/` | 4.7–7.5 / 5.5–12.2 | 10.8–13.9 / 12.3–32.7 | 9.8–13.9 / 10.6–19.6 | 6.4–9.4 / 10.1–10.7 |
    | `/estadisticas/cuarta/` | 4.0–8.3 / 5.8–12.6 | 9.1–12.9 / 13.5–22.0 | 9.3–11.1 / 14.3–15.6 | 6.2–8.3 / 9.5–13.0 |
    | Profile `alvaro-zulueta` (every year) | 4.1–7.0 / 6.2–21.0 | 10.5–13.1 / 16.7–18.6 | 12.5–16.4 / 19.5–21.9 | 9.5–13.0 / 16.6–22.4 |
    | `/jugadores/` | 3.0–5.8 / 3.4–10.4 | 9.4–14.0 / 14.0–19.4 | 4.8–7.0 / 6.1–9.1 | 2.9–5.9 / 4.2–7.4 |
    | `registro.json` | 2.7–4.6 / 3.3–7.3 | 6.5–7.4 / 7.9–12.7 | 4.0–4.4 / 4.9–6.1 | 2.2–4.2 / 2.9–5.7 |
    | `/sitemap-jugadores.xml` | 4.0–7.8 / 5.3–9.7 | 9.7–10.5 / 11.1–11.9 | 6.0–9.7 / 9.2–14.9 | 4.6–7.2 / 8.1–10.4 |

    - **Every statistics page and the profile run well over 10 ms on most requests once tournaments come from D1** (final build: statistics p50 6 to 12 ms and p90 10 to 18 ms; the profile p50 10 to 13 ms and p90 17 to 22 ms). No invocation failed yet, but the Free plan's flexibility covers only infrequent overruns (error 1102, issue 15).
    - The JSON baseline is already close: p50 4 to 10 ms and p90 up to 10 ms or more on some rounds. These pages had little headroom before this issue. Issue 09 measured 3 to 4 ms; the platform was noisier today, and the same pages measured higher.
    - Outlines do not lower CPU at 4 tournaments, because they add a second D1 call. They lower it for `/jugadores` and `registro.json`, which now read only who played, and they matter for growth (below).
  - **Local CPU** (built Worker under `wrangler dev`, V8 CPU profile per request over the inspector, non-idle samples at 50 µs). 20 warm-up requests, then 40 measured per page, in 3 runs. Each cell gives the median of the run p50s, then the p90 range, in ms. The load average was 4.3 to 7.3, with other agents on the machine.

    | Page | Before | D1 list | Final | D1 list, 50 tournaments | Final, 50 tournaments |
    | --- | --- | --- | --- | --- | --- |
    | `/estadisticas/` | 3.8 / 4.7–5.1 | 5.8 / 6.7–8.3 | 6.5 / 7.4–8.4 | 18.7 / 21.2–22.3 | 9.5 / 10.0–13.7 |
    | `/estadisticas/tercera/` | 4.2 / 5.0–5.9 | 5.7 / 7.3–8.6 | 6.7 / 7.6–9.1 | 16.9 / 19.9–29.0 | 9.2 / 11.9–15.4 |
    | `/estadisticas/tercera/2025/` | — | — | — | 16.8 / 19.0–21.1 | 7.9 / 10.6–11.9 |
    | Profile `alvaro-zulueta` | 3.9 / 5.3–6.0 | 5.4 / 6.3–8.4 | 6.3 / 7.4–9.7 | 18.4 / 24.0–24.7 | 20.9 / 24.6–26.5 |
    | `/jugadores/` | 3.8 / 4.6–5.4 | 5.5 / 6.5–8.4 | 3.8 / 4.8–5.4 | 16.3 / 18.3–21.8 | 4.1 / 5.3–7.3 |
    | `registro.json` | 3.3 / 4.3–5.3 | 5.0 / 5.9–6.8 | 3.2 / 4.7–6.4 | 16.1 / 18.2–22.4 | 4.0 / 5.1–7.2 |
    | `/sitemap-jugadores.xml` | 4.2 / 5.0–5.8 | 5.4 / 6.5–7.8 | 4.3 / 5.4–6.3 | 23.6 / 26.0–27.7 | 12.6 / 14.0–17.1 |

    The local profile of `/estadisticas/` on the D1 list shows where the time goes: D1 result decoding in the Worker (`d1-api` `toJson` and `toArrayOfObjects`, about 1 ms of 5.6 ms), then Drizzle's row mapping (about 0.35 ms), building the records (about 0.4 ms), and the annual tables (about 0.2 ms). The cost follows the rows returned and the number of D1 calls, not the rows the database scans.
  - **Growth (5 years).**
    - Method: a synthetic dataset built in a copy of the local D1 only, never on the preview or production databases. It has 46 more finished tournaments cloned from the real 4 (same pairs, players and results; dates moved into 2022 to 2026). That makes 10 tournaments a year (5 Apertura, 5 Clausura), 50 tournaments, 1,362 pairs and 2,677 matches. Category histories start in 2021, and positions exist for every year, so the old years' tables are as full as 2026's.
    - Projection: the real Preview p50 of the final build, times the local ratio (50 tournaments over 4) for the same page.
    - Caveats: local understates real CPU about 2 to 2.5x for these pages (D1 list: real p50 9 to 15 ms against 5.4 to 5.8 ms local). The ratio assumes the real cost scales like the local one. The worst-case profile plays every tournament; a regular player plays about two thirds.

    | Page | Final real p50 now | Local ratio (50 / 4) | Projected real p50 at 50 | D1 list projected |
    | --- | --- | --- | --- | --- |
    | `/estadisticas/` (latest year) | 8.8–11.9 | 9.5 / 6.5 = 1.5x | about 13–17 ms | 12.1–14.5 × 3.2 = about 39–46 ms |
    | `/estadisticas/tercera/` | 6.4–9.4 | 9.2 / 6.7 = 1.4x | about 9–13 ms | 10.8–13.9 × 3.0 = about 32–41 ms |
    | Profile, plays all 50 (worst case) | 9.5–13.0 | 20.9 / 6.3 = 3.3x | about 31–43 ms | 10.5–13.1 × 3.4 = about 36–45 ms |
    | `/jugadores/` | 2.9–5.9 | 4.1 / 3.8 = 1.1x | about 3–6 ms | 9.4–14.0 × 3.0 = about 28–41 ms |
    | `registro.json` | 2.2–4.2 | 4.0 / 3.2 = 1.25x | about 3–5 ms | 6.5–7.4 × 3.2 = about 21–24 ms |
    | `/sitemap-jugadores.xml` | 4.6–7.2 | 12.6 / 4.3 = 2.9x | about 13–21 ms | 9.7–10.5 × 4.4 = about 43–46 ms |

    - **The 5-year projection crosses 10 ms** for statistics (about 13 to 17 ms), the sitemap, and above all for profiles of players with many tournaments (30 ms or more).
    - The branch keeps `/jugadores` and `registro.json` flat, and it bounds statistics by one year (10 tournaments) instead of all of them. With every page reading `list()`, every page would reach about 21 to 46 ms.

  - Checks: `pnpm lint`, `pnpm format:check`, `astro check` and `pnpm build` pass. `pnpm vitest run --exclude '.claude/**'` passed 71 files, 758 tests, 0 skipped (with the preview players copy).
  - **Options (owner decision).** No stored aggregate and no memo were added.
    1. **Workers Paid ($5/month).** CPU allows 30 s and D1 includes 25 billion rows a month, with no code change. It costs money, and the priority so far is the Free plan.
    2. **Revalidated per-isolate memo.** Keep the parsed tournaments per isolate, and check one tiny change marker per request (for example a `data_version` row bumped by triggers on `tournaments`, `pairs`, `matches` and player names, which pair names derive from). A warm isolate then costs about what the JSON memo cost ("Before": real p50 4 to 10 ms), and a correction still shows on the next request.
       - Against: it contradicts this issue's "no memo" rule (though not its intent), it needs a migration and triggers, and cold isolates still pay the full read (over 10 ms).
       - Rows: about 350 per request instead of 1,500 to 16,000.
    3. **Narrower reads (no domain change to the output).** Statistics would read only the requested category's pairs and matches, plus each tournament's first and last match date. Profiles would read only the player's pairs and matches. This cuts the rows returned by about 4x for statistics and by more than 10x for profiles at 50 tournaments.
       - Limit: it cannot go below the JSON baseline (real p90 6 to 10 ms today).
       - Cost: records shaped for one category or one player, with parity tests over every page. Likely still near the limit.
    4. **Workers Cache** (`"cache": { "enabled": true }`, issue 09): a hit skips the Worker. A miss still costs over 10 ms and keeps growing, and every request is billed, static assets included.
    5. **Keep the archive JSON for these pages** until the admin can finish tournaments (phase 4). A correction to a finished tournament then still needs a deploy.
    6. **A stored aggregate** (per-tournament figures in D1): it contradicts the ADR and was not done.
- 2026-12-09: SQL aggregation spike for `/estadisticas` (owner approved). It is in [PR #47](https://github.com/juanch0x/paleta-mendoza/pull/47), which is still a draft. Profiles and the sitemap are unchanged.
  - Does waiting on D1 count toward CPU? No. [Workers limits, "CPU time"](https://developers.cloudflare.com/workers/platform/limits/#cpu-time): "Waiting on network requests (such as `fetch()` calls, KV reads, or database queries) does **not** count toward CPU time."
  - **Change:**
    - `PublicTournamentRepository.annualFigures(slugs, categoria)` returns one row per player and position for the category shown, aggregated in a single SQL query (CTEs and `GROUP BY` in `annualFiguresQuery`). It never returns a match row. It also returns the period's last match date.
    - The statistics page no longer reads any tournament in full. It ranks the rows with `annualTablesOf`, the domain's ranking and promoted-row step.
    - `buildAnnualTables` is now `annualTablesOf(annualTableEntries(...))`, and `annualTableEntries` is the reference the SQL is tested against. The in-memory repository computes `annualFigures` with it.
    - No stored aggregate, no memo, no migration.
  - **Parity:**
    - `annual-figures.test.ts` runs a plain-SQL fixture through local D1 and through the in-memory reference: every category, 7 sets of tournaments, the same rows. The tables also match `buildAnnualTables` over the full records.
    - The fixture pins:
      - a three-set win, a manually entered walkover ([12,0],[12,0]), a match tied on sets, an unscored match, an unscored final (reached, no title) and a final against an undecided side (not reached);
      - a category change in the middle of the period, a promotion before the period's last match (promoted row, unranked), and category or position only from a later year (the first entry holds);
      - a player without a category or without a position, a player in a pair of another category, a pair without a scored match (still a row), and undated, unfinished and unknown tournaments.
    - One case pins the exact ranked table, ties sorted by name.
    - The real-import parity test still resolves every statistics page of the sitemap the same as the in-memory reference.
    - HTML: the 269 URLs are byte-identical to the previous build, on local D1 and on a Preview (`d7508b8a`, preview database).
  - **Real Preview CPU** (same method): 3 rounds, final (`174eca20`) and SQL (`d7508b8a`) interleaved, 20 requests per page after 3 warm-up requests. Every invocation succeeded. Each cell gives the p50 range across rounds, then the p90 range, in ms.

    | Page | Final (outlines + records) | SQL aggregation |
    | --- | --- | --- |
    | `/estadisticas/` | 9.5–18.6 / 15.8–34.5 | 5.3–6.3 / 8.3–9.3 |
    | `/estadisticas/primera/` (same content) | 6.9–11.9 / 8.7–21.3 | 4.2–4.9 / 4.9–6.2 |
    | `/estadisticas/segunda/` | 7.8–11.7 / 12.9–22.2 | 4.4–5.2 / 6.0–10.0 |
    | `/estadisticas/tercera/` | 7.3–15.2 / 9.6–19.6 | 4.2–4.3 / 5.7–6.8 |
    | `/estadisticas/cuarta/` | 6.6–12.0 / 8.5–18.4 | 3.5–4.5 / 5.0–8.7 |

    - The platform was noisy in round 8 (the final build's p50 doubled). The SQL build, measured right after it, stayed at 4 to 5 ms.
    - `/estadisticas/` and `/estadisticas/primera/` render the same page. The bare URL measured higher in every round and in every version. It is the first page of each round, so this is likely an ordering effect; I have not verified it.
  - **Rows read** per request (local D1, `meta.rows_read`): `/estadisticas/` and primera 1,664 (final 1,575), tercera 2,173. The SQL query itself reads 1,310 for primera and returns about 20 rows instead of every pair and match. At 50 synthetic tournaments: `/estadisticas/` 3,976, tercera 5,335, tercera/2025 5,241, tercera/2026/apertura 3,229. That is about 1,000 statistics views a day of the 5M Free rows read per day.
  - **Local CPU and projection to 50 tournaments.** Local means `wrangler dev`, the V8 profile per request, 40 requests in 3 runs. The machine's load average was 20 to 29 (other agents), but both builds ran interleaved under the same load.

    | Page | Final, 4 tournaments | Final, 50 | SQL, 4 | SQL, 50 | Projected real SQL p50 at 50 |
    | --- | --- | --- | --- | --- | --- |
    | `/estadisticas/` | 5.5 | 8.1 | 4.5 | 4.8 | 5.3–6.3 × 1.07 = about 6–7 ms |
    | `/estadisticas/primera/` | 5.3 | 7.3 | 4.5 | 5.0 | 4.2–4.9 × 1.11 = about 5 ms |
    | `/estadisticas/tercera/` | 5.0 | 7.4 | 4.3 | 5.4 | 4.2–4.3 × 1.26 = about 5–5.5 ms |
    | `/estadisticas/tercera/2025/` | — | 7.8 | — | 5.3 | — |

    Each local cell is the median p50 in ms. With SQL, CPU barely grows with the number of tournaments. With the final build it grows by about 1.5x.
  - **What is left:** about 4 ms (real p50) for `players.list()` (3 queries, every player with their history), the outlines, the categories and the Astro render. The p90 of the bare `/estadisticas/` (8 to 9 ms) and some segunda rounds (up to 10 ms) are still above the issue's 7 ms bar.
  - The same approach would apply to profiles (`buildPlayerStats`: per-tournament figures for one player) and the sitemap. That is the owner's decision.
- 2026-12-09: Where the SQL version's CPU goes (measurement only, no code change).
  - **Method.** Real Preview CPU from the analytics GraphQL API, as before. I also read `startupCpuTimeUs` (cold isolates), `gcTimeUs` and `fullGcCount` from `workersInvocationsAdaptive`. Every window got 3 warm-up requests, then 20 measured.
    - **Order:** on `i16-sql` (`d7508b8a`), 4 rounds of `/estadisticas/`, primera, segunda and `/jugadores/`, rotated so each page sits in each position once.
    - **Breakdown:** an instrumented build on Preview `i16-probe` (`e60d571e`). The probe code was not committed. It adds endpoints that do one step each and return a few bytes:
      - empty: the platform and Astro floor;
      - a Layout, Header and Footer page;
      - one `SELECT 1`;
      - `players.list()`, `categories.list()`, `outlines()` and `annualFigures()` alone;
      - all the page's reads; the reads plus `annualTablesOf`; `resolveStatisticsPage`;
      - the real pages.

      3 rounds in shuffled order. Each component is the difference of medians within the same run.
    - **Why not timers:** `performance.now()` and `Date.now()` do not advance during CPU work on Workers, so they cannot split CPU.
    - **Local cross-check:** the V8 profile per request under `wrangler dev`.
  - **Order effect: none.** Over 4 rotated rounds, the p50 medians are `/estadisticas/` 4.2, primera 4.3, segunda 4.4 and `/jugadores/` 3.4 ms. The p90 medians are 5.8, 6.4, 6.1 and 5.9 ms. First place in a round is not systematically higher (stats p50 at position 1: 5.0, 4.1, 4.0). The earlier gap between `/estadisticas/` and primera was noise.
    - **Cold starts:** no measured window had any (`startupCpuTimeUs` = 0 everywhere); the warm-up absorbs them.
    - **GC:** about 0.35 ms per stats request on average, about 1.1–1.4 ms at p90. One window had a full GC: 22.7 ms of GC over 20 requests, and its p90 rose to 10.5 ms.
  - **Breakdown** (real p50 medians over 3 shuffled rounds, ms). This run fell in a noisier period: the same pages measured 1.8x higher than in the order run. Absolute levels drift with the platform; the differences are what count. Error margin: about ±1 ms for each difference.

    | Component | Real ms | How |
    | --- | --- | --- |
    | Platform and Astro routing floor (empty endpoint) | 0.9 | empty |
    | Fixed cost of one D1 call (1 row) | about 0.5 | `SELECT 1` − empty |
    | `players.list()` (3 queries, 342 rows: players, histories, positions) | about 2.1 | players − empty |
    | `outlines()` (1 query, 4 rows) | about 1.0 | outlines − empty |
    | `categories.list()` (1 query, 4 rows) | about 0.9 | categories − empty |
    | `annualFigures()` (1 query, 14 rows) | about 0.8 | figures − empty |
    | All of the page's reads together | 4.5 | data − empty (5.4 − 0.9) |
    | Domain (`annualTablesOf`, `buildPeriodViews`) | about 0.1–0.3 | below noise (domain − data: +1.1 primera, −0.1 segunda); local profile 0.1 ms |
    | Render to HTML: primera 19.3 KB, segunda 24.5 KB | about 2.0 | page − resolve: 7.7 − 5.6 and 7.5 − 5.5 |
    | of which Layout, Header and Footer (7.8 KB) | about 0.9 | layout page − empty |
    | Whole page | 7.5–7.7 (4.2–4.4 in the quieter order run) | |

    - **GC per request:** about 0.02 ms for single queries, 0.4–0.5 ms for the reads, 0.8–0.9 ms for whole pages (the render allocates), and 0.95 ms for `/jugadores/` (41 KB of HTML).
    - **Local cross-check** (`wrangler dev`, 3 runs, load average 34–37): the same steps give a similar split. Empty 1.5, players 2.5, the reads 3.5, the page 3.9 ms. D1 result decoding (`d1-api` `toJson` and `toArrayOfObjects`) is about 0.6 ms of the page's 3.6 ms, and `annualTablesOf` about 0.1 ms.
    - The "local understates real by 2 to 2.5x" ratio from earlier does not hold in general. It matches the noisy periods; in quiet periods local and real are about equal.
  - **What dominates.**
    - **The p50 is mostly D1 reads (about 60%) and render (about 25%).** Within the reads, `players.list()` is the largest piece: the page needs about 20 players, but it reads and decodes all 84, with 174 history rows and 84 position rows. Each D1 call costs about 0.5 ms on its own, and a page makes 6 calls.
    - **The p90 is p50 plus about 2 to 4 ms of GC and platform jitter.** That excess shows on the empty endpoint too (p90 1.5–2.4 against p50 0.9), and occasional single requests of 10–30 ms show on every page, including `/jugadores/`.
    - To keep the p90 under 7 ms in noisy periods, the p50 has to be about 3 ms or less.
  - **Realistic levers** (not implemented; savings in real ms at p50):
    1. **Have `annualFigures` return what each row shows: the name, plus the category held at the period's end (for the promoted mark).** Then drop `players.list()` from the statistics page. Saves about 2 ms and part of the GC. It needs a slice of `nombreOficial` and `categoryOn` in SQL, with parity tests.
    2. **Run outlines and categories (plus players, if still needed) in one `db.batch`.** Fewer D1 calls: saves about 0.5–1 ms. Picking the period in SQL would let `annualFigures` join that batch too.
    3. **Lighter HTML:** less markup in Layout, Header and Footer, or in the table. Probably 0.3–0.8 ms of the 2 ms render.
    4. **Drizzle mapping and raw arrays** (`.raw()` instead of objects): about 0.1–0.3 ms.
    5. **Response cache** (Workers Cache, or the Cache API keyed by URL with the current `max-age=60`). Hits come close to the 0.9 ms floor; a correction shows within 60 s. That is staleness by design, which the issue's "no memo" intent may or may not accept.

    Levers 1 and 2 together should bring the statistics p50 to about 2.5 ms in quiet periods and about 4.5 ms in noisy ones. The p90 would then be about 5–8 ms: under 10 ms, but not reliably under 7 ms in noisy periods.

- 2026-12-09: SQL rollout to the stats, profile and sitemap pages (owner approved), with a portable data layer. Local only: remote D1 reads are blocked until 2026-12-10 00:00 UTC. In [PR #47](https://github.com/juanch0x/paleta-mendoza/pull/47) (draft), commit `9397722`.
  - **Change:**
    - `PublicPageReads` (in `types.ts`) is a new store-neutral interface with one method per page: `statistics(request)`, `annualFigures(slugs, categoria)`, `profile(slug)` and `sitemap()`. Pages and server modules depend only on it.
    - `createD1PublicReads` (`d1.ts`) runs each page's reads as one D1 batch. Drizzle's `db.batch` cannot bind parameters of raw `sql` queries (0.45), so a small `batchRows` helper compiles them and calls `D1Database.batch`.
    - `createInMemoryPublicReads` (`memory.ts`) computes the same results with the domain. It is the reference.
    - **Statistics:** `players.list()` is gone. The annual rows carry the player's name and their category at the period's end (the promoted mark). The one batch also guesses the requested period and category from the URL in SQL and reads that guess's figures. The page still resolves the request with the domain. It uses the guess only when its category and tournaments match, and otherwise asks `annualFigures` again: a second round trip, never a wrong table.
    - **Profile:** the player, their history, the tournaments they played, the categories and one aggregated row per own pair and tournament (`PairRecord`), all in one batch. The domain's `historialOf` adds up those rows. `buildPlayerStats` now uses the same path (`playerPairRecords`).
    - **Sitemap:** players, category holders, outlines, `pairs (tournament_id, player_1_id, player_2_id)` and categories, joined in the Worker. Each table is read once.
  - **Parity:**
    - `public-page-reads.test.ts` is a contract suite written against the interface. In-memory and D1 run the same tests: equality with the reference, pinned tables, a pinned pair record (walkover, unscored match, semifinal, won final), every statistics URL's guess, and the sitemap.
    - The real-data parity test now also checks every profile's figures against `buildPlayerStats`, and every statistics table against `buildAnnualTables` over the full records.
    - Local 269-URL snapshot: byte-identical to the previous build.
    - Tests: 784 passed, 0 skipped. Lint, `format:check`, `astro check` and `build` are clean.
  - **Rows read** per request (local D1, `meta.rows_read`):

    | Page | Before (this PR, previous commit) | Now, 4 tournaments | Before, 50 synthetic | Now, 50 synthetic |
    | --- | --- | --- | --- | --- |
    | `/estadisticas/` | 1,664 | 1,305 | 3,976 | 3,597 |
    | `/estadisticas/tercera/` | 2,173 | 1,804 | 5,335 | 4,906 |
    | `/estadisticas/tercera/2025/` | — | — | 5,241 | 4,607 |
    | Profile `alvaro-zulueta` (plays every tournament) | 1,628 | 228 | 16,569 | 2,452 |
    | `/jugadores/`, `registro.json` (unchanged) | 594 | 594 | 930 | 930 |
    | `/sitemap-jugadores.xml` | 790 | 292 | 6,230 | 1,637 |

    D1 calls per page: statistics 1 batch of 4 queries (was 6 calls), profile 1 batch of 6, sitemap 1 batch of 5.
  - **Query plans** (`EXPLAIN QUERY PLAN`, local D1, at 4 and at 50 tournaments): every lookup on `matches`, `pairs`, `players`, `player_categories` and `player_positions` uses an existing index. The remaining scans are `tournaments` (one row per tournament), the CTEs themselves, `json_each` over one match's sets, and the sitemap's single pass over `pairs`, which it needs in full. In statistics, `period AS MATERIALIZED` stopped four re-evaluations of the period (about 10% fewer rows). Materializing the profile's `own` CTE made it 3.5x worse, so it is not used. **No index and no migration are needed.**
  - **Porting to Postgres** (or another SQL store). What would change:
    1. A new adapter that implements `PublicPageReads` and adds itself to `ADAPTERS` in `public-page-reads.test.ts`. Pages, server modules and the domain stay as they are.
    2. The three helpers in the `SQLITE` object in `d1.ts`, which the comment there spells out. Set counts from the JSON sets: `jsonb_array_elements` and `jsonb_array_length` instead of `json_each`, `json_extract` and `json_array_length`. The year of a date: `EXTRACT(YEAR FROM ...)` instead of `substr` and `CAST`.
    3. `batchRows`: D1's batch becomes one `REPEATABLE READ` transaction over the same queries. A pipeline alone is not enough: the statistics guess is only safe when its figures and the outlines the page checks it against come from one snapshot, as a D1 batch guarantees. (Corrected on 2026-12-10 after review.)
    4. Schema types: `scheduled_at` and `since` would be `timestamp` and `date` instead of ISO text. The comparisons in the queries stay the same, but the adapter's JS does not: Postgres drivers return `Date` objects, so `toOutlines` (which slices `first_match` to its first 10 characters) must format the date instead. `MATERIALIZED` CTEs need Postgres 12 or newer. Set scores are cast to integers in SQL (`CAST(... AS INTEGER)`), which Postgres also needs for `s->>0`.
    5. Everything else is standard SQL: CTEs, `GROUP BY` with every selected column, `CASE ... THEN 1 ELSE 0 END` instead of boolean sums, `COALESCE`, `UNION`, joins, a bound `LIKE` pattern instead of `||`, and correlated `ORDER BY ... LIMIT 1` subqueries.
  - **Not done yet** (blocked until 2026-12-10 00:00 UTC): the real Preview CPU (1 warm-up plus 15 requests per page, 2 rounds, for `/estadisticas/`, primera, `alvaro-zulueta`, the sitemap and `/jugadores/`, against `i16-sql`), and one remote snapshot on the final Preview. Budget: 5 pages × 16 requests × 2 rounds × 2 versions = 320 requests, plus one 269-URL snapshot = 589 of the 600-request cap. The previews `i16-before`, `i16-final` and `i16-probe` were deleted. `i16-sql` is kept until the new numbers are in.
- 2026-12-10: Review fixes and the real Preview CPU of the rollout. In [PR #47](https://github.com/juanch0x/paleta-mendoza/pull/47), which is still a draft: `54f888d` (fixes) and `2644898` (the corrected porting note above).
  - **Fixes:**
    - Annual table ties of figures and name now break by player slug, so every store's row order gives the same table.
    - The tournament repository keeps only `list` and `playerSlugs`. The unused outline and record reads, and `TournamentOutline.parejas`, are gone.
    - Set scores are cast to integers in SQL and read as numbers in JS, so a score stored as text counts the same in both.
    - `batchRows` fails loudly before a statement binds more than 100 parameters (D1's limit).
    - New contract cases: duplicate names, a position change across years, a promotion on the first match date, a final tied on sets and text scores.
    - Tests: 791 passed, 0 skipped. The local 269-URL snapshot is byte-identical.
  - **Real Preview CPU** (the analytics GraphQL API, `cpuTime` quantiles per window, 1 warm-up plus 15 measured requests). `i16-sql` (`d7508b8a`) ran 1 round, interleaved per page with the first round of the new build (`3e2f2e6e`). The new build ran a second round in reverse page order. Every invocation succeeded. Cells are p50 / p90 in ms.

    | Page | Before (`i16-sql`) | New, round 1 | New, round 2 | p90 ≤ 7 ms (new) |
    | --- | --- | --- | --- | --- |
    | `/estadisticas/` | 4.8 / 8.1 | 4.2 / 6.3 | 2.7 / 3.2 | yes |
    | `/estadisticas/primera/` | 9.6 / 13.3 | 3.1 / 4.4 | 3.1 / 5.1 | yes |
    | Profile `alvaro-zulueta` | 15.4 / 20.1 | 3.2 / 6.6 | 3.5 / 4.1 | yes |
    | `/sitemap-jugadores.xml` | 9.8 / 17.7 | 3.1 / 4.0 | 3.3 / 4.3 | yes |
    | `/jugadores/` (code unchanged) | 8.4 / 17.5 | 4.4 / 7.4 | 3.6 / 4.1 | round 2 only |

    - Two `i16-sql` windows overlapped slightly in analytics: the sitemap window counted 11 requests and `/jugadores/` 19, instead of 15 each.
    - `/jugadores/` runs the same code in both builds, so its 7.4 ms in round 1 is noise. That noise is also the uncertainty in the other cells.
  - **Remote snapshot** on the final Preview: 269 URLs, byte-identical to the `i16-sql` snapshot.
  - **Remote budget:** 509 of the 600-request cap (240 CPU requests plus 269 for the snapshot). No production DB commands were run, and no data was written to the preview DB.
  - **Previews:** `i16-sql`, `i16-rollout` and `i16-review` are deleted.
