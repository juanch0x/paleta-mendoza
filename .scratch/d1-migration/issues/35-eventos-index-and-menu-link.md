# 35: `/eventos` index page and the fixed "Eventos" menu link

**What to build:** A public `/eventos` page that lists the eventos, and one fixed "Eventos" link in the header menu, replacing the per-evento `enMenu` and `nombreMenu`. Decisions: spec "Decisions for phase 5" (owner, 2026-12-18).

- **`/eventos`**, on demand: the eventos `in_progress` first (labelled "En curso", as on `/torneos`), then the `finished` ones from newest to oldest by their last match date. Each row: name, club and dates, linking to `/eventos/<slug>`. Drafts never appear. With none: "Todavía no hay eventos." One query, through the repository adapter.
- **Header** (`src/components/Header.astro`): one "Eventos" link to `/eventos`, on desktop and mobile, active on `/eventos` and every page under it. Remove `menuEvents`, `isEventActive` and the import of `events`.
- **Remove the registry:** `enMenu` and `nombreMenu` go, and with them `src/data/events.ts` and its tests once nothing imports it (issue 34 moved the pages off it). `csv.ts` and the `sheet` loader stay until phase 6.
- **Kept apart from federation data:** eventos never appear in `/torneos`, `sitemap-torneos.xml`, stats, player profiles or annual tables. A test pins it.
- **Sitemap:** a `sitemap-eventos.xml`, like `sitemap-torneos.xml`, with `/eventos` and every public evento, listed in `robots.txt`. Today the Núcleo GYE page is in the prerendered sitemap; moving it on demand (34) would drop it otherwise.
- **The live dot stays federation only.** An evento in progress never lights it.

**Who:** an agent. No migration. No production step.

**Blocked by:** 34

**Status:** resolved

- [x] `/eventos` lists an evento in progress first, then finished ones newest first; a draft never shows
- [x] The header shows one "Eventos" link on desktop and mobile, marked active on `/eventos` and `/eventos/<slug>/agenda`
- [x] `src/data/events.ts`, `enMenu` and `nombreMenu` are gone, and the build passes
- [x] Tests: no evento in `/torneos`, the federation sitemap, stats, profiles or annual tables; an evento in progress does not light the live dot
- [x] `sitemap-eventos.xml` lists `/eventos` and the public eventos, and no draft
- [x] Checked by the owner on the Worker Preview on a phone

**Out of scope:**

- Admin screens for eventos (36 to 39).
- A per-evento menu link, or hiding the link when there is no evento.

**Notes and constraints:**

- **Owner may overrule the sitemap.** Eventos often have minors; they get no player profile, but their names are on the evento page. If the owner prefers eventos not indexed, drop `sitemap-eventos.xml` and mark the evento pages `noindex` instead.
- **Production database.** Agents never run remote commands against the D1 databases.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments

- Done (agent, 2026-12-18): `/eventos` reads `summaries()` of the evento repository (one query; 33 rows read on local D1 with Núcleo GYE, 2 eventos and 30 matches). Finished eventos sort newest first by their first match date, as `/torneos` and the issue 34 repository do; this differs from "last match date" only for overlapping eventos. `sitemap-eventos.xml` is one file plus one line in `robots.txt.ts`, so the owner can drop it. `csv.ts` and the `sheet` loader stay for phase 6. Waiting on the owner's phone check on the Worker Preview.
- 2026-12-21 (resolved, PR #69): the `/eventos` index reads D1, `sitemap-eventos.xml` is served, and the menu has one fixed "Eventos" link. `src/data/events.ts` is deleted; it only listed the Núcleo. The owner allowed Google to index eventos, though it is not a priority, so the sitemap stays.
  - **Checked live on the `feat/d1` Worker:** `/eventos/` lists Torneo Núcleo GYE, and the sitemap answers 200.
