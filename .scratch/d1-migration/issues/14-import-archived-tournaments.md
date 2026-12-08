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
- `fecha` (display, "Noviembre 2026") = the month and year of the first match; `hostClubName` and `clubLogo` from `clubs`; `alcance` = "Fase de grupos y playoffs" when any match is not `grupo`, else "Fase de grupos" (as `freeze` derives it); `edition` = the part of `name` before " · " (see the open decision in the spec).

**Parity.** On a migrated local D1 seeded with clubs, the players (preview copy, see the README) and the import: for every archive, the D1 record equals the JSON record except pair ids and pair names (pair names: the 24 accent-only differences below are expected; every other field equal); `buildAnnualTables` and `buildPlayerStats` for every period view, and the standings of every category and zone are equal from both sources; `archivePlayerRules` give the same problems.

Expected pair-name changes (archive text from the Sheet versus registry name; 24 of 109 pairs, all accents, none in Regatas), for example "Isaias Fernández" → "Isaías Fernández", "Hernan Fontana" → "Hernán Fontana", "Martín Armenault" → "Martin Armenault". The test lists them, so a new difference fails it.

**Who:** an agent. The production import is run by the owner (or by Juan with the owner's OK) after a backup, never by the agent.

**Blocked by:** 13

**Status:** ready-for-agent

- [ ] `buildTournamentSeedSql` is pure and unit-tested: maps categories, stages (`semi` → `semifinal`), players and pair sides; fails on an unknown category, stage or player, on a label side, and on a tournament that fails the finish checks
- [ ] The finish checks are a pure domain function with unit tests (incomplete result, category without a final)
- [ ] The import scripts refuse to run when `tournaments` has rows
- [ ] Import loaded into local D1 and the preview database: 4 tournaments, 109 pairs, 214 matches (recount from the JSON at the time); every `matches.sets` is a complete result
- [ ] D1 `ArchivedTournamentRepository` with a fixed number of queries, returning only `finished` tournaments, newest first
- [ ] Parity test above passes, with the expected pair-name differences listed
- [ ] Owner commands for production (backup, check `tournaments` is empty, generate and run the SQL, count check) are written in a comment here, not run by the agent

## Comments
