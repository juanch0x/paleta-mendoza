# 40: Category and position filters on the admin player list

**What to build:** Two filters on `/admin/jugadores`, next to the existing name search, so the admin finds players by official category and position, including the ones with none loaded. They replace the "missing category or position" check of `/torneo/diagnostico`. Decisions: spec "Decisions for phase 6" (owner, 2026-12-21).

- **Categoría:** "Todas" (default), one option per category in D1 in `sort_order` (Primera, Segunda…), and "Sin cargar".
- **Posición:** "Todas" (default), "Delantero", "Zaguero" and "Sin cargar".
- The category is the one in effect today (`categoryOn`) and the position the one for the current year (`positionIn`, which carries the latest earlier year forward). "Sin cargar" means none at all.
- The three filters combine, and run in the browser like the name search: no extra D1 read, nothing in the URL. Without JavaScript the full list shows.
- Each row shows the position next to the category ("Posición: Zaguero" or "Sin cargar").
- With no match: "No hay jugadores con esos filtros."

**Who:** an agent. No migration. No production step.

**Blocked by:** none

**Status:** resolved

- [x] Filtering by a category lists only players whose category in effect today is that one
- [x] "Sin cargar" lists only players with no category row (or no position row), and a player whose position was set in an earlier year is not listed
- [x] Category, position and name combine; clearing them shows everyone again
- [x] The category options come from D1 in `sort_order`
- [x] The empty message shows when nothing matches
- [x] Selects are labeled, at least 44px tall, usable on a phone
- [ ] Checked by the owner on the Worker Preview on a phone

**Out of scope:**

- Filters by club, server-side filtering or pagination.
- Removing `/torneo/diagnostico` (issue 41).

**Notes and constraints:**

- Keep the filtering pure and tested (extend `filterPlayers` in `src/domain/player-search.ts` or add a sibling), like the name search.
- UI copy in neutral Spanish with vos, plain for older adults; at most one primary button; neutral borders `border-foreground/25`.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments
- 2026-12-21 (resolved, PR #75): Categoría and Posición selects on `/admin/jugadores`, combined with the name search in the browser (`setUpPlayerFilter` in `src/components/admin/players/player-filter.ts`, tested with jsdom; pure `filterPlayerList` in `src/domain/player-search.ts`).
  - The category filter is keyed by category id (`categorySlug(categoryOn(...))`); "Sin cargar" means no row at all. Positions are one more SELECT in the list's batch; the categories read degrades to an empty filter if it fails.
  - Pending: the owner's check on a phone.
