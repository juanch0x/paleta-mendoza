# 23: Matches in a tournament

**What to build:** On the tournament screen, create matches, edit their date, time and sides (assign pairs to "a definir" sides), and delete a match only when it has no result. Decisions: spec "Decisions for the live federation tournament" (owner, 2026-12-11).

- **List:** the tournament's matches grouped by category and date, in time order, each with number, stage, zone, time, both sides ("A definir" for an empty side) and its result if any. Issue 24 adds "Cargar resultado" to each row, so keep the row layout ready for it.
- **Create** ("Agregar partido"): category, stage (from `stages`), zone (required for `grupo`), number (unique in the tournament; suggest the next free one), date and time (Mendoza local, stored as `YYYY-MM-DDTHH:MM`), side A and side B (a pair of the same category, or "A definir"), and an optional note.
- **Edit:** the same fields. A side can be filled or changed while the match has no result; with a result, both sides must stay set (the `matches_sets_need_sides` check).
- **Delete:** only a match without a result, by anyone, in any status. On a match with a result the button is shown disabled with "Ya tiene resultado" next to it (issue 20 button rule), and the handler refuses it too.
- **Validations as pure functions** in `src/domain/` (input plus current state → errors): distinct sides, both sides of the match's category, `grupo` has a zone, a real date and time, a free number. The DB checks in `src/db/schema.ts` (`matches_distinct_sides`, `matches_scheduled_at`, `matches_grupo_has_zone`, the composite foreign keys to `pairs`, `matches_tournament_number_unique`) stay as the last guard; a DB rejection is shown as a plain message.
- Every write sets `updated_by` to the user and bumps `version`, so issue 24's conflict check also covers edits made here.
- Add the match actions to the permission helper: admin in `draft` and `in_progress`. The operator rules come in 26.

**Who:** an agent. No migration. No production step.

**Blocked by:** 22

**Status:** ready-for-agent

- [ ] The admin creates a match with both sides "A definir" and later assigns a pair to each side
- [ ] A side from another category, the same pair on both sides, a `grupo` match with no zone, an impossible date (2027-02-30) or a used number is refused next to its field, keeping what was typed
- [ ] The admin changes a match's date and time and the list reorders
- [ ] A match without a result can be deleted; one with a result shows "Ya tiene resultado" next to a disabled delete, and a direct POST is refused with nothing deleted
- [ ] Every write records `updated_by` and bumps `version`
- [ ] The pure validation functions have unit tests with no database
- [ ] An operator gets 403 on these actions until 26
- [ ] Checked by hand on `astro dev` against local D1, on a phone-sized screen

**Out of scope:**

- Entering results (24).
- Generating a fixture automatically.
- Operator permissions (26).

**Notes and constraints:**

- **Production database.** Agents never run remote commands against the D1 databases. Test on local D1 and the preview database.
- **Portability.** D1 specifics stay in the repository adapter.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.
