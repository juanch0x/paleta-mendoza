# 10: Delete the player JSON files

**What to build:** D1 is the only source of the player registry. Delete `src/data/jugadores/`, the `jugadores` content collection and `PLAYERS_PATH`, `jsonPlayerRepository`, the `playerFiles` glob in `src/data/archives.ts`, and the JSON-versus-D1 parity test (its job is done; the D1 repository keeps its own tests over fixtures).

Before deleting, merge `main` into `feat/d1` and run the 08 parity test one last time, so no player edit made on `main` since the import is lost. After this PR, player data changes only through the admin (issues 11 and 12), never through a JSON file.

Two things still read the JSON registry and change here:

- **Archive validation.** `loadRegisteredArchives` runs at build time for prerendered tournament pages, where D1 is not available. Keep the player-free rules there (`matchesHaveScore`, `categoriesHaveFinal`). The two player rules (`pairsReferenceKnownPlayers`, `playersNotBelowOfficialCategory`) run on `/torneo/diagnostico` against D1 players and are listed there as problems. The 08 import already refused unknown players, and the legacy tournaments phase replaces both rules with foreign keys.
- **`freeze`.** `scripts/freeze.ts` reads `src/data/jugadores/` to resolve sheet names. No Sheets tournament runs on `feat/d1` (federation recess; the next tournament is entered in D1), so `freeze` exits with a clear message that it is retired on this branch (confirmed by the owner, 2026-12-04). It is deleted with the rest of the Sheets code in phase 6.

**Blocked by:** 09

**Status:** resolved

- [x] The owner has applied the 06 and 08 migrations and the 08 import to production, and the counts match (recorded in issue 08); this PR is not merged before that
- [x] `main` merged into `feat/d1` and the parity test passed right before the deletion
- [x] No file under `src/data/jugadores/`, no `jugadores` collection, no `jsonPlayerRepository`, no import of a player JSON anywhere
- [x] Build passes; prerendered tournament pages still validate archives with the player-free rules
- [x] `/torneo/diagnostico` reports an archived pair that references an unknown player or plays below the official category (tested with an in-memory repository)
- [x] `pnpm freeze` exits non-zero with a message that it is retired on this branch
- [x] On the PR's Preview, `/jugadores`, a profile and `/estadisticas` render from the preview database

## Comments

- 2026-12-08: Implemented in [PR #43](https://github.com/juanch0x/paleta-mendoza/pull/43), which targets `feat/d1`. Waiting for human review and merge.
  - `origin/main` merged first: no change under `src/data/jugadores/` since the merge base. The 08 parity test passed (9/9) on a freshly migrated local D1, and the local import gave 84 / 87 / 84 rows.
  - The build runs `archiveRules` (scores, finals, official categories). `archivePlayerRules` (known players, official category histories, not below the official category) run on `/torneo/diagnostico` through `listArchivePlayerProblems`, which is tested with in-memory repositories. Freeze still runs both rule sets.
  - Deleted: the JSON registry, the collection, `jsonPlayerRepository`, `player-files.ts`, `player-schema.ts`, the import scripts and `db:players:*`, the player seed functions and the parity test. `players.test.ts` now tests the D1 `PlayerRepository` over SQL fixtures. A fresh local D1 gets its players from a copy of the preview database (README).
  - Preview: `/jugadores/` (84 players), `/jugadores/bautista-latuf/`, `/estadisticas/` and `registro.json` (84) answer 200 from the preview database. `/jugadores/erik-castro` answers 301 to `/jugadores/eric-castro/`.
  - Open: `/torneo/diagnostico` still redirects to `/torneos/` while no tournament is active (unchanged from issue 09), so the archive player problems only show during a tournament.

Resolved 2026-12-08: merged as PR #43. No migration and no production steps. D1 is the only player registry; archive player problems show on /admin/jugadores.
