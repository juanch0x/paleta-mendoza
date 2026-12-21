# 41: Remove `/torneo` and its pages

**What to build:** Delete the Sheets-backed active tournament pages. The live federation tournament is `/torneos/<slug>` on D1 since phase 4, and eventos are `/eventos/<slug>` since phase 5. Decisions: spec "Decisions for phase 6" (owner, 2026-12-21).

- Delete `/torneo`, `/torneo/agenda`, `/torneo/export` (the PDF: `TournamentExport.tsx`, `TournamentExportPdf.tsx`, `src/data/tournament-export.ts`), `/torneo/diagnostico` and `/api/torneo-diagnostico`.
- Delete `src/data/tournament-diagnostics.ts` whole (sheet checks, missing category or position, likely promotions) and its tests.
- Delete `tournament-availability.ts`, `active-tournament-config.ts` and the `/torneo` card on the home page and on `/torneos`.
- `/torneo` and `/torneo/*` redirect (301) to `/torneos/`.
- Fix every comment or link that still points at `/torneo/...` (for example the one in `src/pages/admin/jugadores/index.astro`).

**Who:** an agent. No migration. No production step.

**Blocked by:** 40

**Status:** ready-for-agent

- [ ] `/torneo`, `/torneo/agenda`, `/torneo/export` and `/torneo/diagnostico` redirect to `/torneos/`; `/api/torneo-diagnostico` is gone (404)
- [ ] The home page and `/torneos` have no `/torneo` card, and the live federation tournament still shows from D1
- [ ] No source file references the deleted modules; typecheck, tests and build pass
- [ ] `sitemap` and the header have no `/torneo` entry
- [ ] Checked on the Worker after merge: the redirects and the home page

**Out of scope:**

- Removing `csv.ts`, the `sheet` loader and papaparse (issue 42).
- A likely-promotions check on D1.

**Notes and constraints:**

- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments
