# 32: Unofficial tournament tables

**What to build:** The evento tables exist in D1 with every constraint the federation tables have, so the Núcleo GYE import (issue 33) and the evento screens (36 to 39) can only write data the database accepts. No page or repository reads them yet. Decisions: spec "Decisions for phase 5" (owner, 2026-12-18), ADR "Unofficial" (amended 2026-12-18) and the ERD.

**Schema** (Drizzle; every FK `ON DELETE RESTRICT`, no `CASCADE`; shares `clubs`, `players`, `stages` and Better Auth's `user`):

- `unofficial_tournaments`: like `tournaments` (issue 13) without `scoring`: `id` INTEGER PK, `slug` UNIQUE, `name`, `club_id` FK `clubs`, `status` (`draft` | `in_progress` | `finished`, same CHECK), `delay_minutes` (same CHECK), `notice`, `notice_updated_at`. Index on `club_id`. **No single-in-progress index:** several eventos can be `in_progress` at once, and alongside a federation tournament in progress.
- `unofficial_categories`: `id` INTEGER PK, `tournament_id` FK `unofficial_tournaments`, `name` TEXT NOT NULL, `scoring` TEXT NOT NULL (JSON object, same CHECK and same shape as `tournaments.scoring`, `{"bestOf":1,"targets":[21]}`), `sort_order` INTEGER NOT NULL. `UNIQUE (tournament_id, name)` and `UNIQUE (id, tournament_id)`, the target of the composite FKs below.
- `unofficial_pairs`: mirrors `pairs`, with `category_id` an INTEGER and a composite FK `(category_id, tournament_id)` → `unofficial_categories (id, tournament_id)`. Same CHECKs (distinct players, zone), `UNIQUE (id, tournament_id, category_id)`, the unordered-players unique index, and the same indexes. NO one-pair-per-player-per-category trigger: in an evento a player may be in several pairs of the same category (owner, 2026-12-18; Núcleo GYE had Sol Moran in two Núcleo B pairs and Lautaro Quiroga in two Goma pairs). A player may also play several categories.
- `unofficial_matches`: mirrors `matches`: `stage_id` FK `stages`, `number` UNIQUE per evento, composite FK `(category_id, tournament_id)` → `unofficial_categories`, composite side FKs `(side, tournament_id, category_id)` → `unofficial_pairs`, the same CHECKs (distinct sides, sets need sides, sets a JSON array, `scheduled_at` round-trip, zone, `grupo` has zone), `version`, `updated_by`, `updated_at`, and the same indexes.
- `unofficial_tournament_operators(tournament_id, user_id)`: mirrors `drizzle/0009_tournament_operators.sql`: composite PK, RESTRICT FKs to `unofficial_tournaments` and `user`, an index on `user_id`, no `expires_at`. It replaces the ADR's email-based `unofficial_operators`.

Generate with `pnpm db:generate` and review by hand. The expression index (and any trigger) goes in a custom migration, as in `drizzle/0007_pairs_player_rules.sql`. Check the SQL only creates new tables (no rebuild of an existing one) and has no `CASCADE`.

**Who:** an agent for the code. **The owner applies the migration** to the preview and production databases after a backup into `.wrangler/backups/`, before 34 is merged (the `feat/d1` Worker reads the production database).

**Blocked by:** None. Open question below.

**Status:** resolved

- [x] Drizzle schema for the five tables as above; a generated, hand-reviewed migration plus a custom one for the expression index; a test pins that one player can be in two pairs of the same evento category
- [x] Migrations apply cleanly to local D1; `migrations list` shows nothing pending
- [x] Constraint tests on a migrated local D1 (like the issue 13 tests), each an insert or delete the database refuses: a category of another evento on a pair or match; a match side that is a pair of another evento or category; the same player twice in a pair; (B, A) after (A, B); equal sides; sets with a NULL side; sets that are not a JSON array; scoring that is not a JSON object; a bad `scheduled_at`; a `grupo` match without zone; a two-character zone; two categories with the same name in one evento; a duplicate match number; an unknown stage; an operator row for an unknown user or evento; deleting an evento, category, pair, player or user that is referenced
- [x] Tests that the allowed cases pass: two eventos `in_progress` at once, and one alongside a federation tournament `in_progress`; a player in two categories of one evento (Gemma Moiso, Benjamín Yornet); the same category name in two eventos; a knockout match with NULL sides
- [x] No existing table changes; federation tests still pass
- [x] Owner commands for preview and production (backup, Time Travel bookmark, `migrations list`, `migrations apply`, a `sqlite_master` check of the five tables) are written in a comment here, not run by the agent

**Out of scope:**

- Repositories, pages and screens (33 to 39).
- Any change to the federation tables.

**Notes and constraints:**

- **Resolved (owner, 2026-12-18):** the Núcleo GYE pairs N2A-2 (Enrique Ricci / Sol Moran), N2B-3 (Matías Sibecas / Sol Moran), GB-2 and GC-1 (Uriel Tobares / Lautaro Quiroga) are real as written in the `parejas` tab. Eventos allow a player in several pairs of one category, so `unofficial_pairs` has no one-pair-per-player trigger.
- **Category ids are integers,** not slugs: evento categories are free names ("Núcleo A") and repeat across eventos.
- **Production database.** Agents never run remote commands against the D1 databases.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments

### 2026-12-18 — Implemented (agent)

- Migrations `0010_create_unofficial_tournaments` (generated, reviewed by hand: five `CREATE TABLE` and their indexes, no rebuild of an existing table, no `CASCADE`, every FK `ON DELETE RESTRICT`) and `0011_unofficial_pairs_unordered_players` (custom, the expression index). No trigger on `unofficial_pairs`.
- Tests: `src/db/unofficial-tournament-tables.test.ts` on a migrated local D1. `wrangler d1 migrations list DB --local` shows nothing pending.
- The acceptance list above still names "a player in two pairs of the same evento and category (insert and update)" among the refusals. It follows the owner's 2026-12-18 decision instead: both are pinned as accepted. The phase 5 "Decisions" bullet in `spec.md` still mentions the trigger; the "Resolved" paragraph below it wins.
- Owner commands (not run by the agent):

    ```sh
    # 1. Preview first.
    mkdir -p .wrangler/backups
    npx wrangler d1 export paleta-mendoza-preview --remote --config wrangler.preview-db.jsonc --output .wrangler/backups/backup-paleta-mendoza-preview-$(date +%Y%m%d-%H%M).sql
    npx wrangler d1 time-travel info paleta-mendoza-preview --config wrangler.preview-db.jsonc   # write down the bookmark
    npx wrangler d1 migrations list paleta-mendoza-preview --remote --config wrangler.preview-db.jsonc   # expect 0010_create_unofficial_tournaments and 0011_unofficial_pairs_unordered_players pending
    npx wrangler d1 migrations apply paleta-mendoza-preview --remote --config wrangler.preview-db.jsonc
    npx wrangler d1 migrations list paleta-mendoza-preview --remote --config wrangler.preview-db.jsonc   # expect nothing pending
    npx wrangler d1 execute paleta-mendoza-preview --remote --config wrangler.preview-db.jsonc --command "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'unofficial%' ORDER BY name"   # the five tables

    # 2. Production, before 34 is merged. Off-peak, never on a match day: the export blocks every other request to the database while it runs.
    npx wrangler d1 export paleta-mendoza --remote --output .wrangler/backups/backup-paleta-mendoza-$(date +%Y%m%d-%H%M).sql
    npx wrangler d1 time-travel info paleta-mendoza   # write down the bookmark
    npx wrangler d1 migrations list paleta-mendoza --remote   # expect 0010 and 0011 pending
    npx wrangler d1 migrations apply paleta-mendoza --remote
    npx wrangler d1 migrations list paleta-mendoza --remote   # expect nothing pending
    npx wrangler d1 execute paleta-mendoza --remote --command "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'unofficial%' ORDER BY name"   # the five tables
    ```

    The five tables: `unofficial_categories`, `unofficial_matches`, `unofficial_pairs`, `unofficial_tournament_operators`, `unofficial_tournaments`.

    Rollback: a code revert with the tables left in place. The migrations only add tables and indexes, and no code reads them yet. Do not `DROP` them by hand: their rows in `d1_migrations` would stay, so a later apply would skip 0010 and 0011. To undo data, restore to the Time Travel bookmark noted above.
- 2026-12-18 (resolved, PR #66, merge 45af2d9): migrations 0010 (five new tables) and 0011 (the unordered-players index on `unofficial_pairs`) are additive only. A risk review found no issues. **Still for the owner:** apply 0010 and 0011 on the preview database and then on production with the commands in the PR #66 body, before issue 34 is merged.
- 2026-12-21: the agent applied migrations 0010 and 0011 on preview and production at the owner's request ("este producción no es producción"). An export backup was taken first, in `.wrangler/backups/backup-paleta-mendoza{,-preview}-20261221-112*.sql`, with Time Travel bookmarks `00000014-00000002-00005148-0e9ebf1108531d6f880741eb107416f5` (production) and `00000075-00000000-00005148-7c7db03c512f68f9932db72c555a31b1` (preview). Both databases list the five `unofficial_*` tables and have nothing pending.
