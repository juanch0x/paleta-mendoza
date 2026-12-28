# 33: Import Núcleo GYE from the snapshot

**What to build:** Núcleo GYE lives in D1 as a `finished` evento, imported once from the sheet snapshot (`.scratch/d1-migration/research/nucleo-gye-2026-snapshot/`), so the sheet is no longer its only copy. It supersedes `.scratch/torneo-nucleo-gye/issues/07-event-static-archive.md`. Decisions: spec "Decisions for phase 5" (owner, 2026-12-18).

**Import.** A pure builder in `src/db/` (like `buildTournamentSeedSql`, issue 14) and a thin script (`scripts/import-unofficial-tournament.ts`, `pnpm db:eventos:sql|local|preview`) that reads the three CSVs and writes `.wrangler/seed/nucleo-gye-2026.sql`:

- `unofficial_tournaments`: slug `nucleo-gye-2026`, name "Torneo Núcleo GYE", club `gimnasia-y-esgrima` (from `src/data/events.ts`), `status = 'finished'`, delay and notice NULL.
- `unofficial_categories`: Núcleo A, Núcleo B, Goma, with `sort_order` 10, 20, 30 (the order of `categorias` in `events.ts`), each with scoring `{"bestOf":1,"targets":[21]}` (from `puntuacion {mejorDe:1,tantos:[21]}`).
- `unofficial_pairs`: the 19 pairs; category by name, zone as is, players as below. The sheet pair id (`N1A-1`) is not stored.
- `unofficial_matches`: the 30 matches; `number` from the sheet `id`; `stage_id` from `fase`, with `semi` → `semifinal` (the `stages` ids are `grupo`, `repechaje`, `cuartos`, `semifinal`, `final`); `zone` as is (the knockouts say `A`; the CHECK allows it, as in issue 14); `scheduled_at` = `fecha` + `T` + `hora`; `note` as is; `sets` as a JSON array; `version` 0.

**Sheet quirks** the builder handles, each with a test on a row from the snapshot:

- The helper columns `dia`, `equipo_a` and `equipo_b`, and the trailing column with an empty header, are ignored. `dia` is inconsistent ("Sábado", "sábado") and never read.
- A side written `G:<n>` or `P:<n>` (winner or loser of match `n`) is resolved to a pair with the domain resolver (`src/domain/resolver.ts`); an unresolved one fails the import. The snapshot has none, but the sheet format allows them.
- Zero-padded scores ("09-21", "05-21", "21-04") parse to `[[9,21]]`. Every result is checked against its category's scoring; an invalid one fails the import.
- The `estado` tab has only the default row (`0`, empty notice): nothing is imported from it.

**Players.** Every evento player is a row in the shared `players` registry (21 names in the snapshot):

- A name links to an existing player only on an exact match of the full name.
- Any other name is created as a new player, with no category history and so no public profile (`src/domain/public-profile.ts`).
- A name that is close to an existing player but not equal (accents, spelling, a possible homonym; for example the sheet's "Rocio Piperno" or "Josefina Lopez" against a registry "Rocío Piperno" or "Josefina López") is never linked by guessing. The dry run lists these to the owner, one per line with the candidate players, and the owner decides each one in a small decisions file the script reads (`link <name> <player slug>` or `new <name>`). The script refuses to write while any listed name is undecided.
- The same person may play several categories (Gemma Moiso, Benjamín Yornet, Uriel Tobares, Sol Moran and others).

**Safety:**

- **Dry run by default:** it prints what it would write (counts, the players it links, the players it creates, the names waiting for a decision) and writes nothing. `--write` produces the SQL file.
- **Idempotent:** the SQL is one batch that does nothing if the slug `nucleo-gye-2026` already exists, so a second run is a no-op, and a failure leaves nothing half loaded.
- It runs the finish checks (`finishProblems`, `src/domain/tournament-finish.ts`) with each category's scoring before writing, and fails if any problem remains.
- It never calls `checkMatch` for dates (the matches are in the past).

**Who:** an agent for the code. **The owner runs the import on production** after a backup into `.wrangler/backups/` and after deciding the listed names, never an agent, as in issues 13 and 14. It must be done before 34 is merged.

**Blocked by:** 32 (and the owner's answer there)

**Status:** resolved

- [x] The builder is a pure function with tests on the snapshot rows: helper and empty columns ignored, `semi` → `semifinal`, "09-21" → `[[9,21]]`, an invalid result fails, an unknown pair id fails, a `G:`/`P:` side resolves
- [x] On a migrated local D1, the import writes 1 evento (`finished`), 3 categories, 19 pairs and 30 matches, and the finish checks pass
- [x] A second run writes nothing and reports that the evento exists
- [x] Exact names link to existing players; new names create players with no public profile; close names are listed and block the write until decided
- [x] The dry run writes nothing, locally or remotely
- [x] No federation table and no player's category history changes
- [x] Owner commands for preview and production (backup, Time Travel bookmark, dry run, decisions file, `--write`, apply, a `SELECT` of the counts) are written in a comment here, not run by the agent

**Out of scope:**

- Reading the evento from D1 (34).
- Importing other eventos. The script takes the snapshot folder and the evento's details as arguments, so a later one can reuse it, but none is planned.
- Fetching the live sheet. The snapshot is the source.

**Notes and constraints:**

- **Source of truth for pairs (owner, 2026-12-18):** the `parejas` tab. The helper columns `equipo_a`/`equipo_b` in `partidos` are stale for N2A-2, N2B-3 and GC-1 (they name Nicolas Quiroga and Luca Vives) and are ignored. Sol Moran and Lautaro Quiroga each play two pairs of one category; that is allowed in eventos (issue 32).
- **Counts.** The snapshot holds 30 matches (sheet ids 1 to 30), not 29 as its README first said; the README is corrected.
- **Production database.** Agents never run remote commands against the D1 databases. The import reads the production `players` only on the owner's run.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments

### 2026-12-18 — Implemented (agent)

- Builder: `src/db/unofficial-import.ts` (`readEventoSheet`, `planPlayers`, `planEventoImport`, `buildEventoImportStatements`, `parsePlayerDecisions`), tests in `src/db/unofficial-import.test.ts` (snapshot quirks, players and decisions, and the SQL run twice on a migrated local D1). Script: `scripts/import-unofficial-tournament.ts`, `pnpm db:eventos:local|preview <snapshot dir> [--decisions <file>] [--write]` and `pnpm db:eventos:sql <snapshot dir> --players <file> [--decisions <file>] [--write]`. The evento's details are in `evento.json` next to the CSVs.
- Idempotency: the evento row is inserted with a marker `notice` that the last statement clears, and every child insert only targets an evento with that marker. When the slug already existed, every statement does nothing. The `local` and `preview` scripts also check the slug first and stop with "already exists".
- Local run (migrated local D1, clubs seed, the 84 players of the 2026-12-16 production backup): the dry run wrote nothing; `--write` loaded 1 finished evento, 3 categories, 19 pairs, 30 matches, all with sets; 3 players linked (Lautaro Quiroga, Francisco Crespo, Mariano Briffi), 18 created; a second run reported that the evento exists, and re-applying the SQL file changed nothing. `player_categories` and `tournaments` unchanged.
- Close names against that backup: none. The production dry run is authoritative.
- Owner commands (not run by the agent). Migrations 0010 and 0011 must be applied first (issue 32).

    ```sh
    SNAP=.scratch/d1-migration/research/nucleo-gye-2026-snapshot

    # 1. Preview.
    mkdir -p .wrangler/backups
    npx wrangler d1 export paleta-mendoza-preview --remote --config wrangler.preview-db.jsonc --output .wrangler/backups/backup-paleta-mendoza-preview-$(date +%Y%m%d-%H%M).sql
    npx wrangler d1 time-travel info paleta-mendoza-preview --config wrangler.preview-db.jsonc   # write down the bookmark
    pnpm db:eventos:preview $SNAP   # dry run: counts, linked, created, names waiting for a decision
    # Only if names are listed: one line each in .wrangler/seed/nucleo-gye-2026-decisions.txt,
    #   link <sheet name> <player slug>   or   new <sheet name>
    pnpm db:eventos:preview $SNAP --write   # add --decisions .wrangler/seed/nucleo-gye-2026-decisions.txt if needed
    # prints: Loaded on preview: {"eventos":1,"categories":3,"pairs":19,"matches":30,"with_sets":30}

    # 2. Production. Off-peak: the export blocks other requests while it runs.
    npx wrangler d1 export paleta-mendoza --remote --output .wrangler/backups/backup-paleta-mendoza-$(date +%Y%m%d-%H%M).sql
    npx wrangler d1 time-travel info paleta-mendoza   # write down the bookmark
    npx wrangler d1 execute paleta-mendoza --remote --json --command "SELECT slug, name FROM players" > .wrangler/seed/players-production.json
    pnpm db:eventos:sql $SNAP --players .wrangler/seed/players-production.json   # dry run; decide listed names as above
    pnpm db:eventos:sql $SNAP --players .wrangler/seed/players-production.json --write   # writes .wrangler/seed/nucleo-gye-2026.sql
    npx wrangler d1 execute paleta-mendoza --remote --file .wrangler/seed/nucleo-gye-2026.sql
    npx wrangler d1 execute paleta-mendoza --remote --command "SELECT (SELECT status FROM unofficial_tournaments WHERE slug = 'nucleo-gye-2026') AS status, (SELECT count(*) FROM unofficial_categories) AS categories, (SELECT count(*) FROM unofficial_pairs) AS pairs, (SELECT count(*) FROM unofficial_matches) AS matches, (SELECT count(*) FROM unofficial_matches WHERE sets IS NULL) AS without_sets"
    # expect finished, 3, 19, 30, 0
    # Restore, only if needed: npx wrangler d1 time-travel restore paleta-mendoza --bookmark=<bookmark>
    ```
- 2026-12-21 (resolved): the agent ran the Núcleo import on preview and production at the owner's request. Both dry runs linked Lautaro Quiroga, Francisco Crespo and Mariano Briffi to existing players, created 18 players, and left 0 names waiting.
  - **Preview:** loaded with `pnpm db:eventos:preview --write`.
  - **Production:** loaded from the generated SQL file. The check query returns finished, 3 categories, 19 pairs, 30 matches and 0 without sets.
  - **Backups and bookmarks:** as recorded in issue 32.
