# 08: Players tables and import from JSON

**What to build:** The player registry lives in D1, imported from the JSON files, with a parity test that proves D1 gives the same data and the same derived output. Pages keep reading JSON in this issue.

**Schema** (as in the ADR; one generated, hand-reviewed migration):

- `players`: `id` INTEGER PK, `slug` TEXT NOT NULL UNIQUE, `name` TEXT NOT NULL (one composed full name, from `nombreOficial`), `club_id` TEXT NULL FK to `clubs`.
- `player_categories`: `player_id` FK, `since` TEXT (`YYYY-MM-DD`, with a `CHECK` on the pattern), `category_id` FK; PK (`player_id`, `since`).
- `player_positions`: `player_id` FK, `year` INTEGER, `position` TEXT with `CHECK (position IN ('delantero', 'zaguero'))`; PK (`player_id`, `year`).
- Every FK is `ON DELETE RESTRICT`. No `source`/`origen` column.

**Merge Erik into Eric first.** `erik-castro` and `eric-castro` are the same person (Eric). Before generating the import: delete `src/data/jugadores/erik-castro.json`, change the pair references in `src/data/torneos/archivos/clausura-regatas-2026.json` from `erik-castro` to `eric-castro` and its pair names from "Erik Castro" to "Eric Castro", and add a 301 from `/jugadores/erik-castro` to `/jugadores/eric-castro`. Archive validation must still pass. Eric's profile then lists both Clausuras.

**Import.** A pure `buildPlayerSeedSql(players, categories)` in `src/db/seed.ts` and a thin script (`scripts/build-player-seed.ts`, `pnpm db:players:sql|local|preview`), like the clubs seed. It reads the JSON registry, maps category names to `categories.id`, and writes `.wrangler/seed/players.sql`:

- `players` insert `ON CONFLICT (slug) DO NOTHING`; child rows find the player by slug (`(SELECT id FROM players WHERE slug = …)`) and also do nothing on conflict. Running it again changes nothing, and it never overwrites a row edited in the admin.
- It fails, naming the file, when a category name has no `categories` row, or when an archived pair references a player id that is not in the registry.
- `club_id` is NULL for everyone: the JSON files have no club.
- `alias` is not imported (owner decision, 2026-12-04: dropped for now). The ADR has no alias column; aliases only serve the Sheets name matching in `freeze` and the tournament diagnostics, which are retired with the Sheets code. The script prints the aliases it drops. For reference, the dropped aliases are:
  - `luca-vives`: "Lucas Vives"
  - `manolo-masetto`: "Armando Masetto", "Manolo Masetoo"
  - `pipino-cuevas`: "Mario Cuevas"
- Duplicate names are refused for now (see issue 11), but a name should still not be treated as a permanent identifier. Any future name-based import, such as the WhatsApp CLI, must stop and ask when a name matches more than one player, and never pick one silently.

Integer ids are assigned by each database and may differ between local, preview and production. The slug is the stable key: nothing outside D1 may store the integer id in this tramo (archives reference players by slug until the legacy tournaments are imported).

**Repository and parity.** A D1 `PlayerRepository` that returns the domain `Player` shape (domain field names stay as they are in this tramo: `id` holds the slug, `nombreOficial` the name). Parity test, seeded from the JSON through `buildPlayerSeedSql` on a migrated local D1: both repositories return the same players, and the derived outputs are equal from both sources: `buildOfficialProfile` for every player on fixed dates, `buildAnnualTables` and `buildPlayerStats` for every period view of the archives, `diagnosePlayerRegistry` and `diagnoseLikelyPromotions`.

**Blocked by:** 06, 07

**Status:** resolved

- [x] `erik-castro` merged into `eric-castro` (JSON file deleted, archive references and pair names fixed, 301 added); build and archive validation pass
- [x] Drizzle schema for `players`, `player_categories`, `player_positions`; generated, hand-reviewed migration with `RESTRICT` FKs and the `CHECK`s above
- [x] Migration applies cleanly to local D1 and to the preview database
- [x] `buildPlayerSeedSql` is pure and unit-tested: idempotent, does not overwrite an edited player, fails on an unknown category name
- [x] The import fails when an archived pair references a player missing from the registry
- [x] Import loaded into local D1 and the preview database: 84 players, 87 category rows, 84 position rows (check the counts against the JSON at the time)
- [x] D1 `PlayerRepository` and the parity test above pass
- [x] Owner commands for production (backup, migration, import, count check) are written in a comment here, not run by the agent

## Comments

- 2026-12-07: Implemented in [PR #39](https://github.com/juanch0x/paleta-mendoza/pull/39), which targets `feat/d1`. Waiting for human review and merge.
  - `erik-castro` merged into `eric-castro`; `/jugadores/erik-castro` is a 301 in Astro `redirects` (like `/mundial/2026`).
  - `drizzle/0004_create_players.sql` generated and reviewed: RESTRICT on every FK, both CHECKs expressed by drizzle-kit. The `since` CHECK also requires a real date (`date(since) IS since`), like the JSON schema's `isoDate`.
  - Counts recomputed from the JSON: 84 players, 87 category rows, 84 position rows (as expected).
  - Applied to local D1 and to `paleta-mendoza-preview` only: 84 / 87 / 84 rows; a second import wrote 0 rows.
  - **The player import is one-time per database** (owner decision after review). Conflicts are detected on keys only, so a re-run after admin edits re-inserts stale rows: a renamed slug comes back as a duplicate player, a changed `since` or a deleted category or position row comes back. `pnpm db:players:local|preview` count `players` first and refuse to run when it has rows unless `--allow-existing` is passed (`playerImportRefusal` in `src/db/seed.ts`). A parity test pins the renamed-slug duplicate.
  - Owner commands for production (not run). Check that `players` is empty before the import:
    ```sh
    mkdir -p .wrangler/backups && npx wrangler d1 export paleta-mendoza --remote --output .wrangler/backups/backup-paleta-mendoza-$(date +%Y%m%d).sql
    npx wrangler d1 migrations list paleta-mendoza --remote      # expect only 0004_create_players.sql pending
    npx wrangler d1 migrations apply paleta-mendoza --remote
    npx wrangler d1 execute paleta-mendoza --remote --command "SELECT count(*) AS n FROM players"   # must be 0; otherwise stop
    pnpm db:players:sql
    npx wrangler d1 execute paleta-mendoza --remote --file .wrangler/seed/players.sql
    npx wrangler d1 execute paleta-mendoza --remote --command "SELECT (SELECT count(*) FROM players) AS players, (SELECT count(*) FROM player_categories) AS categories, (SELECT count(*) FROM player_positions) AS positions"
    # expect 84, 87, 84
    ```
- 2026-12-07: PR #39 merged into `feat/d1` (GitHub Actions was in an outage, so the CI check did not run on the final commit; tests, lint, format and build were run locally). Production: backup exported to `.wrangler/backups/`, `0004_create_players` applied, `players` checked empty, import run. Production counts: 84 players, 87 category rows, 84 position rows, no `erik-castro`.
- 2026-12-08: Issue 10 deleted the JSON registry and the import (`scripts/build-player-seed.ts`, `scripts/import-players.ts`, the `db:players:*` package scripts, `buildPlayerSeedSql`, `playerImportRefusal`) and the parity test. The production commands above are a record of what ran on 2026-12-07; they cannot be run again from `feat/d1`. The import code is in git history (`d583965`). A fresh local D1 gets its players from a copy of the preview database (README, "Players").
