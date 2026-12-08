# 17: Delete the archive JSON and move archive validation to the database

**What to build:** D1 is the only source of finished tournaments. Delete `src/data/torneos/registro.json`, `src/data/torneos/archivos/` (the `torneo.json` files and the `parejas.csv` / `partidos.csv` snapshots), `src/data/archives.ts`, `jsonArchivedTournamentRepository` and `src/data/repositories/json.ts`, the one-time import of issue 14 (`scripts/build-tournament-seed.ts`, `db:tournaments:*`, `buildTournamentSeedSql`) and the JSON-versus-D1 parity test. The D1 repository keeps its own tests over SQL fixtures. Everything stays in git history.

Before deleting, merge `main` into `feat/d1` and check that no archive was added or changed on `main` since the import (federation recess, none expected). If one was, import it first.

**Archive validation moves to the database.** Each rule of `src/data/archive-validation.ts` goes where it now belongs:

| Rule | Replaced by |
| --- | --- |
| `categoriesAreOfficial` | FK `pairs.category_id` / `matches.category_id` → `categories` |
| `pairsReferenceKnownPlayers` | FK `pairs.player_1_id` / `player_2_id` → `players`, NOT NULL |
| `playerHistoriesUseOfficialCategories` | FK `player_categories.category_id` (already, issue 08) |
| `matchesHaveScore`, invalid scores, `categoriesHaveFinal` | the finish checks of issue 14, a pure domain function; phase 4 runs it when the admin finishes or edits a finished tournament |
| `playersNotBelowOfficialCategory` | stays a diagnostic (no constraint can express it: it depends on the category history on the tournament date), on `/admin/jugadores` over D1 |

Delete the rules that a constraint replaces and their tests; the constraint tests of issue 13 cover them. Keep `playersNotBelowOfficialCategory` (moved next to `listArchivePlayerProblems`) and the finish checks. The build no longer validates archives, since it has none.

**`freeze`** (owner decision, 2026-12-08): `scripts/freeze.ts` and `src/data/freeze.ts` only write archive JSON, which nothing reads any more. Delete them here, with `pnpm freeze`; `csv.ts` and the `sheet` source stay until phase 6.

Update the README ("Archive a finished tournament", "Archive validation", "Public player pages") and the comments that still mention the archive JSON.

**Who:** an agent. No migration and no production step.

**Blocked by:** 15, 16

**Status:** ready-for-agent

- [ ] The owner has applied the 13 migration and the 14 import to production, and the counts match (recorded in issue 14); this PR is not merged before that
- [ ] `main` merged into `feat/d1`, no new or changed archive since the import, and the 14 parity test passed right before the deletion
- [ ] No file under `src/data/torneos/`, no `archives.ts`, no `jsonArchivedTournamentRepository`, no import of an archive JSON anywhere
- [ ] Each archive rule is deleted with a constraint test that covers it, or kept as the finish checks or the below-category diagnostic, as in the table
- [ ] `/admin/jugadores` still reports a player below their official category on a tournament date (tested with in-memory repositories)
- [ ] Build passes; on the PR's Preview, `/torneos`, a tournament page, a profile and `/estadisticas` render from the preview database
- [ ] README and code comments no longer describe archive JSON files

## Comments
