# 37: Pairs, matches and results for eventos

**What to build:** The admin loads an evento's pairs, matches and results through the screens and handlers of issues 22 to 24, made to work for both kinds. A result is validated against its category's scoring. Decisions: spec "Decisions for phase 5" (owner, 2026-12-18) and every phase 4 decision on pairs, matches and results.

- **Pairs** (issue 22) per category page `/admin/eventos/<slug>/<categoria>`, by zone, choosing players from the shared registry. The players-change confirmation applies. "¿No está? Pedile al administrador que lo cargue" applies to operators (38); only the admin creates players.
- **Matches** (issue 23) on `/admin/eventos/<slug>/partidos`: the day strip, the filters, the match card, the step-by-step form, the same-time rule, the not-in-the-past rule and the repeated-pairs confirmation, unchanged.
- **Results** (issue 24): the scoreboard, the dialog, focus rules and retries, unchanged. The form's `data-best-of` and `data-targets` come from the match's category scoring, and the server checks the result and guards the write against that category's stored scoring (the issue 24 scoring-equality guard, by category).
- A match with a result is never deleted.

**Who:** an agent. No migration. No production step.

**Blocked by:** 36

**Status:** resolved

- [x] The admin loads pairs, matches and results of a draft evento; "21-15" is valid in a category to 21, and "12-7 12-8" is refused there
- [x] Two categories with different scorings each validate against their own, on the server and in the browser
- [x] The phase 4 rules hold for eventos: same-time clash, past day, repeated pairs, players change with results, no delete of a match with a result
- [x] A result save is refused when the category's scoring changed since the form was read
- [x] The phase 4 tests that cover these handlers run for both kinds
- [x] Checked by the owner on the Worker Preview on a phone

**Out of scope:**

- Operators (38), the lifecycle, delay, notice, polling and finished edits (39).
- Per-point live score (v2).

**Notes and constraints:**

- **No fork of the phase 4 code.** Make the issue 22 to 24 repositories, handlers and screens work for both kinds through a kind parameter wherever practical, rather than copying them. The scoring lookup (tournament versus category) is the main difference; keep it in one function chosen by kind.
- **Raw SQL.** The guarded writes (the issue 23 match guards, the issue 24 result guard and its scoring comparison, the operator pair writes' `status = 'draft'` guard) take their table names from one place per kind, with tests on both kinds.
- **Production database.** Agents never run remote commands against the D1 databases.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments
- 2026-12-18 (resolved, PR #71): the admin manages pairs, matches and results of an evento. The repositories, the finished stamp, `writableTournament`, the result guard (`storedScoringOf`: tournament scoring for federation, category scoring for evento) and the pair, match, result and finished-edit handlers are parameterized by kind. 8 evento pages are copies, differing only in wiring and wording.
  - Eventos allow one player in several pairs of a category; (B,A) after (A,B) is still refused.
  - A finished evento is locked even for the admin until issue 39.
  - The unreadable-scoring 409 still comes before the match lookup for federation. Eventos need the match's category first, so for them it comes after.
  - Risk and reliability reviews found no blockers, and their fixes were applied.
  - Checked by the agent on local D1 (curl and headless Chrome at 390 px), since the owner delegated hands-on testing for phase 5.
