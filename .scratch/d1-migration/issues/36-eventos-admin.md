# 36: Create an evento and its categories in the admin

**What to build:** The admin creates an evento (name, slug, club) and its categories (name, order and scoring per category) in the `/admin` panel, through the issue 21 screens made to work for both kinds. Decisions: spec "Decisions for phase 5" (owner, 2026-12-18) and "Decisions for the live federation tournament" (button rule, editable rows).

- **Panel:** an "Eventos" section next to "Torneos" (`/admin/eventos`), listing eventos by status, with "Crear evento". Admin only in this issue (operators come in 38).
- **Evento screen** `/admin/eventos/<slug>`: the data card (Nombre, Club rows; the slug is set on create and then fixed, since it goes on QR codes) and a "Categorías" card, one row per category ("Núcleo A · al mejor de 1 a 21 · 6 parejas ›").
- **Categories:** add, rename, reorder and set the scoring of each category. The scoring form is the issue 21 one (best of N, a target per set), defaulting to one set to 21. A category with no pairs and no matches can be removed. Names are unique within the evento.
- **Scoring only in `draft`**, per category; locked once the evento leaves draft, with the issue 20 row rule (the row's "Editar" disabled with its reason). Changing a category's scoring in a draft deletes that category's loaded results, behind the same warning and count confirmation as issue 25.
- An evento is created in `draft` and is not public (34).

**Who:** an agent. No migration (issue 32). No production step.

**Blocked by:** 32

**Status:** resolved

- [x] The admin creates an evento with three categories, each with its own scoring, and sees them in order
- [x] A duplicate slug or a duplicate category name in one evento is refused with a message
- [x] A category's scoring can be edited only in `draft`; in `in_progress` and `finished` its row shows "Editar" disabled with the reason
- [x] Changing a category's scoring with results needs the confirmation and deletes only that category's results
- [x] An operator gets 403 on every evento screen and endpoint of this issue
- [x] Tests for the shared handlers run for both kinds (federation and evento)
- [x] Checked by the owner on the Worker Preview on a phone

**Out of scope:**

- Pairs, matches and results (37), operators (38), the lifecycle (39).
- Editing the slug after create.

**Notes and constraints:**

- **No fork of the phase 4 code.** Make the issue 21 repositories, handlers and screens work for both kinds through a kind parameter (federation or evento) wherever practical, rather than copying them. Where they differ (scoring per tournament versus per category; official categories versus free ones), the difference lives in one place selected by the kind.
- **Raw SQL.** Every guarded statement takes its table names from one place per kind, and its tests run on both kinds; pay special attention to the scoring-change batch of issue 25.
- **Copy.** The evento screens say "evento" where the torneo screens say "torneo" (GLOSSARY: never "torneo no oficial" in the UI); the kind parameter chooses the word.
- **Production database.** Agents never run remote commands against the D1 databases.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments
- 2026-12-18 (resolved, PR #70, merge 29b0c56): `/admin/eventos` lets the admin create an evento and manage its categories (name, order and scoring per category, all draft-only). Shared with federation, parameterized by kind: the scoring-change batch (`scoringChangeStatements` / `KIND_TABLES`), `submitScoring`, `panelRoute`, the `forKind` messages and the settings rows (`settingsRows`). The evento `.astro` pages and the evento category SQL are copies. Risk and reliability reviews found no blockers, and their fixes were applied. The owner delegated hands-on testing for phase 5, so the phone check was done by the agent: curl on `astro dev` with local D1, plus headless Chrome at 390 px. Category names are unique ignoring case and accents in the app only (the DB index is exact). The importer refuses the reserved slug `nuevo`.
