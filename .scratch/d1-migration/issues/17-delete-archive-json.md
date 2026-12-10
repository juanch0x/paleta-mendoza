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

- [x] The owner has applied the 13 migration and the 14 import to production, and the counts match (recorded in issue 14); this PR is not merged before that
- [x] `main` merged into `feat/d1`, no new or changed archive since the import, and the 14 parity test passed right before the deletion
- [x] No file under `src/data/torneos/`, no `archives.ts`, no `jsonArchivedTournamentRepository`, no import of an archive JSON anywhere
- [x] Each archive rule is deleted with a constraint test that covers it, or kept as the finish checks or the below-category diagnostic, as in the table
- [x] `/admin/jugadores` still reports a player below their official category on a tournament date (tested with in-memory repositories)
- [x] Build passes; on the PR's Preview, `/torneos`, a tournament page, a profile and `/estadisticas` render from the preview database
- [x] README and code comments no longer describe archive JSON files

## Comments

- 2026-12-10: Implemented in [PR #48](https://github.com/juanch0x/paleta-mendoza/pull/48), which targets `feat/d1`. Waiting for human review and merge.
  - Issue 14 records the production import (2026-12-09: 4 finished tournaments, 109 pairs, 214 matches), so the first item is met.
  - `origin/main` merged: already up to date. The only archive change since `main` is the `erik-castro` → `eric-castro` merge made on `feat/d1` before the import; nothing was added or changed on `main`. The issue 14 parity test passed right before the deletion, 12 of 12 with a fresh preview copy of the players.
  - Rules: `categoriesAreOfficial` and `pairsReferenceKnownPlayers` are covered by constraint tests in `src/db/tournament-tables.test.ts` (two added: a pair without two players, a match with an unknown category); `playerHistoriesUseOfficialCategories` by `src/db/player-tables.test.ts`; the score and final rules are the finish checks (`src/domain/tournament-finish.ts`, kept with their tests); `playersNotBelowOfficialCategory` moved to `src/server/public/archive-player-problems.ts`, tested with in-memory repositories.
  - The parity test's page coverage (every sitemap profile and statistics page against the in-memory reference, `buildPlayerStats` and `buildAnnualTables`) moved into `src/data/repositories/public-page-reads.test.ts`, over its SQL fixtures.
  - Also deleted: `scripts/compare-tournament-data.ts` and `expected-pair-name-changes.ts` (they compared against the archive JSON), `format-json.ts` (only `freeze` used it) and `stageIdOfFase` (only the import used it).
  - A local before/after snapshot of 325 public URLs on local D1 is byte-identical. On the Preview, `/torneos`, `/torneos/clausura-regatas-2026/`, its `/api/torneos/clausura-regatas-2026.json` (31 pairs, 61 matches), `/jugadores/eric-castro/`, `/estadisticas/` and both sitemaps answer 200 from the preview database (9 remote requests in all).
  - Review fixes (2026-12-10): `listArchivePlayerProblems` now also runs over the D1 sources in `public-page-reads.test.ts` (hugo, Tercera, in a Cuarta pair; it fails if the adapter returns ids instead of slugs); `isOfficialCategory` deleted and stale comments fixed; the `/admin/jugadores` banner and `/torneo/diagnostico` now say the players played below their official category. The local snapshot stays byte-identical: both pages are outside it (admin behind auth, diagnostico redirects with no active tournament).
