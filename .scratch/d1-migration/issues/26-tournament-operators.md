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

**Status:** resolved

- [x] The migration creates `tournament_operators` with the composite primary key and no `expires_at`; assigning the same operator twice is a no-op or a plain refusal, never a duplicate
- [x] The admin assigns two operators to a tournament and removes one; the picker offers only active operators
- [x] An operator sees only their assigned tournaments in `draft` or `in_progress`; a finished one disappears from the list and its screen answers 403
- [x] An operator opening or posting to a tournament they are not assigned to gets 403 and nothing is written
- [x] In `draft` an assigned operator creates pairs and matches and loads results
- [x] In `in_progress` pair edits are shown disabled with the reason and refused by the API for the operator, while the admin can still edit pairs
- [x] An operator never sees "Acciones del torneo" and gets 403 on start, finish, back to draft, scoring, assignment and tournament edit endpoints
- [x] The player selector shows "¿No está? Pedile al administrador que lo cargue" and no way to create a player
- [x] Permission helper tests cover every action by role and status
- [x] Opening the tournament actions to operators and the assignment check land in the same change, the Torneos list included: no intermediate state lets an operator see or open a tournament they are not assigned to
- [x] Tournament actions still refuse when the user id is missing (`ActingUser`, issue 21); the assignment check compares that id, never a value from the request
- [x] `view-tournaments` is split into the list and one tournament; the one-tournament action reads `context.tournament` (status, results, assigned operators), built in one place (`permissionFor` in `src/server/admin/tournaments.ts`) so a new field is not added in two places
- [x] Checked by hand on `astro dev` against local D1 as admin and as operator, on a phone-sized screen

**Out of scope:**

- Expiring assignments.
- Operators of unofficial tournaments (phase 5).

**Notes and constraints:**

- **Production database.** Agents never run remote commands against the D1 databases; the owner applies remote migrations after a backup into `.wrangler/backups/`.
- **Portability.** The assignment reads go through the repository adapter; the user table is Better Auth's, referenced by id only.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments

- 2026-12-15: Implemented in [PR #60](https://github.com/juanch0x/paleta-mendoza/pull/60), which targets `feat/d1`. Waiting for the owner's migration, then review and merge.
  - `drizzle/0009_tournament_operators.sql` was generated with `pnpm db:generate` and checked by hand: one new table (composite primary key, RESTRICT foreign keys to `tournaments` and `user`, no `expires_at`) and `tournament_operators_user_id_idx`. It touches no existing rows. Applied to local D1 only.
  - Decisions the issue left open:
    - An operator gets 403 for an unknown slug too (the admin keeps 404), so draft slugs cannot be probed.
    - An operator's pair edit in `in_progress` answers 409 with "Las parejas no se cambian con el torneo en juego" (the button rule's "not now"), not 403. On the category page the pair links are not shown, "Agregar pareja" is disabled and the reason shows once at the top.
    - The operator's pair writes carry a `status = 'draft'` SQL guard, so a write that races the admin's "Iniciar" is refused.
    - The assignment endpoint is `/admin/torneos/<slug>/operadores` (`operadores` is now a reserved section); assigning twice is a no-op with a notice; nothing is assigned or removed once the tournament is finished.
    - `edit-delay-and-notice` is a permission key only (scope, not finished, `in_progress`), for issue 27.
    - Accepted race: an operator removed between their request's check and its write still lands that one write (single statements, no transactions). Their next request is a 403.
  - Not done: the hand check on `astro dev` as admin and operator on a phone-sized screen.
  - Owner commands: superseded by the next entry.
- 2026-12-15: Review fixes on PR #60 (risk, reliability and resilience reviews; no blocker).
  - Without the tournament's facts the operator scope is now `never` (403), not `not-now`, so a caller that forgets them cannot answer a 409 that says the tournament exists.
  - A double tap or a second tab: when an assignment or removal writes nothing but the tournament, read again, already is as asked, the screen says "ya estaba asignado" or "Se quitó el operador" instead of "El torneo cambió". A foreign key refusal (the account was deleted) is its own notice, "Esa cuenta ya no existe. No se asignó.", and is logged with the slug.
  - Better Auth 1.7.30's `listUsers` returns at most 100 users without a limit (`defaultFindManyLimit` in `@better-auth/core`'s adapter factory). The operator list now reads pages of 100 sorted by `id`, so an operator past the cap is never "no disponible".
  - New tests: the write endpoint matrix (role by status, unknown slug), `parseOperatorIds`, the accepted race, the double tap and the foreign key notice.
  - **Rollback.** The supported rollback is a code revert with the table left in place: the migration only adds a table and an index, and older code never reads them. Record a Time Travel bookmark before applying (below). Do not `DROP` the table by hand: its row in `d1_migrations` would stay, so a later apply would skip 0009 and the code would fail.
  - **If the code ships before the migration,** every admin tournament screen and endpoint answers 503 ("no such table") for both the admin and the operators; the public pages do not read the table. Hence the order: the preview database first (the Preview check needs it), then production, then the merge.
  - **Backups.** `wrangler d1 export` blocks every other request to the database while it runs (D1 docs, "Import and export data", Known limitations), so run the production export off-peak and never on a match day. The file name carries the time, so a second backup on the same day does not overwrite the first. `time-travel info` acts on the remote database and takes no `--remote`.
  - Owner commands (not run by the agent):
    ```sh
    # 1. Preview first: the owner's Preview check needs the table.
    mkdir -p .wrangler/backups
    npx wrangler d1 export paleta-mendoza-preview --remote --config wrangler.preview-db.jsonc --output .wrangler/backups/backup-paleta-mendoza-preview-$(date +%Y%m%d-%H%M).sql
    npx wrangler d1 time-travel info paleta-mendoza-preview --config wrangler.preview-db.jsonc   # write down the bookmark
    npx wrangler d1 migrations list paleta-mendoza-preview --remote --config wrangler.preview-db.jsonc   # expect 0009_tournament_operators pending
    npx wrangler d1 migrations apply paleta-mendoza-preview --remote --config wrangler.preview-db.jsonc
    npx wrangler d1 migrations list paleta-mendoza-preview --remote --config wrangler.preview-db.jsonc   # expect nothing pending
    npx wrangler d1 execute paleta-mendoza-preview --remote --config wrangler.preview-db.jsonc --command "SELECT name FROM sqlite_master WHERE name IN ('tournament_operators','tournament_operators_user_id_idx')"   # both names

    # 2. Production, before merging. Off-peak, never on a match day: the export blocks every other request to the database while it runs.
    npx wrangler d1 export paleta-mendoza --remote --output .wrangler/backups/backup-paleta-mendoza-$(date +%Y%m%d-%H%M).sql
    npx wrangler d1 time-travel info paleta-mendoza   # write down the bookmark
    npx wrangler d1 migrations list paleta-mendoza --remote   # expect 0009_tournament_operators pending
    npx wrangler d1 migrations apply paleta-mendoza --remote
    npx wrangler d1 migrations list paleta-mendoza --remote   # expect nothing pending
    npx wrangler d1 execute paleta-mendoza --remote --command "SELECT name FROM sqlite_master WHERE name IN ('tournament_operators','tournament_operators_user_id_idx')"   # both names
    ```

### 2026-12-16 — Resolved (PR #60, merge 5ae133f)

- Migration `0009_tournament_operators` applied to the preview and production databases on 2026-12-16, after a production backup (`.wrangler/backups/backup-paleta-mendoza-20261216-1629.sql`) and a Time Travel bookmark (`00000013-00000002-00005143-3e9982bc89d6f7e43a2e888e2ee951ce`). Both checks passed: `migrations list` shows nothing pending, and `sqlite_master` lists the table and its index.
- The owner checked it by phone on the Worker Preview, as admin and as operator, in place of the `astro dev` check.
- Until production holds real data, the agent may run remote migrations itself (owner decision, 2026-12-16). After that, only the owner runs them.
- Follow-up: the owner found the tournament screen cluttered. The redesign (T1 sections, the start button fixed at the bottom as in T2, Operadores on its own screen, and "Cerrar sesión" only on `/admin`) goes in a separate PR.
