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
