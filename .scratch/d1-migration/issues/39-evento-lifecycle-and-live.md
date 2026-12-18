# 39: Evento lifecycle, delay and notice, polling, and finished edits

**What to build:** An evento goes `draft` → `in_progress` → `finished` (and back to draft) with the issue 25 rules, shows delay and notice as in issue 27, refreshes its public page as in issue 28 (without the live dot), and the admin corrects a finished evento as in issue 30. Each through the phase 4 code, made to work for both kinds. Decisions: spec "Decisions for phase 5" (owner, 2026-12-18) and the phase 4 decisions on the lifecycle, delay and notice, public polling and finished edits.

- **Lifecycle** (issue 25), admin only, each a confirmation page that posts: "Empezar evento" (needs a pair and a match; locks every category's scoring), "Terminar evento" (the finish checks, with each category's scoring: every match has a result, one final per category; clears delay and notice), "Pasar a borrador" (stops being public, keeps results and operators, clears delay and notice). **No one-in-progress rule:** starting an evento is never refused because another evento or a torneo is in progress.
- **Delay and notice** (issue 27), for the admin and assigned operators, only while `in_progress`, shown on the public evento page.
- **Polling** (issue 28): the evento page in progress re-fetches `/api/eventos/<slug>.json` every 120 seconds while visible, with the same pause, timeout, stale line, idle stop and stop on a 404. **No live dot:** the header dot stays federation only.
- **Finished edits** (issue 30), admin only: pairs, matches and results of a finished evento through the same screens; each save re-runs the finish checks on the state after the change and writes only while the stamp is unchanged. Scoring, categories and new matches stay refused; clearing a result is refused. The evento stays `finished`.

**Who:** an agent. No migration. No production step.

**Blocked by:** 37, 34

**Status:** ready-for-agent

- [ ] Start, finish and back to draft work on an evento with the issue 25 rules, and each repeated POST is a no-op with the transition's notice
- [ ] An evento starts while another evento and a torneo are `in_progress`
- [ ] Finishing is refused with the problems listed when a match has no result or a category has no final, checked with each category's scoring
- [ ] Delay and notice show on the public page while in progress and are cleared on finish and on back to draft
- [ ] The public page of an evento in progress shows a result loaded in the admin within about 120 seconds; a finished one does not poll
- [ ] An evento in progress never lights the header dot
- [ ] The admin corrects a result of a finished evento; a save that would fail the finish checks is refused and writes nothing
- [ ] The lifecycle statements and the finished-edit stamp have tests on both kinds
- [ ] Checked by the owner on the Worker Preview on a phone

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
