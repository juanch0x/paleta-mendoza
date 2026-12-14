# 24: Result entry

**What to build:** Load, correct and clear a match's final result with one number input per set, with an optimistic concurrency check, and a flow for loading many results in a row (for example from a paper sheet). Decisions: spec "Decisions for the live federation tournament", "Matches are not per category", "Results (v1)" and "Loading many results" (owner, 2026-12-11).

- **Entry point:** each row of the matches page (`/admin/torneos/<slug>/partidos`, issue 23) has "Cargar resultado" (or "Corregir resultado" when it has one). A match with an empty side shows it disabled with "Faltan las parejas" next to it. The link carries the list's current filters (the query), so the form knows where to return.
- **Form** (one screen per match, mobile first, large inputs): one line per set, "Set 1: [Pareja A] __ – __ [Pareja B]", with both pair names spelled out. Sets 1 and 2 are always shown; the third set appears only when the first two are split (with JavaScript; without it, all sets are shown and an empty third set is ignored). Number inputs (`inputmode="numeric"`).
- **Validation** with the `parseSets` rules (`src/domain/parse-sets.ts`) and the tournament's scoring: a set ends exactly at its target, with no tie and no win by two; enough sets to define a winner and none after it. The API refuses incomplete sets (v1 has final results only). Errors in plain words next to the set, keeping what was typed.
- **Walkover:** no W.O. button. A walkover is entered as the maximum score (for example 12-0 12-0) and counts as played. A substitution or a walkover is explained in the match's `note`, editable on the same form.
- **Correct and clear:** a result can be corrected at any time the user may edit the match. "Borrar resultado" (with a confirmation) clears `sets` and returns the match to scheduled. A match with a result is never deleted (issue 23).
- **Concurrency:** the form carries the match's `version`. The save is a single conditional update (`WHERE id = ? AND version = ?`, bumping `version` and setting `updated_by` and `updated_at`). If no row matched, nothing is overwritten and the form shows the current result with "Alguien cargó otro resultado mientras tanto. Revisalo y guardá de nuevo si hace falta."
- **Many results in a row:** after a successful save, go back to the matches page with the same filters (the same query string), positioned at the next match without a result in that filtered list, in date and time order after the one just saved (an anchor on its row, for example `#partido-<id>`). When none is left, land at the top with the success notice. With the Estado filter on "Sin resultado", the saved match leaves the list and the next one is first. "Cancelar" also returns to the same filtered list.
- Add the result actions to the permission helper: admin in `draft` and `in_progress`. The operator rules come in 26.

**Who:** an agent. No migration (`version`, `updated_by`, `updated_at` exist since issue 13). No production step.

**Blocked by:** 23

**Status:** ready-for-agent

- [ ] The admin loads 12-8 12-10 and the match shows the result; a third set is not asked for
- [ ] After 12-8 8-12 the third set appears and is required; 7-5 is accepted
- [ ] A set that does not end at its target (11-9), a tie, a third set after a 2-0, or a missing deciding set is refused with a plain message, and nothing is written
- [ ] An incomplete result sent straight to the API is refused
- [ ] A tournament with a non-default scoring validates against its own targets
- [ ] 12-0 12-0 is accepted and counts as played; the note is saved with it
- [ ] Two users open the same match; the second save shows the first one's result and the message, and overwrites nothing
- [ ] Clearing a result returns the match to scheduled and keeps the match
- [ ] After saving, the matches page opens with the same filters, at the next match without a result
- [ ] With the filters Día = Sábado and Estado = Sin resultado, ten results in a row never leave that filtered list
- [ ] `updated_by` holds the user who saved
- [ ] Re-check that "has results" (`matches.sets IS NOT NULL`, used by the issue 21 scoring lock in `createD1TournamentAdminRepository` and `TournamentFacts.hasResults`) still matches how results are stored and cleared here; update both if a cleared or partial result is stored differently
- [ ] Checked by hand on `astro dev` against local D1, on a phone-sized screen, including loading ten results in a row

**Out of scope:**

- **Per-point live score (+1 / −1): v2.** The schema already allows partial sets and has `version`, so v2 needs no migration; do not change it here.
- A W.O. button or flag.
- Operator permissions (26).

**Notes and constraints:**

- **Production database.** Agents never run remote commands against the D1 databases. Test on local D1 and the preview database.
- **Portability.** The conditional update lives in the repository adapter; D1 has no interactive transactions, so do not rely on one.
- **Guard from issue 23.** Version alone is not enough. `matches.id` has no AUTOINCREMENT, so the id of a deleted newest match is reused by the next insert, which starts at version 1 again. Result writes (save, correct, clear) must use the same guard as the match edits. The form posts what it saw (`MatchSeen`: `seenVersion`, `seenUpdatedAt`, `seenNumber`), the statement adds `AND version = ? AND updated_at IS ? AND number = ?` (`MatchGuard`, the `guard` helper in `createD1MatchAdminRepository`), and every result write bumps `version` and sets `updated_by` and `updated_at`. After saving, return through `returnToMatches`, which already drops a filter the saved match no longer passes. With Estado = Sin resultado, 24 wants the next match without a result instead, so that case needs its own anchor choice.
- **Sides are fixed while a match has a result** (issue 23, `MATCH_MESSAGES.sidesLocked`, "Borrá el resultado primero."). Clearing the result here is what unlocks them.
- **The number is internal** (issue 23): a reused id now also gets the same number, so in the guard `updated_at` (written to the millisecond by the matches repository) is what tells a reused id apart. Result writes must set `updated_at` with the same `now` helper.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.
