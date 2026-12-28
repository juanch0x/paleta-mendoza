# 13: Stages, tournaments, pairs and matches tables

**What to build:** The federation tournament tables exist in D1 with every constraint the ADR and the ERD agree on, so the import in issue 14 can only load data the database accepts. No page reads them yet. Lay down the whole table now, including the columns and indexes the live tournament (phase 4) needs, because a later column or CHECK change on SQLite means a table rebuild.

**Schema** (Drizzle, as in the ADR and the ERD; every FK `ON DELETE RESTRICT`, no `CASCADE`):

- `stages`: `id` TEXT PK, `name` TEXT NOT NULL, `sort_order` INTEGER NOT NULL UNIQUE. Seeded by a custom migration (`drizzle-kit generate --custom`), like the categories in issue 06: `grupo` / Grupo 10, `repechaje` / Repechaje 20, `cuartos` / Cuartos de final 30, `semifinal` / Semifinal 40, `final` / Final 50. Gaps of 10 let a later stage be added between two others with one `INSERT` migration. Values stay in Spanish (GLOSSARY naming rule).
- `tournaments`: `id` INTEGER PK, `slug` TEXT NOT NULL UNIQUE, `name` TEXT NOT NULL (full display name, edition included, such as "Clausura · Villa Emilia"), `club_id` TEXT NOT NULL FK `clubs`, `status` TEXT NOT NULL DEFAULT `draft` with `CHECK (status IN ('draft', 'in_progress', 'finished'))`, `scoring` TEXT NOT NULL DEFAULT `'{"bestOf":3,"targets":[12,12,7]}'` with `CHECK (json_valid(scoring))`, `delay_minutes` INTEGER NULL `CHECK (delay_minutes >= 0)`, `notice` TEXT NULL, `notice_updated_at` TEXT NULL. Partial unique index: `UNIQUE (status) WHERE status = 'in_progress'`. Index on `club_id`. No date column: dates are derived from the matches.
- `pairs`: `id` INTEGER PK, `tournament_id` FK, `category_id` FK `categories`, `zone` TEXT NULL, `player_1_id` FK `players`, `player_2_id` FK `players`.
  - `CHECK (player_1_id <> player_2_id)`; `CHECK (zone IS NULL OR (length(zone) = 1 AND zone GLOB '[A-Z0-9]'))`.
  - `UNIQUE (id, tournament_id, category_id)`, the target of the composite FKs in `matches`.
  - Unique index on `(tournament_id, category_id, min(player_1_id, player_2_id), max(player_1_id, player_2_id))`, so (A, B) and (B, A) cannot both exist.
  - Triggers (`BEFORE INSERT` and `BEFORE UPDATE`) that `RAISE(ABORT, …)` when either player is already in another pair of the same tournament and category. A player may be in several categories.
  - Indexes on `(tournament_id, category_id, zone)`, `player_1_id`, `player_2_id`.
- `matches`: `id` INTEGER PK, `tournament_id` FK, `category_id` FK, `stage_id` FK `stages`, `number` INTEGER NOT NULL, `zone` TEXT NULL (same CHECK as pairs), `scheduled_at` TEXT NULL, `note` TEXT NULL, `sets` TEXT NULL, `side_a_pair_id` INTEGER NULL, `side_b_pair_id` INTEGER NULL, `version` INTEGER NOT NULL DEFAULT 0, `updated_by` TEXT NULL, `updated_at` TEXT NULL.
  - Composite FKs `(side_a_pair_id, tournament_id, category_id)` and `(side_b_pair_id, tournament_id, category_id)` → `pairs (id, tournament_id, category_id)`. A NULL side (a definir) skips the FK.
  - `UNIQUE (tournament_id, number)`.
  - CHECKs: `side_a_pair_id <> side_b_pair_id`; `sets IS NULL OR (side_a_pair_id IS NOT NULL AND side_b_pair_id IS NOT NULL)`; `sets IS NULL OR json_type(sets) = 'array'`; `scheduled_at IS NULL OR scheduled_at GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]T[0-2][0-9]:[0-5][0-9]'`; `stage_id <> 'grupo' OR zone IS NOT NULL`.
  - Indexes on `(tournament_id, scheduled_at)`, `(tournament_id, category_id, stage_id)`, `side_a_pair_id`, `side_b_pair_id`.

Generate with `drizzle-kit generate` and review by hand. Anything drizzle-kit cannot express (the triggers, the expression index, a partial index if it drops the `WHERE`) goes in a custom migration, and the PR says which. Check the generated SQL has no `CASCADE` and no table rebuild of an existing table.

Out of this issue: `tournament_operators` (phase 4), the unofficial tables (phase 5), any repository or page.

**Who:** an agent. The production migration is run by the owner (or by Juan with the owner's OK) after a backup, never by the agent.

**Blocked by:** None (can start immediately; issues 06 and 08 are in production)

**Status:** resolved

- [x] Drizzle schema for `stages`, `tournaments`, `pairs`, `matches` as above; generated, hand-reviewed migration plus the custom migrations (stage seed, triggers, any index drizzle-kit cannot express)
- [x] Migrations apply cleanly to local D1 and to the preview database; `migrations list` shows nothing pending
- [x] Constraint tests on a migrated local D1 (like `src/db/player-tables.test.ts`), each one an insert the database refuses: same player twice in a pair; (B, A) after (A, B); a player in two pairs of the same tournament and category (insert and update); a match side that is a pair of another tournament or category; equal sides; sets with a NULL side; sets that are not a JSON array; a bad `scheduled_at`; a `grupo` match without zone; a zone of two characters; a second `in_progress` tournament; an unknown stage; deleting a tournament, pair or player that is referenced
- [x] Tests that the allowed cases pass: a player in two categories of one tournament; a knockout match with NULL sides and no sets; a knockout match with a zone
- [x] Owner commands for production (backup, `migrations list`, `migrations apply`, a `SELECT` of the four stages and an empty `tournaments`) are written in a comment here, not run by the agent

## Comments

- 2026-12-08: Implemented in [PR #44](https://github.com/juanch0x/paleta-mendoza/pull/44), which targets `feat/d1`. Waiting for human review and merge.
  - `drizzle/0005_create_tournaments.sql` was generated and reviewed by hand. Every FK is RESTRICT, it has no `CASCADE`, and it only creates new tables. drizzle-kit kept the `WHERE` of the partial `in_progress` index.
  - The custom migrations are `0006_seed_stages.sql` (five stages, in the order the owner chose) and `0007_pairs_player_rules.sql`. 0007 holds the unordered-pair expression index, because drizzle-kit splits `min(a, b)` on the comma, and the two triggers.
  - Deviation: D1 refuses LIKE/GLOB patterns over 50 bytes. The `scheduled_at` CHECK is therefore two GLOBs over `substr` (date part, then `THH:MM`), which accept exactly the same strings as the 54-byte pattern above.
  - The `sets` CHECK tests `json_valid` before `json_type`, so malformed JSON fails the named CHECK instead of raising "malformed JSON".
  - Applied to local D1 and to `paleta-mendoza-preview` only. Preview has 5 stages, 0 tournaments, pairs and matches, both triggers, and nothing pending.
  - Owner commands for production (not run). There are five stages, not four:
    ```sh
    mkdir -p .wrangler/backups && npx wrangler d1 export paleta-mendoza --remote --output .wrangler/backups/backup-paleta-mendoza-$(date +%Y%m%d).sql
    npx wrangler d1 migrations list paleta-mendoza --remote      # expect 0005, 0006, 0007 pending
    npx wrangler d1 migrations apply paleta-mendoza --remote
    npx wrangler d1 migrations list paleta-mendoza --remote      # expect nothing pending
    npx wrangler d1 execute paleta-mendoza --remote --command "SELECT id, name, sort_order FROM stages ORDER BY sort_order"   # grupo 10 ... final 50
    npx wrangler d1 execute paleta-mendoza --remote --command "SELECT (SELECT count(*) FROM stages) AS stages, (SELECT count(*) FROM tournaments) AS tournaments, (SELECT count(*) FROM pairs) AS pairs, (SELECT count(*) FROM matches) AS matches"   # 5, 0, 0, 0
    npx wrangler d1 execute paleta-mendoza --remote --command "SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name"   # the two pairs_one_pair_per_player triggers
    ```
- 2026-12-08: The owner approved the review fixes on PR #44. Production never had 0005–0007, so those migrations were edited in place:
  - The pair insert trigger skips the row being written (`p.id IS NOT NEW.id`). An `INSERT ... ON CONFLICT(id) DO UPDATE` of a pair with its own players is accepted.
  - `scheduled_at` is now checked with `strftime('%Y-%m-%dT%H:%M', scheduled_at) IS scheduled_at`, so impossible dates and times are refused. This replaces the two-GLOB deviation above. Preview D1 confirmed that `strftime` works in a CHECK.
  - `scoring` must be a JSON object, and `delay_minutes` must be NULL or a whole number of zero or more. The `IS NULL OR` guard keeps a tournament without a delay valid.
  - Each test now starts from its own fixtures.
  - ADR 0001 lists the owner's five stages, with a dated note.
  - Preview was reset first. Its `tournaments`, `pairs` and `matches` had 0 rows, and `stages` had only the 5 seeded rows. The triggers and the four tables were dropped, the 0005–0007 rows were deleted from `d1_migrations`, and the migrations were re-applied. Players (84), clubs (4) and categories (4) are unchanged.
  - The production commands above still apply as written.

Resolved 2026-12-09: PR #44 merged. Production migrated (0005-0007) after a backup in `.wrangler/backups/`; verified 5 stages, 2 pair triggers, empty tournaments/pairs/matches, 84 players intact.
