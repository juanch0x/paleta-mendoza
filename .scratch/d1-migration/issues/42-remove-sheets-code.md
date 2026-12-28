# 42: Remove the Sheets code

**What to build:** Strip every Google Sheets read from the app, so the site depends only on D1. Decisions: spec "Decisions for phase 6".

- Remove the Sheets branch from `ActiveTournament`, `TournamentAgenda` and `TournamentFromEndpoint`; they keep only the D1 path.
- Move the `TournamentStatus` type out of `csv.ts` to where its D1 users live.
- Delete `csv.ts`, `fetch-csv.ts`, `active-tournament.ts`, `active-tournament-cache.ts`, `tournament-status.ts`, `src/db/unofficial-import.ts`, `scripts/import-unofficial-tournament.ts` and the `db:eventos:*` scripts, the Sheets-only tests and the `papaparse` dependency.
- Replace the Núcleo GYE parity test (D1 vs the sheet) with a frozen-output snapshot of the D1 evento view.
- Remove the unused env vars from config and `.env.example` documentation: `GOOGLE_SHEETS_API_KEY`, `GOOGLE_SHEETS_SPREADSHEET_ID`, `TOURNAMENT_DIAGNOSTICS_TOKEN`, `PUBLIC_ACTIVE_TOURNAMENT_*_CSV_URL`, `PUBLIC_TOURNAMENT_ACTIVE`. The owner edits `.env.example` (agents cannot read it) and removes the values from the Cloudflare dashboard.

**Who:** an agent; the owner for `.env.example` and the dashboard.

**Blocked by:** 41

**Status:** resolved

- [x] No source file imports `papaparse` or fetches a Google URL (`grep` for `docs.google`, `sheets.googleapis`, `papaparse` is empty outside docs and `.scratch`)
- [x] Torneo and evento views (public, agenda, polling) pass their tests on the D1 path only
- [x] The Núcleo GYE snapshot test pins the evento view
- [x] Typecheck, tests and build pass
- [x] Checked on the Worker after merge: `/torneos/<slug>`, `/eventos/nucleo-gye-2026/` and its agenda

**Out of scope:**

- README and skill docs (issue 43).
- `scripts/build-regatas-groups.mjs` (historical; keep or delete in 43).

**Notes and constraints:**

- Highest risk of the phase: the torneo and evento screens are shared. Run every view test.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments
- 2026-12-21 (resolved, PR #77): the site reads no Google Sheets. Deleted `csv.ts`, `fetch-csv.ts`, `active-tournament.ts`, `active-tournament-cache.ts`, `tournament-status.ts`, the evento import (`unofficial-import.ts`, `scripts/import-unofficial-tournament.ts`, `db:eventos:*`), `crearResolver`/`construirPartidos`, `papaparse` and `@types/papaparse`. `ActiveTournament` and `TournamentAgenda` take a required `tournament` prop; the Sheets loading/error states and sessionStorage cache were Sheets-only (the island `TournamentFromEndpoint` keeps its own states and polling, unchanged).
  - The Núcleo parity test became `src/tests/nucleo-gye-snapshot.test.ts`: in-memory D1 from the committed `src/tests/fixtures/nucleo-gye-2026/seed.sql`, a file snapshot (`src/tests/__snapshots__/nucleo-gye-2026.view.json`, fails in CI if missing) plus three hand-computed standings rows. A snapshot update needs a human review of the standings.
  - `isPartialResult` stays: the D1 evento read uses it (`partialIsPending`, `d1.ts`).
  - `tournamentPath` (`torneo/<slug>`) is kept: it is a public `/estadisticas` URL segment, not a `/torneo` link.
  - Checked on the Worker after merge: `/torneos/clausura-villa-emilia-2026/`, `/eventos/nucleo-gye-2026/`, its agenda and JSON (19 pairs, 30 matches, 3 categories) answer 200.
  - Owner: remove `GOOGLE_SHEETS_API_KEY`, `GOOGLE_SHEETS_SPREADSHEET_ID`, `TOURNAMENT_DIAGNOSTICS_TOKEN`, `PUBLIC_ACTIVE_TOURNAMENT_*_CSV_URL` and `PUBLIC_TOURNAMENT_ACTIVE` from `.env.example` and the Cloudflare dashboard.
