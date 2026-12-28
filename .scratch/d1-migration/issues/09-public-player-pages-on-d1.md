# 09: Public player pages read D1 on demand

**What to build:** The public pages that use the player registry render on demand from D1, with a short edge cache, so an admin edit shows up without a deploy. The JSON files still exist in this issue (deleted in 10), so the parity test from 08 keeps guarding the switch.

Pages that move to `prerender = false` and read players and categories through the D1 repositories (archives keep coming from the bundled JSON until the legacy tournaments phase):

- `/jugadores` (index)
- `/jugadores/[id]/[...periodo]` (profile). `getStaticPaths` becomes request-time resolution: an unknown player, period or tournament answers 404. "Today" for the official category and position is now the request date in Mendoza, not the build date.
- `/estadisticas/[...slug]` (annual tables). An unknown category or period answers 404. Category tabs come from the D1 categories in `sort_order`.
- `/torneo/diagnostico` (player registry and likely promotions sections).
- `/jugadores/registro.json`, and `src/server/torneo-diagnostico.ts` reads players from D1 directly instead of fetching the registry as a static asset (an on-demand route is not in `ASSETS`, so the current fetch would 404 and silently skip the name checks).

**Public profile rule** (ADR): a player has a public profile, and is listed on `/jugadores`, only if they have an official category entry or appear in a federation tournament. Anyone else answers 404. Today every registry player qualifies; the rule matters once the admin adds players for unofficial events.

**Caching.** Responses get a short public cache (start at 60 seconds) and admin responses stay `no-store`. Verify against current Cloudflare and `@astrojs/cloudflare` docs how a Worker's own response is cached at the edge: a `Cache-Control` header alone does not make Cloudflare cache Worker output, so this may need the Cache API. Record what was done here.

**CPU.** The ADR computes stats on read. Measure the CPU time of the heaviest pages (`/estadisticas` with all years, a profile with every year) on the preview Worker and record it here. If a page is near the Workers plan limit, stop and report before adding any stored aggregate.

**Sitemap.** `@astrojs/sitemap` only lists prerendered pages, so player and stats URLs would drop out of it. Add a small on-demand sitemap for those URLs (from D1) and list it in `robots.txt` next to the static one.

**Blocked by:** 08

**Status:** resolved

- [ ] The five routes above render on demand from D1; no page reads `jsonPlayerRepository` any more (the parity test still may)
- [ ] Every URL the static build produced for `/jugadores/*` and `/estadisticas/*` answers 200 on demand with the same main content (a test or script compares them, ignoring the "today" values); unknown players, periods and categories answer 404
- [ ] The public profile rule is a pure function with unit tests, applied to the profile and the index
- [ ] `/torneo/diagnostico` and the diagnostics API use D1 players; the API's name checks run (tested with an in-memory repository)
- [ ] Public on-demand responses carry the chosen cache policy; how edge caching works on Workers is verified and recorded here
- [ ] CPU time of the heaviest pages measured on the preview Worker and recorded here
- [ ] Player and stats URLs are in an on-demand sitemap listed in `robots.txt`
- [ ] Checked by hand on `astro dev` against local D1 and on the PR's Preview against the preview database

## Comments

- 2026-12-08: Implemented in [PR #42](https://github.com/juanch0x/paleta-mendoza/pull/42), which targets `feat/d1`. Waiting for human review and merge.
  - On demand from D1: `/jugadores`, the profiles, `/estadisticas`, `/jugadores/registro.json`, `/torneo/diagnostico` (`no-store`) and a new `/sitemap-jugadores.xml`. The diagnostics API reads D1 through a `PlayerRepository` (tested with an in-memory one). Unknown players, periods and categories, and players without a public profile, answer 404 (an empty 404 response; `Astro.rewrite("/404")` answers 500 because the Worker cannot render the prerendered 404 page). `/jugadores/erik-castro` stays a static `_redirects` 301.
  - Caching: `Cache-Control: public, max-age=60`. Verified in the Cloudflare docs: the header alone does not make the CDN cache a Worker's own response (browser cache only today); the Cache API does nothing on `*.workers.dev`; Workers Cache (`"cache": { "enabled": true }`) works on `workers.dev` and Previews and honors the header, but bills every request, including static assets, at the Worker request rate. Not enabled; owner decision.
  - CPU: domain work under 0.5 ms per page with the real data (Node micro-benchmark); whole requests 3 to 4 ms wall time on the built Worker in `wrangler dev` with local D1. Not measured on the preview Worker: `wrangler tail` does not support Previews, and the Previews CPU profile needs the dashboard (Previews > feat-d1-public-players > Observability > Flamegraph, CPU). No stored aggregate needed.
  - HTML: `scripts/compare-player-pages.ts` found 0 differences over the 268 static player and stats pages and `registro.json` (aliases ignored), both on local D1 and on the Preview.
  - Search: Pagefind only indexes blog posts (`data-pagefind-body`); player pages were never indexed.
  - Still open: the CPU capture on the Preview from the dashboard, and the hand check of an admin edit on the Preview.
- 2026-12-08: Review fixes on PR #42 (approved by the owner). On-demand pages answer only at their trailing-slash URL (301 from the other form, query kept), and canonicals, links and the erik-castro 301 use it. A failed D1 read shows an uncached friendly error page (500) or, for `registro.json` and the sitemap, an uncached 503, with no error detail. Since aliases were dropped (issue 08), the Sheets diagnostics now warn about "Lucas Vives", "Armando Masetto", "Manolo Masetoo" and "Mario Cuevas" as unknown names.
- 2026-12-08: PR #42 merged into `feat/d1` after the owner tested the preview. No migration; nothing to run in production.
