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

**Status:** resolved

- [x] The admin loads 12-8 12-10 and the match shows the result; a third set is not asked for
- [x] After 12-8 8-12 the third set appears and is required; 7-5 is accepted
- [x] A set that does not end at its target (11-9), a tie, a third set after a 2-0, or a missing deciding set is refused with a plain message, and nothing is written
- [x] An incomplete result sent straight to the API is refused
- [x] A tournament with a non-default scoring validates against its own targets
- [x] 12-0 12-0 is accepted and counts as played; the note is saved with it
- [x] Two users open the same match; the second save shows the first one's result and the message, and overwrites nothing
- [x] Clearing a result returns the match to scheduled and keeps the match
- [x] After saving, the matches page opens with the same filters, at the next match without a result
- [x] With the filters Día = Sábado and Estado = Sin resultado, ten results in a row never leave that filtered list
- [x] `updated_by` holds the user who saved
- [x] Re-check that "has results" (`matches.sets IS NOT NULL`, used by the issue 21 scoring lock in `createD1TournamentAdminRepository` and `TournamentFacts.hasResults`) still matches how results are stored and cleared here; update both if a cleared or partial result is stored differently
- [x] Checked by hand on `astro dev` against local D1, on a phone-sized screen, including loading ten results in a row (checked by the owner on a phone on the Worker Preview instead)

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

## Comments

- 2026-12-15 (owner, after the card and filter redesign of PRs #56 and #57): these decisions **supersede the "Entry point" and "Many results in a row" bullets** above (spec, "Results (v1)" and "Loading many results").
  - **Entry point:** there is no "Cargar resultado" button. The whole card is the one link, to the match's result screen, `/admin/torneos/<slug>/partidos/<id>/resultado`, carrying the list's filters. That screen has the result form (one line per set with both pair names, large `inputmode="numeric"` inputs, the note, "Guardar", and "Borrar resultado" with a no-JavaScript confirmation when there is a result), then "Editar fecha, parejas o nota" to the edit page. A match with an empty side shows only "Faltan las parejas" and that link. Admin only in `draft` and `in_progress` (`enter-result`); a finished tournament's cards are not links.
  - **With JavaScript,** the card opens the same screen in a native `<dialog>` over the list; Back closes it; the browser runs the same checks first; the save goes by `fetch` with "Guardando…", no optimistic update, and the server's new card, day chip and "Falta resultado (N)" replace the list's; then the next match without a result in the filtered list gets the focus, or the success notice shows at the top. A refusal keeps the dialog open with the message and what was typed.
  - **Many results in a row:** the old "Estado = Sin resultado" is the "Falta resultado" toggle (`falta=si`). A save keeps every filter (a result never moves a match), so with the toggle on the saved match leaves the list and the next one comes first; ten in a row never leave the filtered list. Without JavaScript the save redirects to the same filtered list at `#partido-<next>`, or to the top with "No quedan partidos sin resultado en esta lista." "Cancelar" (or closing the dialog) returns to the same list.
- 2026-12-15 (agent, branch `feat/d1-result-entry`): implemented. The open item is the check by hand on a phone (the last box).
  - **Domain:** `src/domain/result-entry.ts` (pure, shipped to the browser too): `checkResult` ties each problem to its set; `visibleSets` (the sets needed until a winner is possible, for any `bestOf` up to 5); `nextPendingId`. The rules stay in `parse-sets.ts`, now exporting `isFinishedSet`, `setsProblem` and `setsToWinOf`, which `parseSets` itself uses, and `checkResult` runs `parseSets` as the final word.
  - **Data:** `MatchAdminRepository.get` (one match with side, category and stage names, one row), `saveResult` and `clearResult`: each one conditional `UPDATE` with the issue 23 `guard` (version, `updated_at`, number), bumping `version` and setting `updated_by` and `updated_at` with the same millisecond `now`. `saveResult` also needs both sides. Clearing writes `sets = NULL`, so "has results" (`sets IS NOT NULL`, the scoring lock and `TournamentFacts.hasResults`) needs no change: a result is never stored as `[]`.
  - **Reads:** the list page reads as before. The result screen reads the tournament and the one match; a save or clear that lands also reads the tournament's matches once (the next match and, for the dialog, the chip and toggle). A refused write reads the match again.
- 2026-12-15 (agent, review of PR #58): fixes from three reviews, on the same branch.
  - **Idempotent retries (server, both paths):** a save whose stored sets and note already equal the posted ones is a success even when its guard fails or the store refuses it; a clear of a match with no result is "cleared". The conflict and clear-refusal messages now say the change may have been "otro intento tuyo".
  - **Dialog:** time limits (10 s load, 15 s save) with an `AbortController`; the whole send is wrapped so the form always comes back; failure messages by cause (expired session with a sign-in link, the refusal page's own message, our problem, the connection, a wait that ran out); late answers are ignored by a per-opening session counter; a second close before Back lands is ignored; the saved fragment's end marker (`data-fragment-end`); the list's empty state (`EmptyFilters.astro`, also drawn from a `<template>`) and the success notice on the dialog path; `CSS.escape` in selectors.
  - **Data:** the save's `UPDATE` pins the tournament's scoring; `facts` (no joins) replaces the full list read after a write, plus `get` for the dialog's card; corrupt stored sets read as no result with a log line; result-write logs carry tournament, match and error code.
  - **Tests:** the dialog's DOM test is order-independent (it asserts on `history.state`, and each test starts on a fresh base and list entry); verified with `--sequence.shuffle` on several seeds. `result-dialog-hooks.test.ts` checks every `data-` hook the DOM test and the dialog script use against the `.astro` sources.
- 2026-12-15 (owner feedback after phone testing): the result form is a scoreboard, from the canvas prototype "R1 · Tablero". This supersedes "one line per set with both pair names" above.
  - **Layout:** one row per pair, with each player on their own line. One column per set, headed "Set N" and the set's target ("a 12", "a 7"). The note is always visible, with no example text, and "Guardar" is full width. There is no "Cancelar".
  - **Which sets can be typed in:** with JavaScript, set 2 is enabled after a valid set 1, and set 3 only at one set each. A disabled set that still holds games shows "no se va a guardar". Only the scoreboard scrolls sideways; the names stay fixed.
  - **Focus:** it goes A1, B1, A2, B2… and moves on only from a field that was empty, once its value can't grow. A lone "1" waits in a set to 12. A correction never moves on. When there is a winner, the keyboard closes.
  - **Values over the target:** they are refused while typing, with "El máximo en este set es N."
- **2026-12-15, resolved:** the owner checked the scoreboard on a phone on the Worker Preview and approved it. Merged as PR #58 (ec6bbda).
