# 27: Delay and notice

**What to build:** While a tournament is in progress, the admin and its assigned operators set a delay in minutes and a short notice, and the public tournament page shows them. Decisions: spec "Decisions for the live federation tournament", "Delay and notice" (owner, 2026-12-11).

- **Where:** a "Demora y aviso" block on the tournament screen, only while `in_progress`. Not shown in `draft` or `finished`.
- **Delay** (`delay_minutes`): a whole number of minutes; 0 or empty means no delay (stored as NULL). Shown publicly as "Los partidos vienen con ~20 min de demora".
- **Notice** (`notice`, `notice_updated_at`): short free text (set a length cap, for example 200 characters), saved with the current time in `notice_updated_at`. Shown publicly with its time, for example "Aviso (actualizado 15:40): …". A "Borrar aviso" button clears both columns.
- **Public display:** on the page of the tournament in progress, near the top, in large plain text. Hidden when both are empty. Served in `/api/torneos/<slug>.json` so the polling of issue 28 refreshes it.
- **Cleared on finish** (issue 25 already clears both on finish; keep a test here).
- Add the actions to the permission helper: admin and assigned operators, only while `in_progress`.

**Who:** an agent. No migration (the columns exist since issue 13). No production step.

**Blocked by:** 25

**Status:** resolved

- [x] An assigned operator sets a 20-minute delay and the public page shows "Los partidos vienen con ~20 min de demora"
- [x] 0 or empty removes the delay; a negative or non-numeric value is refused
- [x] A notice is shown with its update time; "Borrar aviso" removes it from the public page
- [x] A notice over the length cap is refused, keeping what was typed
- [x] The block is not shown, and the API refuses, in `draft` and `finished`
- [x] Finishing the tournament clears delay and notice
- [x] An operator not assigned to the tournament gets 403
- [x] Checked by hand on `astro dev` against local D1, on a phone-sized screen

**Out of scope:**

- Per-match delays.
- Notifications of any kind.

**Notes and constraints:**

- **Production database.** Agents never run remote commands against the D1 databases. Test on local D1 and the preview database.
- **Public text.** The notice is user text shown on a public page: render it as text, never as HTML.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments

- 2026-12-17 — Resolved (PR #62, merge ea979e4).
  - **Placement changed by the owner:** a status row on the tournament screen ("Demora: 20 min · Aviso: … ›" / "Sin demora ni aviso ›"), shown only while in progress to the admin and assigned operators, opens `/admin/torneos/<slug>/demora`. Not in Configuración, because Configuración is admin-only and this is a live operator action.
  - **Public look:** the notice is plain text with a small "Actualizado HH:MM" line under it, like the Sheets-era `estado` sheet (`demora_minutos`, `mensaje_importante`, `actualizado_en`, all ported). A notice without a delay is shown.
  - **Input:** minutes accept digits only (`inputmode="numeric"`, `pattern`, a script stripping non-digits; server validation 0–600, empty or 0 → NULL). Notice cap 200 characters.
  - **Known limits:** assignment is not re-checked inside the write (same as other operator writes); two operators saving at once is last-write-wins; the public page and JSON are cached 10 s.
  - **Tests:** the `demora.astro` page is pinned by source checks, because Vitest 3 cannot render Astro 7 pages.
  - **Checked by the owner** on the Worker Preview.
  - **Follow-up:** issue 31 (richer tournament information, B2).
