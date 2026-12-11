# 21: Tournaments in the admin

**What to build:** A "Torneos" section in `/admin` where the admin lists tournaments, creates a draft, and edits its name, club and scoring. It is the tournament screen that issues 22 to 27 fill. Admin only for now; issue 26 opens it to assigned operators. Decisions: spec "Decisions for the live federation tournament" (owner, 2026-12-11).

- **List** (`/admin/torneos`): every tournament with name, club and status in plain words ("Borrador", "En juego", "Terminado"), drafts and the one in progress first. The admin sees all of them.
- **Create** (`/admin/torneos/nuevo`): fields "Nombre", "Club" (active clubs) and the scoring. The new tournament is `draft`. The scoring defaults to the federation one (`DEFAULT_TOURNAMENT_SCORING` in `src/db/schema.ts`: `{"bestOf":3,"targets":[12,12,7]}`). The slug is derived from the name with the shared `src/domain/slug.ts`; a name whose slug already exists is refused next to the field.
- **Tournament screen** (`/admin/torneos/<slug>`): name, club, status and scoring, with "Editar" for name and club. The scoring is editable only in `draft`; issue 25 adds the warning that a scoring change deletes loaded results, so until then a scoring change is only allowed when the tournament has no results. The screen has room for the pairs (22), matches (23) and the "Acciones del torneo" block (25, 26).
- **Scoring input:** best of N sets and the target of each set, validated as a pure function (input → errors) against what `parseSets` (`src/domain/parse-sets.ts`) accepts: the number of targets equals best of, every target is a positive integer. Stored as the JSON the schema uses (`bestOf`, `targets`); map it to the domain `ScoringRule` (`mejorDe`, `tantos`) in one place.
- **Finished tournaments** are listed but read only here (editing them is issue 30).
- Add the actions to the permission helper of issue 20 (view, create, edit name and club, edit scoring), admin only. All writes are `POST` forms to the page itself, working without JavaScript, like the clubs and players admin.

**Who:** an agent. No migration (issue 13 created the tables). No production step.

**Blocked by:** 20

**Status:** ready-for-agent

- [ ] The admin creates a draft with a name and a club and lands on its screen; the scoring is 12/12/7, best of 3, unless changed
- [ ] A name whose slug exists, an empty name or an unknown club is refused next to its field, keeping what was typed
- [ ] A scoring with a target count different from best of, or a target that is not a positive integer, is refused
- [ ] The admin edits name and club; the slug does not change
- [ ] The scoring cannot be changed outside `draft` (UI disabled with the reason, and the handler refuses)
- [ ] An operator gets 403 on every page and endpoint of this issue until 26 opens them
- [ ] A test requests every `/admin/torneos/**` page and every `/api/admin/torneos/**` mutation as an operator, found from `src/pages` like the issue 20 middleware test, so a handler that forgets to call `can` fails a test
- [ ] The real Torneos routes are tested in both spellings the guard sees (route pattern and raw path), and `/admin/torneos/<x>%2F..%2Fclubes` is refused
- [ ] `PermissionContext` (`src/server/access/permissions.ts`) is widened for the tournament actions, and carries the user id that the assignment check of issue 26 needs
- [ ] The new tournament pages read `Astro.locals.panel` and call `can`; `Astro.locals.admin` is not used in them, and a later issue retires it once no page reads it
- [ ] Finished (imported) tournaments appear in the list and cannot be edited here
- [ ] Checked by hand on `astro dev` against local D1, on a phone-sized screen

**Out of scope:**

- Pairs (22), matches (23), results (24), lifecycle (25), operators (26), delay and notice (27).
- Deleting a tournament.
- Editing a finished tournament (30).

**Notes and constraints:**

- **Production database.** Agents never run remote commands against the D1 databases. Test on local D1 and the preview database.
- **Portability.** Reads and writes go through a repository in `src/data/repositories/`; D1 specifics stay in the adapter.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.
