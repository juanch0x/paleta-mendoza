# 42: Remove the Sheets code

**What to build:** Strip every Google Sheets read from the app, so the site depends only on D1. Decisions: spec "Decisions for phase 6".

- Remove the Sheets branch from `ActiveTournament`, `TournamentAgenda` and `TournamentFromEndpoint`; they keep only the D1 path.
- Move the `TournamentStatus` type out of `csv.ts` to where its D1 users live.
- Delete `csv.ts`, `fetch-csv.ts`, `active-tournament.ts`, `active-tournament-cache.ts`, `tournament-status.ts`, `src/db/unofficial-import.ts`, `scripts/import-unofficial-tournament.ts` and the `db:eventos:*` scripts, the Sheets-only tests and the `papaparse` dependency.
- Replace the Núcleo GYE parity test (D1 vs the sheet) with a frozen-output snapshot of the D1 evento view.
- Remove the unused env vars from config and `.env.example` documentation: `GOOGLE_SHEETS_API_KEY`, `GOOGLE_SHEETS_SPREADSHEET_ID`, `TOURNAMENT_DIAGNOSTICS_TOKEN`, `PUBLIC_ACTIVE_TOURNAMENT_*_CSV_URL`, `PUBLIC_TOURNAMENT_ACTIVE`. The owner edits `.env.example` (agents cannot read it) and removes the values from the Cloudflare dashboard.

**Who:** an agent; the owner for `.env.example` and the dashboard.

**Blocked by:** 41

**Status:** ready-for-agent

- [ ] No source file imports `papaparse` or fetches a Google URL (`grep` for `docs.google`, `sheets.googleapis`, `papaparse` is empty outside docs and `.scratch`)
- [ ] Torneo and evento views (public, agenda, polling) pass their tests on the D1 path only
- [ ] The Núcleo GYE snapshot test pins the evento view
- [ ] Typecheck, tests and build pass
- [ ] Checked on the Worker after merge: `/torneos/<slug>`, `/eventos/nucleo-gye-2026/` and its agenda

**Out of scope:**

- README and skill docs (issue 43).
- `scripts/build-regatas-groups.mjs` (historical; keep or delete in 43).

**Notes and constraints:**

- Highest risk of the phase: the torneo and evento screens are shared. Run every view test.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments
