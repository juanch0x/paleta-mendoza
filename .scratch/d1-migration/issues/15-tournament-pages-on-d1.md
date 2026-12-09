# 15: Tournament pages and /torneos read D1 on demand

**What to build:** `/torneos` and `/torneos/<slug>` render on demand from D1 through the repository of issue 14, with the same caching as the player pages (issue 09), so a finished tournament added or corrected in D1 shows up without a deploy. The archive JSON still exists in this issue (deleted in 17), so the parity test of 14 keeps guarding the switch.

- **`/torneos`** (`prerender = false`): lists the `finished` tournaments newest first, with the derived display date, name and club logo, instead of importing `registro.json`. The active-tournament card above the list keeps reading `activeTournamentConfig` and `hasActiveTournament()` (the Sheets tournament); deriving it from an `in_progress` tournament is phase 4.
- **`/torneos/<slug>`** (`prerender = false`): `getStaticPaths` becomes request-time resolution. An unknown slug, or a tournament that is not `finished`, answers 404 the way issue 09 does (empty 404, trailing-slash 301). The page is a light shell (owner decision on PR #46, after real Preview CPU of the full server render was over 10 ms): the server reads only the tournament summary by slug (one query) and renders the production header (`TournamentIdentity`, not hydrated: eyebrow "Torneo histórico · <fecha>", edition as `<h1>`, host club, crest), `<title>` and meta description from the name, and skeleton blocks (`aria-busy`, visually hidden "Cargando torneo…", reduced motion respected). The `ActiveTournament` island (`client:load`, no large props) fetches the pairs and matches from `/api/torneos/<slug>.json` and renders what it rendered before; a failed fetch shows a Spanish error with a "Reintentar" button, and a 404 from the endpoint shows "Este torneo ya no está disponible." with a "Ver torneos" link (no retry).
- **`/api/torneos/<slug>.json`** (`prerender = false`): answers a finished tournament's `parejas` and `partidos` (the island's data shape) from D1 `get(slug)`, `public, max-age=60`. An unknown or not finished slug answers a JSON 404, and a failed D1 read an uncached JSON 500 with no detail. Not an admin route (no auth, no CSRF) and not in any sitemap. D1 through this endpoint is the single source of truth; nothing is prerendered.
- Both read through a small loader in `src/server/public/` tested with in-memory repositories, like `pages.ts`. A failed D1 read shows the uncached friendly error page (500), with no error detail.
- **Caching:** `Cache-Control: public, max-age=60`, as issue 09 decided; no Workers Cache.
- **CPU and reads:** measure the request time of `/torneos/<slug>` for the largest tournament (Villa Emilia, 61 matches) and `/torneos` on the built Worker (`wrangler dev`, local D1), and the rows read per request (D1 `meta.rows_read`). Record both here. If a page is near the Workers plan CPU limit, stop and report before adding any stored aggregate (ADR: computed on read).
- **Sitemap:** tournament pages leave the static sitemap when they stop being prerendered. Add their URLs to the on-demand sitemap (`src/pages/sitemap-jugadores.xml.ts`, or a sibling listed in `robots.txt`).
- **Comparison:** `scripts/compare-tournament-data.ts` compares the endpoint JSON with the archive JSON for every tournament (only pair ids and the pair names listed in issue 14 may differ) and checks each shell. The parity test renders the island from the endpoint data and from the archive record and compares the HTML.

**Who:** an agent.

**Blocked by:** 14. Do not merge before the owner has applied the 13 migration and the 14 import to production (the `feat/d1` Worker reads the production database).

**Status:** resolved

- [ ] `/torneos` and `/torneos/<slug>` render on demand from D1; neither imports `registro.json` nor `jsonArchivedTournamentRepository`
- [ ] Unknown slugs and non-finished tournaments answer 404 (tested with in-memory repositories)
- [ ] Every URL the static build produced under `/torneos` answers 200 on demand; the endpoint data and the island render match the archive, except the expected pair names
- [ ] A failed D1 read answers an uncached 500 with no detail
- [ ] Public responses carry `public, max-age=60`
- [ ] CPU time and rows read of both pages recorded here
- [ ] Tournament URLs are in an on-demand sitemap listed in `robots.txt`
- [ ] Checked by hand on `astro dev` against local D1 and on the PR's Preview against the preview database

## Comments

- 2026-12-09: Implemented in [PR #46](https://github.com/juanch0x/paleta-mendoza/pull/46) (draft), which targets `feat/d1`. **It stops here because of CPU (see below).** Not merged.
  - On demand from D1: `/torneos` and `/torneos/<slug>` (`prerender = false`) read `createD1ArchivedTournamentRepository` through `src/server/public/tournaments.ts`. The D1 source is in `tournament-sources.ts`, so `sources.ts` stays free for issue 16. The active-tournament card still reads `activeTournamentConfig` and `hasActiveTournament()`. An unknown slug, a draft and a tournament in progress answer an empty 404. The other URL form gets a 301 to the trailing-slash URL. A failed D1 read shows the uncached 500 page, or an uncached 503 for the sitemap, with no detail. Public responses carry `public, max-age=60`. Tests cover the in-memory repositories and the D1 repository on local D1 for the draft and in-progress cases.
  - Sitemap: `/sitemap-torneos.xml`, a sibling of `/sitemap-jugadores.xml`, is listed in `robots.txt`. The static sitemap no longer lists the four tournament pages. `/torneos/` stays in it, as `/jugadores/` does, because `@astrojs/sitemap` also lists on-demand routes without parameters.
  - HTML: `scripts/compare-tournament-pages.ts` compared the 5 static `/torneos` pages with the built Worker on local D1 and found 0 differences. It accepts only the pair ids (matched by category and players) and the 24 pair names of issue 14; all 24 were seen. The list moved to `src/data/repositories/expected-pair-name-changes.ts`, which the parity test also uses. Key order inside the island props is ignored, because the Regatas JSON lists `sets` before `nota`.
  - Rows read (D1 `meta.rows_read`, local D1, 4 tournaments): 8 + 545 + 642 = **1,195 rows per request** for the 3 batched queries. That figure is the same for `/torneos`, any `/torneos/<slug>` and the sitemap, because each one reads every finished tournament. It grows with every tournament (about 300 per tournament at this size).
  - CPU and request time: a V8 CPU profile of the built Worker under `wrangler dev` (inspector, 40 requests per page, minimum of 5 runs) counts the non-idle time per request. The machine was under load (load average 5 to 19), and runs varied up to 2x, so these figures are rough.

    | Page | Busy time per request | Wall time (median) |
    | --- | --- | --- |
    | `/torneos/clausura-villa-emilia-2026/` (61 matches) | ~8.2 ms (~10 ms before the fix below) | ~10 ms |
    | `/torneos/clausura-regatas-2026/` (61 matches) | ~8.1 ms | ~9.5 ms |
    | `/torneos/` | ~4.3 ms | ~5 ms |
    | `/sitemap-torneos.xml` | ~3.6 ms | ~3.9 ms |
    | `/jugadores/` (reference, issue 09) | ~3.8 ms | ~3.9 ms |

    The largest single cost was `ActiveTournament`'s `formatDateTime`, which built an `Intl.DateTimeFormat` for every match (about 22% of the page). It is now built once, and the output is unchanged (the comparison passes). What remains is spread across Astro rendering, the island's props serialization and hashing (about 100 KB of props for 61 matches), React SSR (about 1.8 ms in Node with production React), D1 row decoding and GC. **The two largest tournament pages are near the Workers Free plan limit of 10 ms CPU.** No stored aggregate was added, as this issue asks. This needs an owner decision before merge. The options are measuring real CPU on the Preview (dashboard: Observability, CPU), turning on Workers Cache, rendering less on the server, or a paid plan.
  - Deviations: the comparison is a sibling script, not an extension of `compare-player-pages.ts`, because pair ids live in the island props and need structural matching. `compare-player-pages.ts` only learns to ignore the trailing slash on `/torneos` links, because the header now links to `/torneos/`.
  - Preview (`https://feat-d1-tournament-pages-paleta-mendoza.thejuasz.workers.dev`, preview database): the comparison script found 0 differences over the 5 pages, with 24 of 24 expected pair names. An unknown slug answers 404, `/torneos` answers 301, pages carry `public, max-age=60`, and `robots.txt` lists `/sitemap-torneos.xml` with 5 URLs. Hand-checked on `astro dev` against local D1 as well. CPU on the Preview was not captured; it needs the dashboard.
- 2026-12-09: Each page now reads only what it shows (owner request on PR #46), and CPU was re-measured, including real CPU on the Preview. **Real CPU of the tournament pages is above the Free plan's 10 ms**, so the PR stays a draft.
  - Reads: `createD1ArchivedTournamentRepository` gained `get(slug)` and `summaries()` (new `FinishedTournamentRepository` in `types.ts`). `get` runs the same 3 queries in one batch, filtered to one finished tournament. `summaries` is one query (tournament, club and the first match's `scheduled_at` via `min()`) and reads no pair. `list()` is unchanged (parity test, issue 16). `/torneos/<slug>` uses `get`, and `/torneos` and the sitemap use `summaries`. HTML comparison: 0 differences on local D1 and on the Preview, with 24 of 24 expected pair names.
  - Rows read per request (D1 `meta.rows_read`, local D1 with the real 4 tournaments):

    | Page | Before | After |
    | --- | --- | --- |
    | `/torneos/clausura-villa-emilia-2026/` | 1,195 | 278 (2 + 152 + 124) |
    | `/torneos/clausura-regatas-2026/` | 1,195 | 281 (2 + 156 + 123) |
    | `/torneos/` | 1,195 | 225 (1 query) |
    | `/sitemap-torneos.xml` | 1,195 | 225 (1 query) |
    | `/jugadores/` (reference) | 346 (players 342 + categories 4; archives from JSON) | 346 |

  - Local CPU: built Worker under `wrangler dev` with local D1. One V8 CPU profile per request over the inspector, counting non-idle samples (50 µs interval). 20 warm-up requests, then 60 measured per page, in 3 runs. The table shows the median of the 3 run medians, and the p90 range across runs. The load average was 3.0 to 5.8 (1 min) during the runs, and other agents were using the machine. Single requests reach up to 12 to 17 ms (GC).

    | Page | Before median / p90 | After median / p90 |
    | --- | --- | --- |
    | Villa Emilia | 5.9 / 9.2–9.6 ms | 5.5 / 8.8–9.2 ms |
    | Regatas | 6.0 / 9.2–9.6 ms | 5.6 / 7.9–8.9 ms |
    | `/torneos/` | 3.6 / 4.2–4.4 ms | 2.5 / 3.0–3.2 ms |
    | Sitemap | 3.3 / 3.9 ms | 2.3 / 2.6–2.9 ms |
    | `/jugadores/` | 2.9 / 3.3–3.6 ms | 2.9 / 3.4–3.5 ms |

  - Real CPU on the Preview: `wrangler tail` does not see Preview requests (tried with `--version-id` and `--ip self`: no events). The Workers analytics GraphQL API (`workersInvocationsAdaptive`, `cpuTime` quantiles, filtered by `scriptVersion` and a time window) works with the existing wrangler login. Method: each page was hit 20 times in its own window (after 3 warm-up requests) on the deployment before this change (`126e1c72`, f3c9eac) and after it (`247d91fc`, bbb58c8). Every invocation was `success`; there was no `exceededCpu`.

    | Page | Before p50 / p90 / max | After p50 / p90 / max |
    | --- | --- | --- |
    | Villa Emilia | 15.4 / 21.9 / 27.3 ms | 15.4 / 24.6 / 26.5 ms (3 more windows: p50 16.8, 24.1, 14.0 ms) |
    | Regatas | 10.8 / 16.3 / 20.9 ms | 12.6 / 17.6 / 27.9 ms |
    | `/torneos/` | 4.0 / 6.4 / 7.1 ms | 3.1 / 3.6 / 8.8 ms |
    | Sitemap | 3.2 / 4.9 / 5.7 ms | 1.8 / 2.1 / 2.3 ms |
    | `/jugadores/` | 2.7 / 3.3 / 5.9 ms | 3.9 / 5.6 / 6.4 ms |

    Local profiling understates the tournament pages about 2.5x. It matches the real figure for `/jugadores/`. Reading only one tournament cut rows read by 4x, but not real CPU: the cost is rendering, not D1.
  - Experiment (a separate Preview, `i15-exp-client-only`, built from this branch with the island changed to `client:only="react"`, measured with the same method and deleted afterwards): Villa Emilia p50 8.4 to 11.1 ms, p90 about 15.5 ms; Regatas p50 6.4 to 7.1 ms. Skipping the island's server render saves about a third. What remains is mostly the island props (about 100 KB for 61 matches, serialized and hashed by Astro) and the page.
  - Cloudflare docs (Workers limits): the Free plan allows 10 ms of CPU per request. "Each isolate has some built-in flexibility to allow for cases where your Worker infrequently runs over the configured limit. If your Worker starts hitting the limit consistently, its execution will be terminated" (error 1102). These two pages are over 10 ms on most requests, so with real traffic they risk 1102.
  - Options (owner decision):
    1. **Workers Paid ($5/month):** the limit becomes 30 s, with no code change. It costs money; 10M requests and 30M CPU ms are included per month, far above this site's traffic.
    2. **Workers Cache** (`"cache": { "enabled": true }`, issue 09): a cache hit skips the Worker, so the cost is paid about once a minute per location. A miss still costs about 15 ms, and the risk remains on misses. It bills every request, static assets included, at the Worker request rate.
    3. **Smaller island props:** send each pair once and refer to it by id in matches (today every match repeats both pairs), and drop `jugadores` from the props. This changes `ActiveTournament`, which the live tournament shares. The saving is unmeasured; props are the largest remaining cost.
    4. **`client:only` island:** saves about a third (measured above), but the tournament content needs JavaScript: no server HTML for search engines, and a blank area while the island loads on slow phones (older users). Alone it still leaves Villa Emilia around 10 ms.
    5. **Keep finished tournaments prerendered** and rebuild when one changes. This gives up "shows without a deploy" for corrections.
    6. **A stored aggregate (pre-rendered HTML or props per finished tournament):** this contradicts the ADR (computed on read) and was not done.
- 2026-12-09: **Shell + endpoint** (owner decision on PR #46). The rejected options were: server-rendering the island (real CPU over 10 ms, above), prerendering (a deploy for every correction), and Workers Paid (the priority is to stay on the free plan).
  - `/torneos/<slug>/` is a shell. The server reads `summary(slug)`, one query for the slug, name, club and logo, plus the first match date via `min()`. It renders the crest, the name, the `<title>` and the meta description, and a skeleton. `TournamentFromEndpoint` (`client:load`, one `src` prop) fetches `/api/torneos/<slug>.json` and renders `ActiveTournament` as before. On failure it shows "No pudimos cargar el torneo. Revisá tu conexión y probá de nuevo." with a "Reintentar" button. It takes the URL as a prop and refetches on retry, so phase 4 can poll it; polling is not built.
  - The endpoint `/api/torneos/<slug>.json` reads `get(slug)` and returns `{ parejas, partidos }` with `public, max-age=60`. It returns a no-store JSON 404 (`{"error":"not-found"}`) for an unknown or unfinished slug, and a no-store JSON 500 (`{"error":"unavailable"}`) with no detail when D1 fails. `adminRouteKind` leaves `/api/torneos/*` public, so it gets neither auth nor CSRF; a test pins this. The sitemaps do not list it.
  - Comparison. The HTML comparison of the island props was replaced, because the shell's HTML no longer holds the fixture:
    - (a) `scripts/compare-tournament-data.ts` fetches the endpoint for each of the 4 tournaments and compares it with the archive JSON, after mapping pair ids back by category and players and the 24 listed names back to the archive text. Key order is ignored. It also checks each shell's `<h1>`, `<title>` and endpoint URL. Result: 0 differences on local D1 and on the Preview, and 24 of 24 expected name changes seen.
    - (b) The parity test ("the tournament page island") renders `ActiveTournament` with `renderToStaticMarkup` twice: from the D1 record after a JSON round trip, and from the archive record. The two HTML outputs are equal once pair names are mapped back. With the preview players, a second test checks that the only differences are the expected registry names.
    - Why this split: (a) proves the data is the same, and (b) proves the island renders that data the same, without a browser in CI.
  - Real CPU on the Preview (deployment `5b6c5804`, commit 8c4e498), measured with the analytics GraphQL method described above: 3 warm-up requests per path, then 3 rounds (20, 20 and 40 requests). Every invocation succeeded with 0 errors. Each cell gives p50 / p90 / max in ms. Some 20-request windows show fewer requests because analytics sample them.

    | Path | Round 1 (20) | Round 2 (20) | Round 3 (40) | Size |
    | --- | --- | --- | --- | --- |
    | Shell Villa Emilia | 5.2 / 5.8 / 6.8 | 4.6 / 9.2 / 11.9 | 3.5 / 5.0 / 10.9 | 14,851 B HTML |
    | Shell Regatas | 3.4 / 7.5 / 13.4 | 2.9 / 4.3 / 5.3 | 2.8 / 4.2 / 6.2 | 14,776 B HTML |
    | Endpoint Villa Emilia | 2.9 / 6.1 / 7.6 | 3.1 / 4.4 / 10.4 | 2.7 / 4.0 / 13.5 | 25,994 B JSON |
    | Endpoint Regatas | 3.3 / 4.9 / 14.0 | 3.0 / 6.1 / 15.5 | 2.5 / 6.5 / 10.4 | 26,384 B JSON |
    | `/torneos/` | 2.6 / 6.0 / 11.9 | 2.8 / 5.4 / 5.7 | 2.8 / 4.3 / 5.5 | 11,299 B |
    | `/jugadores/` | 4.1 / 4.6 / 4.7 | 3.4 / 4.9 / 5.1 | 3.4 / 6.4 / 6.4 | 41,301 B |

    - Compared with the full server render, the Villa Emilia p50 fell from about 15 ms to about 3.5–5 ms. The shell and the endpoint now cost about the same as `/torneos/` and `/jugadores/`.
    - Two of the twelve 20-request p90s for the shell and the endpoint were over 7 ms (9.2 and 7.5). In the 40-request round all four are under 7 ms (4.0 to 6.5).
    - Single requests of 10 to 15 ms occur on every path, including `/torneos/` (11.9 ms). That points to platform noise (isolate start, GC), not page cost.
    - Responses are uncompressed byte counts; the HTML used to carry about 100 KB of island props.
  - Time to content (optional): headless Chrome 158 with 4x CPU throttling, a 390 px viewport, 150 ms latency and 1.6 Mbps down. On the Preview, Villa Emilia went from navigation to the first pair name in 1.8 to 1.9 s (first run 2.5 s; 5 runs, cache disabled). Blocking `/api/torneos/*` shows the alert with "Reintentar", and the retry loads the tournament.
  - Checks: lint, format check, `astro check` and `pnpm build`, and `pnpm vitest run --exclude '.claude/**'` (71 files, 731 tests) all pass. The PR is marked ready, since the shell and endpoint p90 are under about 7 ms. It still must not merge before the 13 migration and the 14 import reach production.
- 2026-12-09: Review fixes on PR #46 (owner approved).
  - **Copy:** the error now reads "No pudimos cargar el torneo. Revisá tu conexión y probá de nuevo.", in the site's voseo. The endpoint's error bodies stay English machine codes, `{"error":"not-found"}` (404) and `{"error":"unavailable"}` (500). The README and `src/data/tournament-data.ts` document them.
  - **Header:** the shell renders `TournamentIdentity` on the server without hydration, as production does: the eyebrow "Torneo histórico · <fecha>", the edition as `<h1>`, the host club and the crest. `TournamentSummary` gained `edition`, derived from the name with no extra query. `<title>` and the meta description stay as before. `scripts/compare-tournament-data.ts` takes an optional reference origin and compares the header HTML. Against `https://paleta-mendoza.pages.dev`, all 4 headers are equal, both on local D1 and on the Preview.
  - **404:** the island now treats an endpoint 404 as its own "gone" state. It shows "Este torneo ya no está disponible." with a "Ver torneos" link to `/torneos/` and no retry. A network failure, a 500 or a malformed payload still shows the retry.
  - **Focus:** the island's container has `tabIndex={-1}`, and pressing "Reintentar" moves focus to it. It stays there while the skeleton and then the tournament replace the button. Headless Chrome confirmed it on local and on the Preview: `DIV tabindex=-1` after the retry and after the load, not `<body>`.
  - **State logic:** the logic left the component and moved into `createTournamentLoader` and `fetchTournamentData`, which never throws and returns `ready`, `gone` or `failed`. `isTournamentData` checks each pair and match, so a malformed payload lands in the failed state. Tests without a DOM cover four cases: failed, then retry, then ready; a 404 going to gone; a late answer to an earlier request after a retry being ignored; and an answer after dispose being ignored.
  - **CPU spot-check:** real Preview CPU of the shell with the header on deployment `be1063d8` (commit b0c9d50). Each window had 3 warm-up and 20 measured requests, with 0 errors. Results as p50 / p90 / max:
    - Villa Emilia: 4.5 / 7.4 / 9.2 ms, and in a second window 4.6 / 5.7 / 6.5 ms.
    - Regatas: 4.1 / 5.3 / 5.9 ms.

    That is in line with the shell without the header (p50 3.5 to 5.2 ms). The HTML grew from 14,851 to 15,157 B.
  - **Checks:** lint, the format check, `astro check`, `pnpm build`, and `pnpm vitest run --exclude '.claude/**'` all pass (71 files, 743 tests passed, 0 skipped).
- 2026-12-09: PR #46 merged. No production data step needed (13 and 14 already applied).
