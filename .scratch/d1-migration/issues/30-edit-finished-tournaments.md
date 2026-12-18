# 30: Edit finished tournaments

**What to build:** The admin corrects a finished tournament (pairs, matches, results) through the phase 4 screens, without reopening it. Each save re-runs the finish checks and is refused if they would fail. Replaces the hand corrections in D1 noted in the spec's "Out of scope for the legacy tournaments tramo". Decisions: spec "Decisions for the live federation tournament" and the ADR ("edit a finished tournament" is the admin's); placed after phase 4 and before cutover (owner, 2026-12-11).

- **Admin only.** Operators never see finished tournaments (issue 26). The tournament stays `finished`.
- **Reuse the screens** of issues 22 to 24 for a finished tournament: edit pairs, edit matches (date, time, sides), correct results. A match with a result is still never deleted.
- **Every save re-runs the finish checks** (`findFinishProblems` in `src/domain/tournament-finish.ts`) on the tournament as it would be after the change. If they fail, refuse the save, list the problems, and write nothing.
- **Stats need no recompute:** player profiles, annual tables and stats are aggregated in SQL per request, so they show the correction on the next read.
- The scoring of a finished tournament cannot be changed (it would wipe results).

**Who:** an agent. No migration. No production step.

**Blocked by:** phase 4 complete (issues 20 to 29 and the dress rehearsal)

**Status:** resolved

- [x] The admin corrects a result of a finished tournament and the public page, the player profiles and the annual tables show it on the next load
- [x] A save that would leave a match without a result or a category without a final is refused with the problems listed, and nothing is written
- [x] Clearing a result of a finished tournament is refused (it would fail the finish checks)
- [x] The scoring of a finished tournament cannot be changed
- [x] An operator gets 403 on every finished-tournament page and endpoint
- [x] The tournament stays `finished` after every edit
- [x] Checked by hand on `astro dev` against local D1, on a phone-sized screen

**Out of scope:**

- Reopening a finished tournament (moving it back to `in_progress` or `draft`).
- Storing or recomputing stats aggregates.

**Notes and constraints:**

- **Production database.** Agents never run remote commands against the D1 databases. Test on local D1 and the preview database.
- **Atomicity.** The check and the write must not race: check against the state read in the same request and write conditionally (`version`), since D1 has no interactive transactions.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.
- 2026-12-18 (agent, as built):
  - **Policy** in `src/server/access/permissions.ts`: for the admin, the finished lock is lifted on add/edit pair, edit/delete match and enter result. A new match (`finishedNoNewMatch`), clearing a result (`finishedKeepsResult`) and the settings (`finishedSettings`: name, club, scoring, operators) stay refused. An operator gets 403, as for an unassigned tournament.
  - **Check** in `src/domain/finished-tournament.ts` (`finishedChangeProblems`: applies the change, runs `finishProblems`), called through `src/server/admin/finished-edit.ts` by the existing pair, match and result handlers. A refusal answers 409 with the problems in plain Spanish and writes nothing.
  - **Race:** the tournaments table has no `version`, so the store computes a stamp in SQL (match count, version sum, latest `updated_at`, each pair's category). The write carries the stamp read in the same request and lands only while the tournament is finished and the stamp is unchanged. No migration.
  - A match with a result in a finished tournament may get other sides and a past date. Its result stays as stored.
  - Checked with curl on `astro dev` against local D1 (no browser): a corrected result landed and the player profiles showed it; clearing a result and moving the only final were refused with their problems; scoring and a new match answered 409. Not checked by hand: the phone layout, the annual tables (the seeded players did not show there) and an operator's 403 (covered by tests).
- 2026-12-18 (agent, review fixes on PR #65):
  - **Sides of a match with a result** (owner decision, 2026-12-18). The same two pairs on the other sides write the stored sets inverted in the same update, so the winner stays, and the list says so. Another pair first shows "Con este cambio, el partido lo gana <pareja>." and writes only with the posted `confirmarParejas` matching the new sides.
  - **A result stays where it was played.** A match with a result keeps its category, stage and zone. A pair keeps its category while it plays matches, and its zone while one of its group matches has a result. The pair zone rule is checked in the domain, in the form (`zoneUsedByResults`) and in the SQL update, in any status. A store refusal names the real reason.
  - `finishProblems` now also refuses a category with more than one final (`two-finals`).
  - Stored sets that cannot be read are named as their own problem ("No se puede leer el resultado guardado…"). They still block a correction until that match gets a result again.
  - `matches.create` never writes to a finished tournament, even with a stamp.
- 2026-12-18 (resolved, PR #65, merge 5b69500): the admin corrects pairs, matches and results of a finished tournament through the existing screens. The tournament stays `finished`. Every save re-runs the finish checks on the state after the change (`finishedChangeProblems`), and writes are guarded in SQL by a computed stamp: match count, sum of versions, latest `updated_at`, and each pair's category. An operator gets 403 everywhere.
  - **Owner decision on a match with a result:** a pure A/B swap inverts the stored sets in the same write, so the winner doesn't change. Replacing a pair needs an explicit confirmation that names the new winner.
  - **Also added:** a pair's zone is locked while one of its group matches has a result (in every status). A match with a result keeps its category, stage and zone. `finishProblems` now reports `two-finals`. Unreadable stored sets are their own named problem.
  - **Checked:** an end-to-end local D1 test shows a correction on the public tournament, both profiles and `annualFigures`. The owner approved it.
