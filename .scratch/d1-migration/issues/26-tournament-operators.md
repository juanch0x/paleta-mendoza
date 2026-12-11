# 26: Assign operators to tournaments and operator permissions

**What to build:** A `tournament_operators` table, assignment from the tournament screen, and the operator's permissions by tournament status across the screens of issues 21 to 25, following the issue 20 button rule. Decisions: spec "Decisions for the live federation tournament", "Assignment" and "Operator scope by status" (owner, 2026-12-11).

- **Table** `tournament_operators(tournament_id, user_id)`: composite primary key, foreign keys to `tournaments` and `user`, no `expires_at` (access already ends through the tournament status and deactivating the user). Add it to `src/db/schema.ts` and `pnpm db:generate` a versioned migration. Never `drizzle-kit push`.
- **Assignment UI** (admin only, in "Acciones del torneo" on the tournament screen): the assigned operators by name with "Quitar", and "Asignar operador" choosing among active (not deactivated) operators not yet assigned. Many-to-many: an operator can be assigned to several tournaments and a tournament can have several operators.
- **Operator's Torneos list:** only the tournaments assigned to them in `draft` or `in_progress`, never `finished`. With none: "Todavía no tenés torneos asignados."
- **Operator permissions** in the permission helper (issue 20), checked by every page and endpoint of 21 to 25 on top of the UI:
  - Not assigned, or tournament `finished`: 403 on the tournament screen and every action.
  - `draft`: create and edit that tournament's pairs, create and edit matches, dates and times, assign pairs to "a definir" sides, load, correct and clear results, delete matches without a result.
  - `in_progress`: the same without pair edits (shown disabled with "Las parejas no se cambian con el torneo en juego"), plus delay and notice (issue 27). The admin still edits pairs as an exception.
  - Never: start, finish, back to draft, change the scoring, assign operators, create players, edit name or club. These are hidden (the "Acciones del torneo" block is not rendered for operators).
- **Deactivated operator:** cannot sign in (issue 19), so no extra check; the assignment row stays for history.

**Who:** an agent for the code. **The owner applies the migration** to the remote databases after a backup into `.wrangler/backups/`, before this issue is merged.

**Blocked by:** 25

**Status:** ready-for-agent

- [ ] The migration creates `tournament_operators` with the composite primary key and no `expires_at`; assigning the same operator twice is a no-op or a plain refusal, never a duplicate
- [ ] The admin assigns two operators to a tournament and removes one; the picker offers only active operators
- [ ] An operator sees only their assigned tournaments in `draft` or `in_progress`; a finished one disappears from the list and its screen answers 403
- [ ] An operator opening or posting to a tournament they are not assigned to gets 403 and nothing is written
- [ ] In `draft` an assigned operator creates pairs and matches and loads results
- [ ] In `in_progress` pair edits are shown disabled with the reason and refused by the API for the operator, while the admin can still edit pairs
- [ ] An operator never sees "Acciones del torneo" and gets 403 on start, finish, back to draft, scoring, assignment and tournament edit endpoints
- [ ] The player selector shows "¿No está? Pedile al administrador que lo cargue" and no way to create a player
- [ ] Permission helper tests cover every action by role and status
- [ ] Opening the tournament actions to operators and the assignment check land in the same change, the Torneos list included: no intermediate state lets an operator see or open a tournament they are not assigned to
- [ ] Tournament actions still refuse when the user id is missing (`ActingUser`, issue 21); the assignment check compares that id, never a value from the request
- [ ] `view-tournaments` is split into the list and one tournament; the one-tournament action reads `context.tournament` (status, results, assigned operators), built in one place (`permissionFor` in `src/server/admin/tournaments.ts`) so a new field is not added in two places
- [ ] Checked by hand on `astro dev` against local D1 as admin and as operator, on a phone-sized screen

**Out of scope:**

- Expiring assignments.
- Operators of unofficial tournaments (phase 5).

**Notes and constraints:**

- **Production database.** Agents never run remote commands against the D1 databases; the owner applies remote migrations after a backup into `.wrangler/backups/`.
- **Portability.** The assignment reads go through the repository adapter; the user table is Better Auth's, referenced by id only.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.
