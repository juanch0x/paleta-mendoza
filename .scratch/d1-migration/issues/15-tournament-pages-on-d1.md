# 15: Tournament pages and /torneos read D1 on demand

**What to build:** `/torneos` and `/torneos/<slug>` render on demand from D1 through the repository of issue 14, with the same caching as the player pages (issue 09), so a finished tournament added or corrected in D1 shows up without a deploy. The archive JSON still exists in this issue (deleted in 17), so the parity test of 14 keeps guarding the switch.

- **`/torneos`** (`prerender = false`): lists the `finished` tournaments newest first, with the derived display date, name and club logo, instead of importing `registro.json`. The active-tournament card above the list keeps reading `activeTournamentConfig` and `hasActiveTournament()` (the Sheets tournament); deriving it from an `in_progress` tournament is phase 4.
- **`/torneos/<slug>`** (`prerender = false`): `getStaticPaths` becomes request-time resolution. An unknown slug, or a tournament that is not `finished`, answers 404 the way issue 09 does (empty 404, trailing-slash 301). The page passes the same `ArchiveRecord` to `TournamentIdentity` and the `ActiveTournament` island.
- Both read through a small loader in `src/server/public/` tested with in-memory repositories, like `pages.ts`. A failed D1 read shows the uncached friendly error page (500), with no error detail.
- **Caching:** `Cache-Control: public, max-age=60`, as issue 09 decided; no Workers Cache.
- **CPU and reads:** measure the request time of `/torneos/<slug>` for the largest tournament (Villa Emilia, 61 matches) and `/torneos` on the built Worker (`wrangler dev`, local D1), and the rows read per request (D1 `meta.rows_read`). Record both here. If a page is near the Workers plan CPU limit, stop and report before adding any stored aggregate (ADR: computed on read).
- **Sitemap:** tournament pages leave the static sitemap when they stop being prerendered. Add their URLs to the on-demand sitemap (`src/pages/sitemap-jugadores.xml.ts`, or a sibling listed in `robots.txt`).
- **HTML comparison:** extend `scripts/compare-player-pages.ts` (or add a sibling) to compare every static `/torneos` URL with its on-demand version. The only expected differences are the pair names listed in issue 14.

**Who:** an agent.

**Blocked by:** 14. Do not merge before the owner has applied the 13 migration and the 14 import to production (the `feat/d1` Worker reads the production database).

**Status:** ready-for-agent

- [ ] `/torneos` and `/torneos/<slug>` render on demand from D1; neither imports `registro.json` nor `jsonArchivedTournamentRepository`
- [ ] Unknown slugs and non-finished tournaments answer 404 (tested with in-memory repositories)
- [ ] Every URL the static build produced under `/torneos` answers 200 on demand with the same main content, except the expected pair names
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
