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
