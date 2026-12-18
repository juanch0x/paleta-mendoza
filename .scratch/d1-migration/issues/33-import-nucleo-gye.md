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

**Status:** needs-info

- [ ] The builder is a pure function with tests on the snapshot rows: helper and empty columns ignored, `semi` → `semifinal`, "09-21" → `[[9,21]]`, an invalid result fails, an unknown pair id fails, a `G:`/`P:` side resolves
- [ ] On a migrated local D1, the import writes 1 evento (`finished`), 3 categories, 19 pairs and 30 matches, and the finish checks pass
- [ ] A second run writes nothing and reports that the evento exists
- [ ] Exact names link to existing players; new names create players with no public profile; close names are listed and block the write until decided
- [ ] The dry run writes nothing, locally or remotely
- [ ] No federation table and no player's category history changes
- [ ] Owner commands for preview and production (backup, Time Travel bookmark, dry run, decisions file, `--write`, apply, a `SELECT` of the counts) are written in a comment here, not run by the agent

**Out of scope:**

- Reading the evento from D1 (34).
- Importing other eventos. The script takes the snapshot folder and the evento's details as arguments, so a later one can reuse it, but none is planned.
- Fetching the live sheet. The snapshot is the source.

**Notes and constraints:**

- **Blocked on the owner's answer in 32:** Sol Moran is in two pairs of Núcleo B (N2A-2, N2B-3) and Lautaro Quiroga in two pairs of Goma (GB-2, GC-1), which the one-pair-per-player-per-category trigger refuses. If they are homonyms, the decisions file creates a second player for one of them; if a typo, the owner gives the right name; if a fill-in is allowed in eventos, 32 drops the trigger.
- **Counts.** The snapshot holds 30 matches (sheet ids 1 to 30), not 29 as its README first said; the README is corrected.
- **Production database.** Agents never run remote commands against the D1 databases. The import reads the production `players` only on the owner's run.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments
