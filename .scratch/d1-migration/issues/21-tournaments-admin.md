# 21: Tournaments in the admin

**What to build:** A "Torneos" section in `/admin` where the admin lists tournaments, creates a draft, and edits its name, club and scoring. It is the tournament screen that issues 22 to 27 fill. Admin only for now; issue 26 opens it to assigned operators. Decisions: spec "Decisions for the live federation tournament" (owner, 2026-12-11).

- **List** (`/admin/torneos`): every tournament with name, club and status in plain words ("Borrador", "En curso", "Terminado"), drafts and the one in progress first. The admin sees all of them.
- **Create** (`/admin/torneos/nuevo`): fields "Nombre", "Club" (active clubs) and the scoring. The new tournament is `draft`. The scoring defaults to the federation one (`DEFAULT_TOURNAMENT_SCORING` in `src/db/schema.ts`: `{"bestOf":3,"targets":[12,12,7]}`). The slug is derived from the name with the shared `src/domain/slug.ts`; a name whose slug already exists is refused next to the field.
- **Tournament screen** (`/admin/torneos/<slug>`): name, club, status and scoring, with "Editar" for name and club. The scoring is editable only in `draft`; issue 25 adds the warning that a scoring change deletes loaded results, so until then a scoring change is only allowed when the tournament has no results. The screen has room for the pairs (22), matches (23) and the "Acciones del torneo" block (25, 26).
- **Scoring input:** best of N sets and the target of each set, validated as a pure function (input → errors) against what `parseSets` (`src/domain/parse-sets.ts`) accepts: the number of targets equals best of, every target is a positive integer. Stored as the JSON the schema uses (`bestOf`, `targets`); map it to the domain `ScoringRule` (`mejorDe`, `tantos`) in one place.
- **Finished tournaments** are listed but read only here (editing them is issue 30).
- Add the actions to the permission helper of issue 20 (view, create, edit name and club, edit scoring), admin only. All writes are `POST` forms to the page itself, working without JavaScript, like the clubs and players admin.

**Who:** an agent. No migration (issue 13 created the tables). No production step.

**Blocked by:** 20

**Status:** resolved

- [x] The admin creates a draft with a name and a club and lands on its screen; the scoring is 12/12/7, best of 3, unless changed
- [x] A name whose slug exists, an empty name or an unknown club is refused next to its field, keeping what was typed
- [x] A scoring with a target count different from best of, or a target that is not a positive integer, is refused
- [x] The admin edits name and club; the slug does not change
- [x] The scoring cannot be changed outside `draft` (UI disabled with the reason, and the handler refuses)
- [x] An operator gets 403 on every page and endpoint of this issue until 26 opens them
- [x] A test requests every `/admin/torneos/**` page and every `/api/admin/torneos/**` mutation as an operator, found from `src/pages` like the issue 20 middleware test, so a handler that forgets to call `can` fails a test
- [x] The real Torneos routes are tested in both spellings the guard sees (route pattern and raw path), and `/admin/torneos/<x>%2F..%2Fclubes` is refused
- [x] `PermissionContext` (`src/server/access/permissions.ts`) is widened for the tournament actions, and carries the user id that the assignment check of issue 26 needs
- [x] The new tournament pages read `Astro.locals.panel` and call `can`; `Astro.locals.admin` is not used in them, and a later issue retires it once no page reads it
- [x] Finished (imported) tournaments appear in the list and cannot be edited here
- [x] Checked by hand on `astro dev` against local D1, on a phone-sized screen

**Out of scope:**

- Pairs (22), matches (23), results (24), lifecycle (25), operators (26), delay and notice (27).
- Deleting a tournament.
- Editing a finished tournament (30).

**Notes and constraints:**

- **Production database.** Agents never run remote commands against the D1 databases. Test on local D1 and the preview database.
- **Portability.** Reads and writes go through a repository in `src/data/repositories/`; D1 specifics stay in the adapter.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments

- 2026-12-11 (agent, branch `feat/d1-tournaments-admin`): implemented; the open item is the phone-sized browser check (the last box).
  - **Pages:** `/admin/torneos` (list), `/admin/torneos/nuevo` (create), `/admin/torneos/<slug>` (screen), `/admin/torneos/<slug>/editar` (name and club) and `/admin/torneos/<slug>/puntuacion` (scoring). Each is a thin template over a handler in `src/server/admin/tournaments.ts`, which calls `can` with `Astro.locals.panel` before reading anything and answers `forbidden` (the admin-only 403 page) when refused. All writes are POST to the page itself, then a 303 to the screen. The screen draws "Editar nombre y club" and "Cambiar puntuación" by the button rule; the pairs, matches and "Acciones del torneo" blocks come later.
  - **Permissions:** new actions `view-tournaments` (list and screen), `create-tournament`, `edit-tournament-details` and `edit-tournament-scoring`, admin only (`never` for an operator) until 26. `PermissionContext` is `{ tournament?: { status, hasResults } }`; the two edit actions fail closed without it. A finished tournament is `not-now` for both edits ("El torneo ya terminó: por ahora no se puede editar."); the scoring is `not-now` outside `draft` or with results.
  - **User id:** it travels on the user, not in the context: `PanelUser` is now `{ id?, role }` (`Astro.locals.panel.user` always has it). It is optional only because the login landing check (`landingPathFor`) knows just the role; the assignment check of 26 must refuse without it. Putting it in `PermissionContext` too would have duplicated `user`.
  - **Scoring:** `src/domain/tournament-scoring.ts` is the one mapping between the stored `{ bestOf, targets }` and the domain `ScoringRule` (`scoringRuleOf`, `scoringOf`), plus `validateScoring`. The form has "Mejor de" (1 to 5 sets) and five "Set N" fields; empty fields at the end are ignored, an empty one before a filled one is refused. The write repeats the rule in SQL (`status = 'draft' AND NOT EXISTS (a match with sets)`), and name and club edits are `WHERE status <> 'finished'`, so a race is answered with "El torneo cambió mientras lo editabas" (409) and nothing is written.
  - **Slug:** derived with `slugify` at creation, refused when taken (checked, and the unique index on insert), never changed by an edit. `nuevo` is reserved, since `/admin/torneos/nuevo` would hide a tournament named "Nuevo".
  - **Clubs:** the issue says "active clubs", but `clubs` has no active flag (clubs are never deleted), so every club is offered, by name.
  - **List order:** in progress, then drafts, then finished; newest first (by id) within each.
  - **Menu:** the admin's menu gains Torneos (after Operadores). An operator's menu does not, since every tournament page is 403 for them until 26; `/admin` keeps their Torneos block with "Todavía no tenés torneos asignados.". The entry is gated on `view-tournaments`, so 26 only changes the permission.
  - **Route test:** `src/tests/admin-tournament-routes.test.ts` finds every route under `src/pages/admin/torneos/**` and `src/pages/api/admin/torneos/**` (none yet), requires each to be in `TOURNAMENT_ROUTE_HANDLERS`, its source to call that handler with `Astro.locals.panel` and not to read `Astro.locals.admin`, and calls every handler as an operator on GET and POST expecting `forbidden` with no repository call. The `.astro` pages are not rendered in Vitest: Astro's container needs `getViteConfig`, whose Cloudflare adapter dependency optimizer fails under Vitest 3 / Vite 8 ("Cannot read properties of undefined (reading 'add')"). `src/tests/admin-middleware.test.ts` checks the real Torneos routes in both spellings (the operator reaches the page, which decides) and that `/admin/torneos/x%2F..%2Fclubes` and similar get a 403 before any page.
  - **Guard:** `panelSectionOf` now puts a path with a `.` or `..` segment once decoded in no section (admin only), so an encoded traversal under Torneos never counts as Torneos.
  - **No migration.**
  - **Hand check on `astro dev` (local D1, curl):** migrated and seeded local D1, one finished tournament inserted with SQL, admin and operator on `example.com`. Admin: menu shows Torneos; list shows the finished one as "Terminado"; the create form starts at Mejor de 3 with 12, 12, 7; a taken slug, an empty name, an unknown club and a short scoring are refused with the typed values kept (422); creating lands on the screen with "Se creó el torneo, en borrador"; editing name and club keeps the slug; a zero target is refused; best of 1 at 15 is saved; with the tournament set to `in_progress` by SQL the scoring button is disabled with its reason and a direct POST is 409 with nothing written; the finished one shows both actions disabled with the reason and GET/POST to its edit pages are 409 with nothing written; an unknown slug is 404. Operator: `/admin` shows only the empty Torneos block; GET and POST on every Torneos page (including an unknown slug), `/admin/torneos/x%2F..%2Fclubes` and `/api/admin/torneos/x` are 403 with the admin headers, and nothing was written. Not checked in a real browser on a phone-sized screen (no browser used by the agent): left for the owner.
- 2026-12-11 (agent, review follow-ups): two fresh reviews found nothing blocking; the follow-ups changed these points of the entry above.
  - **Route guard:** every Torneos page now runs its handler through `tournamentRoute` (`src/server/admin/tournament-route.ts`). It refuses a user who may not act on tournaments before any repository exists, builds the repositories itself, and returns the 403 (JSON under `/api/admin/torneos`) or the 303. The page returns that response first and only renders a view or a 404. The route test requires every page and endpoint to use it, and forbids repositories, `Astro.locals.panel` and `Astro.locals.admin` in them. It also checks that every fixed segment under `/admin/torneos/` is in `RESERVED_TOURNAMENT_SLUGS`.
  - **User id:** `PanelUser` is `{ role }` again, for section checks (the login landing). Tournament actions take an `ActingUser` (`{ id, role }`, id required by the type) and refuse at run time when the id is missing or empty.
  - **Rename:** a new name whose slug is another tournament's slug is refused, with the create message, which is now "Ya hay un torneo con ese nombre. …".
  - **Scoring:** a stored `bestOf` above 5, which the form cannot show, is not valid.
  - **Copy:** the screen shows "Dirección" (the public path `/torneos/<slug>/`) instead of "Slug", and the 404 says "No encontramos ese torneo.".
  - Acceptance items added to issues 24 ("has results" re-check) and 26 (assignment with the opening, user id, split view action).
- 2026-12-11, tournament screen redesign (after the owner checked PR #52 on a phone; the old layout was a data list and loose full-width disabled buttons, each repeating its reason):
  - **Header:** the name with a colored status badge (`StatusBadge`, also on the list), the public path small and muted under it, and the small draft note.
  - **Rows:** "Club" and "Puntuación" ("Mejor de 3" with "12 · 12 · 7" under it) are rows with a pencil and the word "Editar" on the right, to the details and scoring forms. `EditableRow.astro` draws a row; `rowEdit` (pure, tested) decides link, disabled or nothing; `tournamentScreen` builds the screen's view model.
  - **Refined button rule** (spec, "Button rule"): a finished tournament gets one notice at the top, "Este torneo terminó. Por ahora no se puede editar.", and no "Editar" at all; a limit on one row (scoring in progress or with results) shows that row's "Editar" disabled with the reason under it. `tournamentLock` in the permission helper is the one source of the whole-tournament limit.
  - **Label:** the in-progress status is "En curso" (was "En juego"), the word the public site already uses.
  - `ActionLink.astro` is gone; `describeScoring` is replaced by `scoringSummary`.

- 2026-12-11 (orchestrator, Preview check): the owner checked on a phone against the PR's Preview (`feat-d1-tournaments-admin`). After the first look the owner asked for a cleaner screen (rows with a pencil and "Editar", status badge, one top notice when finished); the redesign was checked again and accepted for v1, with further polish deferred. "En curso" replaces "En juego". Two fresh reviews (risk, reliability) found nothing blocking; their follow-ups landed in the PR. Merged as PR #52.
