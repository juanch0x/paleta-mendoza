# 01: Decide missing results by order, not by the clock

**What to build:** The matches list stops marking matches as missing a result because their time has passed. The rule is in `../spec.md` ("Order decides, not the clock").

- One pure function over all the matches of a tournament returns the forgotten ones. It replaces `isMissingResult` (`src/server/admin/match-row.ts:118`), which sees a single match.
- It feeds the row mark, the day chips, the "Falta resultado (N)" filter and the note after moving a match.

**Who:** an agent

**Blocked by:** none

**Status:** resolved

- [x] A match today with no result and no later result is not marked, however late it is
- [x] A match without a result is marked once a later one has a result, and when its day has passed
- [x] A match with no date is never marked; order across days and categories is by day and time
- [x] The row, day chip and filter count agree with each other, for torneos and eventos
- [x] Saving or clearing a result in the dialog refreshes every row, chip and count it changes
- [x] After a save with "Falta resultado" on, the list still goes to the next match to load

**Notes and constraints:**

- `result-dialog.ts` swaps only the saved card, its day chip, the toggle and the notice. Under this rule a save can mark or unmark other matches.
- `matchesFilter`, `hidingFilters` and `returnToMatches` receive only the saved match, and `deleteMatchPage` calls `matchesList` with one match. They need the whole tournament, or the already computed set.
- About 12 tests pin the clock (`match-row.test.ts`, `tournament-matches.test.ts`). Rewrite them for the new rule; do not delete coverage.
- No migration.
- Outcome: the rule is `forgottenMatches` in `src/domain/forgotten-matches.ts`. The dialog swaps the marks, chips and count in place, and loads the list again only when the one on screen is too old (someone else changed other matches, or the day turned over). A change by someone else that keeps whether a match has a result (its score, time or pairs) still shows only on the next load.
