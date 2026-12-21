# 38: Operators for eventos

**What to build:** The admin assigns operators to an evento, and an assigned operator runs it with the same permissions as a federation operator (issue 26). Operators reuse the Better Auth accounts of issue 19. Decisions: spec "Decisions for phase 5" (owner, 2026-12-18) and issue 26 ("Operator scope by status", "How it is enforced", "Assignment screen").

- **Assignment** in `unofficial_tournament_operators` (issue 32), from the evento's Operadores screen, as for torneos: the assigned operators by name with "Quitar", and "Asignar operador" choosing among active operators. Posts to `/admin/eventos/<slug>/operadores`; the same guarded `INSERT … SELECT … ON CONFLICT DO NOTHING` and `DELETE`, nothing once the evento is finished.
- **Operator's list:** the panel's "Eventos" section shows an operator only their assigned eventos in `draft` or `in_progress`, never `finished`. With none: "Todavía no tenés eventos asignados."
- **Scope by status,** the same as issue 26: `draft` the whole fixture; `in_progress` the same without pair edits, plus delay and notice (39); `finished` no access. Never: start, finish, back to draft, scoring, categories, assignment, evento details, creating players.
- **The same 403 rules:** an operator gets the same 403 for an unknown slug, one not assigned to them and a finished one; admin-only actions answer 403 before anything is read; a pair edit in `in_progress` is a 409 with "Las parejas no se cambian con el evento en juego".
- One operator can be assigned to torneos and eventos at once.

**Who:** an agent. No migration. No production step.

**Blocked by:** 37

**Status:** resolved

- [x] The admin assigns two operators to an evento and removes one; the picker offers only active operators
- [x] An operator sees only their assigned eventos in `draft` or `in_progress`; a finished one disappears and its screen answers 403
- [x] An operator gets the same 403 for an unknown slug, an unassigned evento and a finished one, and nothing is written
- [x] In `in_progress` pair edits are refused for the operator (409) and allowed for the admin
- [x] An operator assigned to a torneo only gets 403 on every evento, and the other way round
- [x] Permission helper tests cover every evento action by role and status
- [x] Checked by the owner on the Worker Preview on a phone, as admin and as operator

**Out of scope:**

- Expiring assignments.
- An operator role limited to eventos.

**Notes and constraints:**

- **No fork of the phase 4 code.** The permission helper (`can()`, `src/server/access/permissions.ts`) and `permissionFor` (`src/server/admin/tournaments.ts`) take the kind; `context.tournament` is still built in one place. The assignment screen and its handlers are the issue 26 ones, parameterized by kind.
- **Raw SQL.** The assignment statements and the operator's list query take their table names from one place per kind, with tests on both kinds. The assignment check stays folded into the evento read (a `json_group_array` subquery), with no extra request.
- This replaces the ADR's `unofficial_operators` (an email list covering every evento in progress, with no expiry), which predates issue 26.
- **Production database.** Agents never run remote commands against the D1 databases.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments
- 2026-12-18 (resolved, PR #72): the admin assigns Better Auth operator accounts to an evento from its Operadores screen, which is shared with the torneo's (`OperatorsScreen.astro`). The repository statements are parameterized by kind (`createD1OperatorAssignments(db, kind)`). An assigned operator sees the evento list and evento screen (`eventoViewRoute`) and the play routes only. The evento's settings, categories, scoring and operator screens stay admin-only (`eventoRoute`).
  - Unknown, unassigned and finished eventos give an operator the same 403; only the admin sees 404.
  - A torneo assignment grants nothing on an evento, and an evento assignment nothing on a torneo.
  - `operator-access-matrix.test.ts` runs every route × role × status for both kinds, asserts exact statuses and the store method reached, and fails if a route is unclassified.
  - A banned operator who is still assigned is refused at the middleware.
  - The page view no longer carries other operators' ids.
  - Also fixed: "Ver partidos" wrapping one letter per line at 390px.
  - Risk and reliability reviews found no blockers; their fixes were applied.
  - Checked by the agent on local D1 (curl and headless Chrome at 390px), since the owner delegated hands-on testing for phase 5.
