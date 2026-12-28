# 14: Import the archived tournaments and read them from D1

**What to build:** The four archived tournaments live in D1 as `finished` tournaments, imported once from the archive JSON, and a D1 `ArchivedTournamentRepository` returns them in the document shape the domain already uses. A parity test proves that the tournament pages, the annual tables and the stats come out the same from JSON and from D1. Pages keep reading JSON in this issue.

**Import.** A pure `buildTournamentSeedSql(archives, categories)` in `src/db/seed.ts` and a thin script (`scripts/build-tournament-seed.ts`, `pnpm db:tournaments:sql|local|preview`), like the player import of issue 08. It reads `registro.json` and the archive files through `loadRegisteredArchives` and writes `.wrangler/seed/tournaments.sql`:

- `tournaments`: `slug`, `name` from the registry `nombre`, `club_id` from `clubId`, `status = 'finished'`, the default federation `scoring`; `delay_minutes`, `notice` and `notice_updated_at` NULL. The display date, host club name, logo and `alcance` are not stored: they are derived on read (see below).
- `pairs`: category name mapped to `categories.id`; players found by slug (`(SELECT id FROM players WHERE slug = …)`); `zone` as is. The archive pair id (`1A-1`) is not stored.
- `matches`: `number` from the match id (`"12"` → 12); `stage_id` from `fase`, with `semi` → `semifinal` (the archives and the domain say `semi`, the ADR and the `stages` table say `semifinal`) and the other three unchanged; `zone` as is (Club Social Maipú has zone `A` on its knockout matches; keep it, the CHECK allows it); `scheduled_at` = `fecha` + `T` + `hora`; `note` as is (Regatas has three); `sets` as the JSON array; each side found by the pair's tournament, category and players; `version` 0, `updated_by` and `updated_at` NULL.
- It fails, naming the tournament, when a category, stage or player slug has no row, when a match side is a label instead of a pair, or when the finish checks fail (every match has a complete result under the scoring, every category has a final). The finish checks become a pure function in `src/domain/` that phase 4 reuses when the admin finishes a tournament.
- **One-time per database**, like the player import: the scripts count `tournaments` first and refuse to run when it has rows. The whole file is one batch, so a failure leaves nothing half loaded.

**Read model.** `createD1ArchivedTournamentRepository(db)` in `src/data/repositories/d1.ts` returns `ArchiveRecord[]` for `finished` tournaments only, newest first by derived date (today's registry order), with a fixed number of queries per call (no query per tournament):

- pair `id` = the D1 integer as a string; pair `jugadores` = the two player slugs; pair `nombre` = the two current player names joined with " / " (derived, ADR);
- match `id` = `String(number)`; `fase` = the stage id, with `semifinal` → `semi` until the domain renames it; `fecha` and `hora` split from `scheduled_at`; each side a `pareja` participant;
- `fecha` (display, "Noviembre 2026") = the month and year of the first match; `hostClubName` and `clubLogo` from `clubs`; `alcance` = "Fase de grupos y playoffs" when any match is not `grupo`, else "Fase de grupos" (as `freeze` derives it); `edition` = the part of `name` before " · " (owner decision, 2026-12-08).

**Parity.** On a migrated local D1 seeded with clubs, the players (preview copy, see the README) and the import: for every archive, the D1 record equals the JSON record except pair ids and pair names (pair names: the 24 accent-only differences below are expected; every other field equal); `buildAnnualTables` and `buildPlayerStats` for every period view, and the standings of every category and zone are equal from both sources; `archivePlayerRules` give the same problems.

Expected pair-name changes (archive text from the Sheet versus registry name; 24 of 109 pairs, all accents, none in Regatas), for example "Isaias Fernández" → "Isaías Fernández", "Hernan Fontana" → "Hernán Fontana", "Martín Armenault" → "Martin Armenault". The test lists them, so a new difference fails it.

**Who:** an agent. The production import is run by the owner (or by Juan with the owner's OK) after a backup, never by the agent.

**Blocked by:** 13

**Status:** resolved

- [ ] `buildTournamentSeedSql` is pure and unit-tested: maps categories, stages (`semi` → `semifinal`), players and pair sides; fails on an unknown category, stage or player, on a label side, and on a tournament that fails the finish checks
- [ ] The finish checks are a pure domain function with unit tests (incomplete result, category without a final)
- [ ] The import scripts refuse to run when `tournaments` has rows
- [ ] Import loaded into local D1 and the preview database: 4 tournaments, 109 pairs, 214 matches (recount from the JSON at the time); every `matches.sets` is a complete result
- [ ] D1 `ArchivedTournamentRepository` with a fixed number of queries, returning only `finished` tournaments, newest first
- [ ] Parity test above passes, with the expected pair-name differences listed
- [ ] Owner commands for production (backup, check `tournaments` is empty, generate and run the SQL, count check) are written in a comment here, not run by the agent

## Comments

- 2026-12-09: Implemented in [PR #45](https://github.com/juanch0x/paleta-mendoza/pull/45), which targets `feat/d1`. Waiting for human review and merge.
  - Counts recomputed from the JSON: 4 tournaments, 109 pairs (24 + 24 + 30 + 31), 214 matches (48 + 44 + 61 + 61), as expected.
  - Loaded into local D1 and `paleta-mendoza-preview` only (preview had 0 tournaments before): 4 finished tournaments, 109 pairs, 214 matches, no match without sets or sides. A second run refuses ("tournaments already has 4 rows").
  - Parity passes with exactly the 24 expected pair-name changes, all accent-only, none in Regatas (listed in `src/data/repositories/archived-tournaments-parity.test.ts`). Without the preview copy in `.wrangler/seed/preview-players.sql` (CI) the test still runs the real import with stand-in players (6 of 8 tests); only the pair-name list and the annual tables and stats need the real players.
  - Review fixes (2026-12-09): the builder also checks, naming the tournament, a date or time that is not real, a group match without a zone, and a player in two pairs of one category. The generated SQL for the four archives is unchanged, so preview was not reloaded.
  - Deviations: `buildTournamentSeedSql(archives, categories, playerSlugs)` takes the target database's player slugs as a third argument, so a missing player fails before the SQL runs and names the tournament (in SQL it would only be a NOT NULL error). `db:tournaments:local|preview` read them from the target; `db:tournaments:sql` takes them as `--players <file>`. The script loads the archives with `loadArchivesOf` (same registry, files and player-free rules as `loadRegisteredArchives`), because `import.meta.glob` only works inside Vite.
  - `wrangler d1 execute --file` runs the file atomically: checked on local D1 with a failing last statement (0 rows left), and Wrangler states it for remote ("your DB will return to its original state").
  - Owner commands for production (not run). Migrations 0005 to 0007 are already applied there. Check that `tournaments` is empty before the import. `d1 export` blocks other queries to the database while it runs (seconds at this size), so run it when nobody is using the admin. Note the bookmark from `time-travel info` before the execute step: if anything looks wrong afterwards, one command restores the database to it.
    ```sh
    mkdir -p .wrangler/backups && npx wrangler d1 export paleta-mendoza --remote --output .wrangler/backups/backup-paleta-mendoza-$(date +%Y%m%d).sql
    npx wrangler d1 execute paleta-mendoza --remote --command "SELECT count(*) AS n FROM tournaments"   # must be 0; otherwise stop
    mkdir -p .wrangler/seed && npx wrangler d1 execute paleta-mendoza --remote --json --command "SELECT slug FROM players" > .wrangler/seed/players-production.json
    pnpm db:tournaments:sql --players .wrangler/seed/players-production.json   # expect "4 tournaments, 109 pairs, 214 matches"
    npx wrangler d1 time-travel info paleta-mendoza   # note the bookmark
    # Restore, only if needed: npx wrangler d1 time-travel restore paleta-mendoza --bookmark=<bookmark>
    npx wrangler d1 execute paleta-mendoza --remote --file .wrangler/seed/tournaments.sql
    npx wrangler d1 execute paleta-mendoza --remote --command "SELECT (SELECT count(*) FROM tournaments WHERE status = 'finished') AS tournaments, (SELECT count(*) FROM pairs) AS pairs, (SELECT count(*) FROM matches) AS matches"
    # expect 4, 109, 214
    ```
- 2026-12-09: PR #45 merged. Production import run after a backup in `.wrangler/backups/` and a time-travel bookmark: 4 finished tournaments, 109 pairs, 214 matches, 0 incomplete, 22 semifinal matches, 84 players unchanged.
