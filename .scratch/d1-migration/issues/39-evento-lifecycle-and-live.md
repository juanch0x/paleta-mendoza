# 39: Evento lifecycle, delay and notice, polling, and finished edits

**What to build:** An evento goes `draft` → `in_progress` → `finished` (and back to draft) with the issue 25 rules, shows delay and notice as in issue 27, refreshes its public page as in issue 28 (without the live dot), and the admin corrects a finished evento as in issue 30. Each through the phase 4 code, made to work for both kinds. Decisions: spec "Decisions for phase 5" (owner, 2026-12-18) and the phase 4 decisions on the lifecycle, delay and notice, public polling and finished edits.

- **Lifecycle** (issue 25), admin only, each a confirmation page that posts: "Empezar evento" (needs a pair and a match; locks every category's scoring), "Terminar evento" (the finish checks, with each category's scoring: every match has a result, one final per category; clears delay and notice), "Pasar a borrador" (stops being public, keeps results and operators, clears delay and notice). **No one-in-progress rule:** starting an evento is never refused because another evento or a torneo is in progress.
- **Delay and notice** (issue 27), for the admin and assigned operators, only while `in_progress`, shown on the public evento page.
- **Polling** (issue 28): the evento page in progress re-fetches `/api/eventos/<slug>.json` every 120 seconds while visible, with the same pause, timeout, stale line, idle stop and stop on a 404. **No live dot:** the header dot stays federation only.
- **Finished edits** (issue 30), admin only: pairs, matches and results of a finished evento through the same screens; each save re-runs the finish checks on the state after the change and writes only while the stamp is unchanged. Scoring, categories and new matches stay refused; clearing a result is refused. The evento stays `finished`.

**Who:** an agent. No migration. No production step.

**Blocked by:** none

**Status:** resolved

- [x] Start, finish and back to draft work on an evento with the issue 25 rules, and each repeated POST is a no-op with the transition's notice
- [x] An evento starts while another evento and a torneo are `in_progress`
- [x] Finishing is refused with the problems listed when a match has no result or a category has no final, checked with each category's scoring
- [x] Delay and notice show on the public page while in progress and are cleared on finish and on back to draft
- [x] The public page of an evento in progress shows a result loaded in the admin within about 120 seconds; a finished one does not poll
- [x] An evento in progress never lights the header dot
- [x] The admin corrects a result of a finished evento; a save that would fail the finish checks is refused and writes nothing
- [x] The lifecycle statements and the finished-edit stamp have tests on both kinds
- [x] Checked by the owner on the Worker Preview on a phone

**Out of scope:**

- Reopening a finished evento.
- A live dot or any header signal for eventos.
- Per-point live score (v2).

**Notes and constraints:**

- **No fork of the phase 4 code.** Make the issue 25, 27, 28 and 30 code work for both kinds through a kind parameter wherever practical, rather than copying it.
- **Raw SQL guards need the most care.** The lifecycle statements (start `WHERE status = 'draft'` with the `EXISTS` checks, finish with its checks in SQL, back to draft) and the issue 30 finished-edit stamp (match count, version sum, latest `updated_at`, each pair's category) are hand-written SQL. Take the table names from one place per kind, drop the `tournaments_single_in_progress` mapping for eventos, read the scoring per category in the finish checks, and test every statement on both kinds.
- **Reads.** Several eventos and a torneo can poll at once; they all share the 5M rows a day (issue 29 measures).
- **Production database.** Agents never run remote commands against the D1 databases.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments
- 2026-12-19 (part 1 merged, PR #73): admin side done on `feat/d1`.
  - **Lifecycle:** start, finish and back to draft parameterized by kind. `createD1Lifecycle(db, kind)` uses SQL from `tournament-tables.ts`. Eventos skip the one-in-progress rule, and the finish checks read each category's scoring.
  - **Delay and notice:** editable by the admin and assigned operators while in progress, and cleared on finish and on back to draft.
  - **Finished edits:** admin-only, with the issue 30 stamp, for both kinds. Operators get "Este evento terminó. Ya no se puede editar."
  - **Hardening that also changes torneos:** the finish SQL now refuses two finals in one category, and the stamp lists pairs in id order. Both kinds share these statements, so both get the change.
  - **Reviews:** risk and reliability found no blockers; their fixes were applied.
  - **Checked by the agent** on local D1 (curl and headless Chrome at 390px), since the owner delegated hands-on testing for phase 5.
  - **Remaining (part 2), after #68 merges:** polling on `/eventos/<slug>` and showing delay and notice there. That clears the "Known limits" in PR #68. Then the owner's phone check.
- 2026-12-21 (part 2, public side): `/eventos/<slug>` and its agenda poll `/api/eventos/<slug>.json` every 120 s while in progress, through the same `TournamentFromEndpoint` + `startLivePolling` as torneos (same pause, 15 s timeout, stale line, 30-minute idle stop, stop on 404); a finished evento does not poll. The delay and notice were already in the JSON and render through `TournamentStatusNotice`; they now refresh with the poll, and the agenda now replaces its data on refresh too. No live dot: the island only asks its own endpoint (pinned in a test). A result still being played on an evento in progress reads as pending instead of "Error de carga" (a broken one is still flagged; a finished evento is unchanged). Same four statements, so the read stays at about 166 rows for Núcleo. Checked by the agent on local D1 at 390 px (poll interval shortened locally, not committed). Remaining: the owner's phone check on the Worker Preview.
- 2026-12-21 (review follow-up, PR #74): **worst-case reads.** One evento at the 120 s interval with 50 phones open for 4 hours makes about 6,000 requests, roughly 1.0M rows a day at about 166 rows each. Three eventos and a torneo live on the same day reach about 3–4M of the 5M daily rows (account-wide, shared with production). The poller now also backs off: after a failed refresh (5xx, timeout, no network) it doubles the wait up to 480 s, and it goes back to 120 s after a success. That cuts the load while D1 is struggling. Each wait also gets ±10 s of jitter, so phones do not poll in step. The poller is shared, so torneos get both changes too.
- 2026-12-21 (resolved, PR #74):
  - **Backoff and jitter in the shared poller:** after a 5xx or a timeout the next delay doubles, up to 480 s, and goes back to 120 s after a success, with ±10 s jitter on every interval. The poller is shared, so torneos get this too.
  - **Tests:** an `isPartialResult` table test across best of 1, 3 and 5, and a test that one poller survives navigation. The agenda now moves to the new day after midnight.
  - **Reviews:** reliability and resilience found no blockers, and their fixes were applied.
  - **Live check on the `feat/d1` Worker:** the finished Núcleo page, its agenda and its JSON answer 200, and the JSON carries no `status`, so the page does not poll.
  - **Phone check:** the owner delegated hands-on testing for phase 5, so in place of the phone check the agent checked an evento in progress on local D1 at 390 px. The page refreshed the result, the delay and the notice without a reload.
  - **Not yet tested:** an evento in progress on the production D1. Its first real use is the first check.
