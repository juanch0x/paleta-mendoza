# 23: Matches in a tournament

**What to build:** A matches page for the tournament where the admin creates matches, edits their date, time and sides (assign pairs to "a definir" sides), and deletes a match only when it has no result. Decisions: spec "Decisions for the live federation tournament", "Tournament screen layout" and "Matches are not per category" (owner, 2026-12-11).

- **Page:** `/admin/torneos/<slug>/partidos` (the segment is already reserved in `RESERVED_TOURNAMENT_SECTIONS`). Matches are not per category: the page lists every match of the tournament by date and time, grouped by day, with a back link to the tournament. Route it through `tournamentRoute` and register it in `TOURNAMENT_ROUTE_HANDLERS` (the route test finds it).
- **Row:** time, "Categoría · etapa/zona" (for example "Tercera · Zona A" or "Tercera · Semifinal"), the two pairs ("A definir" for an empty side), its result if any, and the pencil "Editar" on the right (`EditableRow` and `rowEdit`, same button rule as the pairs pages: a finished tournament gets one notice at the top and no controls). Issue 24 hangs the result form on this row, so keep the row ready for it.
- **Filters:** large toggle buttons (at least 44px, the selected one clearly marked and announced with `aria-pressed` or as the current link), kept in the URL query so they work without JavaScript and combine. Día: "Todos" and each day with matches. Categoría: "Todas" and each category with matches. Estado: "Todos", "Sin resultado", "Con resultado". The default is all. An empty result says so in plain words, with a link to clear the filters.
- **Summary row:** the tournament screen (`/admin/torneos/<slug>`) gets a "Partidos" row under the "Categorías" card, for example "Partidos · 21 · 5 sin resultado ›", the whole row a link to the matches page. It reads counts only, like the "Categorías" card.
- **Read budget:** the matches page reads the tournament's matches once, with the pair names it shows; the filter buttons (days and categories with matches) and the filtered list both come from that one read. The summary reads two counts.
- **Create** ("Agregar partido", on the matches page): with a category filter active, the new match comes with that category preselected. Fields: category, stage (from `stages`), zone (required for `grupo`), number (unique in the tournament; suggest the next free one), date and time (Mendoza local, stored as `YYYY-MM-DDTHH:MM`), side A and side B (a pair of the same category, or "A definir"), and an optional note.
- **Edit:** the same fields. A side can be filled or changed while the match has no result; with a result, both sides must stay set (the `matches_sets_need_sides` check).
- **Delete:** only a match without a result, by anyone, in any status. On a match with a result the button is shown disabled with "Ya tiene resultado" next to it (issue 20 button rule), and the handler refuses it too.
- **Validations as pure functions** in `src/domain/` (input plus current state → errors): distinct sides, both sides of the match's category, `grupo` has a zone, a real date and time, a free number. The DB checks in `src/db/schema.ts` (`matches_distinct_sides`, `matches_scheduled_at`, `matches_grupo_has_zone`, the composite foreign keys to `pairs`, `matches_tournament_number_unique`) stay as the last guard; a DB rejection is shown as a plain message.
- Every write sets `updated_by` to the user and bumps `version`, so issue 24's conflict check also covers edits made here.
- Add the match actions to the permission helper: admin in `draft` and `in_progress`. The operator rules come in 26.

**Who:** an agent. No migration. No production step.

**Blocked by:** 22

**Status:** ready-for-agent

- [ ] The matches page lists every match by day and time; Día, Categoría and Estado filters combine through the URL and work without JavaScript
- [ ] "Agregar partido" with the Categoría filter on Tercera opens the form with Tercera preselected
- [ ] The tournament screen shows "Partidos · N · M sin resultado" linking to the matches page
- [ ] The admin creates a match with both sides "A definir" and later assigns a pair to each side
- [ ] A side from another category, the same pair on both sides, a `grupo` match with no zone, an impossible date (2027-02-30) or a used number is refused next to its field, keeping what was typed
- [ ] The admin changes a match's date and time and the list reorders (and moves it to another day group when the date changes)
- [ ] A match without a result can be deleted; one with a result shows "Ya tiene resultado" next to a disabled delete, and a direct POST is refused with nothing deleted
- [ ] Every write records `updated_by` and bumps `version`
- [ ] The pure validation functions have unit tests with no database
- [ ] An operator gets 403 on these actions until 26
- [ ] Checked by hand on `astro dev` against local D1, on a phone-sized screen

**Out of scope:**

- Entering results (24).
- Generating a fixture automatically.
- Operator permissions (26).

**Notes and constraints:**

- **Production database.** Agents never run remote commands against the D1 databases. Test on local D1 and the preview database.
- **Portability.** D1 specifics stay in the repository adapter.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.
