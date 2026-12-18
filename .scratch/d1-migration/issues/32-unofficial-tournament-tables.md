# 32: Unofficial tournament tables

**What to build:** The evento tables exist in D1 with every constraint the federation tables have, so the Núcleo GYE import (issue 33) and the evento screens (36 to 39) can only write data the database accepts. No page or repository reads them yet. Decisions: spec "Decisions for phase 5" (owner, 2026-12-18), ADR "Unofficial" (amended 2026-12-18) and the ERD.

**Schema** (Drizzle; every FK `ON DELETE RESTRICT`, no `CASCADE`; shares `clubs`, `players`, `stages` and Better Auth's `user`):

- `unofficial_tournaments`: like `tournaments` (issue 13) without `scoring`: `id` INTEGER PK, `slug` UNIQUE, `name`, `club_id` FK `clubs`, `status` (`draft` | `in_progress` | `finished`, same CHECK), `delay_minutes` (same CHECK), `notice`, `notice_updated_at`. Index on `club_id`. **No single-in-progress index:** several eventos can be `in_progress` at once, and alongside a federation tournament in progress.
- `unofficial_categories`: `id` INTEGER PK, `tournament_id` FK `unofficial_tournaments`, `name` TEXT NOT NULL, `scoring` TEXT NOT NULL (JSON object, same CHECK and same shape as `tournaments.scoring`, `{"bestOf":1,"targets":[21]}`), `sort_order` INTEGER NOT NULL. `UNIQUE (tournament_id, name)` and `UNIQUE (id, tournament_id)`, the target of the composite FKs below.
- `unofficial_pairs`: mirrors `pairs`, with `category_id` an INTEGER and a composite FK `(category_id, tournament_id)` → `unofficial_categories (id, tournament_id)`. Same CHECKs (distinct players, zone), `UNIQUE (id, tournament_id, category_id)`, the unordered-players unique index, the one-pair-per-player-per-category triggers (insert and update) and the same indexes. A player may play several categories of one evento.
- `unofficial_matches`: mirrors `matches`: `stage_id` FK `stages`, `number` UNIQUE per evento, composite FK `(category_id, tournament_id)` → `unofficial_categories`, composite side FKs `(side, tournament_id, category_id)` → `unofficial_pairs`, the same CHECKs (distinct sides, sets need sides, sets a JSON array, `scheduled_at` round-trip, zone, `grupo` has zone), `version`, `updated_by`, `updated_at`, and the same indexes.
- `unofficial_tournament_operators(tournament_id, user_id)`: mirrors `drizzle/0009_tournament_operators.sql`: composite PK, RESTRICT FKs to `unofficial_tournaments` and `user`, an index on `user_id`, no `expires_at`. It replaces the ADR's email-based `unofficial_operators`.

Generate with `pnpm db:generate` and review by hand. The triggers and the expression index go in a custom migration, as in `drizzle/0007_pairs_player_rules.sql`. Check the SQL only creates new tables (no rebuild of an existing one) and has no `CASCADE`.

**Who:** an agent for the code. **The owner applies the migration** to the preview and production databases after a backup into `.wrangler/backups/`, before 34 is merged (the `feat/d1` Worker reads the production database).

**Blocked by:** None. Open question below.

**Status:** needs-info

- [ ] Drizzle schema for the five tables as above; a generated, hand-reviewed migration plus a custom one for the triggers and the expression index
- [ ] Migrations apply cleanly to local D1; `migrations list` shows nothing pending
- [ ] Constraint tests on a migrated local D1 (like the issue 13 tests), each an insert or delete the database refuses: a category of another evento on a pair or match; a match side that is a pair of another evento or category; the same player twice in a pair; (B, A) after (A, B); a player in two pairs of the same evento and category (insert and update); equal sides; sets with a NULL side; sets that are not a JSON array; scoring that is not a JSON object; a bad `scheduled_at`; a `grupo` match without zone; a two-character zone; two categories with the same name in one evento; a duplicate match number; an unknown stage; an operator row for an unknown user or evento; deleting an evento, category, pair, player or user that is referenced
- [ ] Tests that the allowed cases pass: two eventos `in_progress` at once, and one alongside a federation tournament `in_progress`; a player in two categories of one evento (Gemma Moiso, Benjamín Yornet); the same category name in two eventos; a knockout match with NULL sides
- [ ] No existing table changes; federation tests still pass
- [ ] Owner commands for preview and production (backup, Time Travel bookmark, `migrations list`, `migrations apply`, a `sqlite_master` check of the five tables) are written in a comment here, not run by the agent

**Out of scope:**

- Repositories, pages and screens (33 to 39).
- Any change to the federation tables.

**Notes and constraints:**

- **Open question for the owner (blocks 32 and 33).** The Núcleo GYE sheet breaks the one-pair-per-player-per-category rule twice: Sol Moran is in N2A-2 and N2B-3 (Núcleo B), and Lautaro Quiroga in GB-2 and GC-1 (Goma). Each is either two people with the same name (then two player rows), a typo in the sheet (then which name is right), or a real evento rule that a player may fill in for a second pair (then the trigger does not apply to eventos, and this issue drops it). The import cannot land with the trigger until the owner answers.
- **Category ids are integers,** not slugs: evento categories are free names ("Núcleo A") and repeat across eventos.
- **Production database.** Agents never run remote commands against the D1 databases.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments
