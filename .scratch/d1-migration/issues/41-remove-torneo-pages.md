# 41: Remove `/torneo` and its pages

**What to build:** Delete the Sheets-backed active tournament pages. The live federation tournament is `/torneos/<slug>` on D1 since phase 4, and eventos are `/eventos/<slug>` since phase 5. Decisions: spec "Decisions for phase 6" (owner, 2026-12-21).

- Delete `/torneo`, `/torneo/agenda`, `/torneo/export` (the PDF: `TournamentExport.tsx`, `TournamentExportPdf.tsx`, `src/data/tournament-export.ts`), `/torneo/diagnostico` and `/api/torneo-diagnostico`.
- Delete `src/data/tournament-diagnostics.ts` whole (sheet checks, missing category or position, likely promotions) and its tests.
- Delete `tournament-availability.ts`, `active-tournament-config.ts` and the `/torneo` card on the home page and on `/torneos`.
- `/torneo` and `/torneo/*` redirect (301) to `/torneos/`.
- Fix every comment or link that still points at `/torneo/...` (for example the one in `src/pages/admin/jugadores/index.astro`).

**Who:** an agent. No migration. No production step.

**Blocked by:** 40

**Status:** resolved

- [x] `/torneo`, `/torneo/agenda`, `/torneo/export` and `/torneo/diagnostico` redirect to `/torneos/`; `/api/torneo-diagnostico` is gone (404)
- [x] The home page and `/torneos` have no `/torneo` card, and the live federation tournament still shows from D1
- [x] No source file references the deleted modules; typecheck, tests and build pass
- [x] `sitemap` and the header have no `/torneo` entry
- [x] Checked on the Worker after merge: the redirects and the home page

**Out of scope:**

- Removing `csv.ts`, the `sheet` loader and papaparse (issue 42).
- A likely-promotions check on D1.

**Notes and constraints:**

- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments
- 2026-12-21 (resolved, PR #76): deleted `/torneo`, its agenda, the PDF export (and `@react-pdf/renderer`), `/torneo/diagnostico`, `/api/torneo-diagnostico`, `tournament-diagnostics.ts`, `tournament-availability.ts`, `active-tournament-config.ts`, `createPlayerMatcher` and the `/torneo` cards. `src/pages/torneo/[...rest].ts` (on demand) answers 301 to `/torneos/` for every method; Astro `redirects` can't map a rest param to a fixed target.
  - `TournamentViewHeader` has no federation default any more: `identity` is required on `TournamentAgenda` and, through a props union, on `ActiveTournament` when the header shows.
  - Checked on the Worker after merge: `/torneo`, `/torneo/`, `/torneo/agenda/`, `/torneo/export/`, `/torneo/diagnostico/` and `/torneo/a/b?x=1` answer 301 to `/torneos/`; `/api/torneo-diagnostico` 404; `/`, `/torneos/` and `/eventos/nucleo-gye-2026/` 200.
  - The home page lost its Sheets "Torneo activo" card; a D1 replacement is pending the owner's decision.
