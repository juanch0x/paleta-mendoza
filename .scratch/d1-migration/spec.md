# D1 migration

## Goal

Replace the Google Sheets tournament backend with Cloudflare D1 (SQLite) and Drizzle, plus an admin and operator panel, so tournament data is entered through validated forms instead of free-text sheets. The first federation tournament on the new system is expected around March 2027, with no Sheets fallback.

## References

- Decision record: [`docs/adr/0001-replace-sheets-with-d1.md`](../../docs/adr/0001-replace-sheets-with-d1.md)
- Domain terms and naming rule: [`GLOSSARY.md`](../../GLOSSARY.md)
- Data model diagram (ERD): https://claude.ai/artifact/HYV5QUkt16qUSHw2yzN9ZC

## Hosting

`@astrojs/cloudflare` (Astro 6 and later) no longer supports Cloudflare Pages, so the new system runs on Cloudflare Workers with static assets.

- A **new Worker** builds and deploys the `feat/d1` branch, with per-branch preview builds.
- The existing **Pages project keeps serving `main`** (production) and is not touched during this work.
- Cost and limits are the same on both: static assets are free and unlimited, and Pages Functions already count against the Workers request quota.
- **Cutover:** merge `feat/d1` into `main`, switch the Worker's production branch to `main`, move the custom domain `paletamendoza.com.ar` from Pages to the Worker, and disconnect Pages from the repo. Do it on a day with no tournament, since moving the domain can cause a brief interruption.

## Branch strategy

- `feat/d1` is a long-lived feature branch. Each issue below is a small PR that targets `feat/d1`, not `main`.
- Merge `main` into `feat/d1` regularly (at least weekly, and after each PR) so conflicts stay small.
- Nothing reaches production until cutover.

## Roadmap

Each phase ends with the old source and the D1 source producing the same output (a parity test).

1. **Clubs**: Worker setup, D1 and Drizzle, the `clubs` table, the admin login (planned as Cloudflare Access; shipped as interim Basic Auth, replaced by Better Auth in issue 18), and the first admin screen. Broken into issues below.
2. **Players**: `categories`, `players`, `player_categories`, `player_positions`; import the player JSON files (merge `erik-castro` into `eric-castro` first), move the player pages to on-demand rendering, delete the JSON files, and add the players admin. Broken into issues below.
3. **Legacy tournaments**: `stages`, `tournaments`, `pairs`, `matches`; import the archived tournaments as `finished`, move the tournament pages and stats to D1 on demand, and delete the archive JSON. Broken into issues below.
4. **Live federation tournament**: one `/admin` panel for the admin and assigned operators, tournaments, pairs and matches in the admin, final results per set, the tournament lifecycle (`draft` → `in_progress` → `finished`, and back to draft), `tournament_operators`, delay and notice, public polling, and the header live dot derived from `in_progress`. Per-point live score is v2. Broken into issues below (20 to 29; 30 follows the phase).
   - Before it, **accounts and login** (issues 18 and 19): Better Auth, the admin login and operator accounts. Issue 26 then assigns operators to tournaments (many-to-many, from the tournament side).
5. **Unofficial tournaments (Eventos)**, in two stages. Stage 1 migrates what exists: the `unofficial_*` tables and `unofficial_tournament_operators`, the Núcleo GYE import, the evento pages on D1, the `/eventos` index and one fixed "Eventos" menu link. Stage 2 runs live eventos through the phase 4 code, made to work for both kinds: the evento and its categories, pairs, matches and results, operators, and the lifecycle with delay, notice, polling and finished edits. Broken into issues below (32 to 39).
6. **Sheets code removal**: delete `csv.ts`, the `sheet` source and `freeze` once everything is imported and passes parity.

**Cutover** (`feat/d1` into `main`, and the domain move) happens only after phase 6, when no Sheets dependency remains (owner, 2026-12-18).

## Issues for the clubs tramo

1. [01 Cloudflare adapter and Worker config](issues/01-cloudflare-adapter-and-worker.md)
2. [02 Cloudflare setup: Worker and D1 databases](issues/02-cloudflare-worker-and-d1-setup.md)
3. [03 D1, Drizzle and the clubs table](issues/03-d1-drizzle-clubs-table.md)
4. [04 Cloudflare Access and admins](issues/04-access-and-admins.md)
5. [05 Clubs admin screen](issues/05-clubs-admin-screen.md)

## Issues for the players tramo

6. [06 Categories table](issues/06-categories-table.md)
7. [07 Derived promotions and official-only annual tables](issues/07-derived-promotions-and-official-annual-tables.md)
8. [08 Players tables and import from JSON](issues/08-players-tables-and-import.md)
9. [09 Public player pages read D1 on demand](issues/09-public-player-pages-on-d1.md)
10. [10 Delete the player JSON files](issues/10-delete-player-json.md)
11. [11 Players admin screen](issues/11-players-admin-screen.md)
12. [12 Category history and positions in the players admin](issues/12-player-categories-and-positions-admin.md)

Order: 06 → 07 → 08, then 09 → 10 and 11 → 12 in parallel. 11 also needs PR #33 (shared `slugify`).

## Out of scope for the players tramo

- A categories admin screen. Categories are inserted by a migration at a year boundary (issue 06).
- The CLI that loads players from WhatsApp messages. It reuses the pure validations of issues 11 and 12 and comes later.
- Player aliases: dropped for now (issue 08 lists them for reference).
- Deleting players. Players are never deleted.
- Showing a player's club on the public profile, and moving the public clubs pages to D1.
- Tournaments, pairs and matches in D1. Archives keep being read from JSON until the legacy tournaments phase.

## Decisions for the players tramo

- **Duplicate names are refused for now** (2026-12-04). A player whose name gives an existing slug is rejected; the owner disambiguates the name by hand if a real homonym appears. Allowing homonyms later (confirmation + `-2` suffix) needs no schema change. Any future name-based import, such as the WhatsApp CLI, must still stop and ask when a name is ambiguous, and never pick a player silently.
- **Category history and position rows can be deleted.** This is an exception to the rule that only matches can be deleted: these rows are leaves that nothing references, and a row added by mistake would otherwise show a fake promotion or demotion (issue 12).
- **`freeze` is retired on `feat/d1`** when the player JSON files are deleted (issue 10).
- **Demotions in annual tables** keep today's behavior; out of scope.

## Issues for the legacy tournaments tramo

13. [13 Stages, tournaments, pairs and matches tables](issues/13-tournaments-pairs-matches-tables.md)
14. [14 Import the archived tournaments and read them from D1](issues/14-import-archived-tournaments.md)
15. [15 Tournament pages and /torneos read D1 on demand](issues/15-tournament-pages-on-d1.md)
16. [16 Player profiles, annual tables and archive diagnostics read tournaments from D1](issues/16-stats-and-profiles-read-tournaments-from-d1.md)
17. [17 Delete the archive JSON and move archive validation to the database](issues/17-delete-archive-json.md)

Order: 13 → 14, then 15 and 16 in parallel, then 17. Production steps (the 13 migration and the 14 import) are run by the owner after a backup, never by an agent, and must be done before 15 or 16 is merged, because the `feat/d1` Worker reads the production database.

## Out of scope for the legacy tournaments tramo

- The live tournament: lifecycle actions (start, finish), `tournament_operators`, the operator panel, live score, delay and notice, and the header live dot (phase 4). The columns and indexes they need (`status`, the one-`in_progress` index, `version`, `delay_minutes`, `notice`) are created in issue 13 so phase 4 needs no table rebuild.
- An admin screen for finished tournaments. The ADR gives "edit a finished tournament" to the admin; it is issue 30, after phase 4 and before cutover, reusing the phase 4 screens. Until then, a correction to a finished tournament is made by hand in D1 by the owner, after a backup (as with old category rows, issue 12).
- `/torneo`, `/torneo/agenda`, `/torneo/export` and the Sheets source of the active tournament (phases 4 and 6).
- Unofficial tournaments and Núcleo GYE (phase 5).
- Renaming the domain stage value `semi` to `semifinal` (the read model maps it until the Sheets parsing is gone, phase 6).
- Storing any stats aggregate. Stats stay computed on read unless a measurement in 15 or 16 says otherwise.

## Decisions for the legacy tournaments tramo

- **Archived tournaments are imported as `finished`** with the default federation scoring, and their display date, host club, logo and `alcance` are derived, not stored (ADR, ERD "derived archive fields").
- **Pair names are derived from the player registry** (ADR). 24 of the 109 archived pairs were typed in the Sheet without accents ("Isaias", "Hernan"), so the tournament pages show the registry spelling after the switch. The parity test lists these differences.
- **The stage `semifinal` is stored as the ADR says;** the archives and the domain say `semi`, so the import maps `semi` → `semifinal` and the read model maps it back.
- **The tournament import is one-time per database,** like the player import (issue 08).
- **Archive rules become constraints** where they can (categories and players are FKs) and stay functions where they cannot: the finish checks (complete results, a final per category), reused by phase 4, and the below-official-category diagnostic on `/admin/jugadores`.
- **No per-isolate cache of D1 tournaments;** the public cache stays `max-age=60` (issue 09), except the tournament in progress: its page and JSON use `max-age=10` (issue 25).

- **Edition on the tournament page** (owner, 2026-12-08): derived as the part of `name` before " · " (issue 14).
- **`freeze` is deleted in issue 17** (owner, 2026-12-08): it only writes archive JSON that nothing reads. `csv.ts` and the `sheet` source still wait for phase 6.
- **Stages** (owner, 2026-12-08): grupo 10, repechaje 20, cuartos 30, semifinal 40, final 50. A new stage is one `INSERT` migration.

## Issues for the accounts and login tramo

18. [18 Better Auth login for the admin, replacing Basic Auth](issues/18-better-auth-login.md)
19. [19 Operator accounts in the admin panel](issues/19-operator-accounts.md)

Order: 18 → 19. The 18 migration is applied to production by the orchestrator only with the owner's OK and after a backup, never by an agent, and before 18 is merged. `BETTER_AUTH_SECRET` and the admin account are set up by the owner in their own terminal.

## Decisions for the accounts and login tramo

Owner, 2026-12-10 (ADR "Auth" and "Accounts and roles"):

- **Better Auth with email and password** replaces Basic Auth (`ADMIN_PASSWORD`, `IdentityResolver`), which is deleted. Cloudflare Access is rejected: it couples login to Cloudflare. The auth tables live in our database through the Drizzle adapter, so they move with the data if we leave D1.
- **Sign-up is disabled.** The admin creates operators (name and email) in the panel. The system issues a one-time "set your password" link, valid for 72 hours, that the admin sends by WhatsApp. There is no email provider.
- **The account is created with a random unknown password, then the link is issued.** The admin plugin's `createUser` without a password creates no credential account to reset.
- **A forgotten password:** the admin regenerates the link, which at once replaces the password with a random one and revokes the user's sessions.
- **Passwords:** at least 8 characters, no complexity rules, a show-password toggle. Hashed with WebCrypto PBKDF2, not scrypt (CPU limit).
- **Sessions:** 30 days, sliding. Logout ends the session.
- **Operators are deactivated, never deleted** (`banUser` / `unbanUser`), to keep authorship history for 4a.
- **The owner is the only admin.** A local script, run by the owner, creates or recovers the admin and prints a one-time link. No admin in the UI, no default password on Previews.
- **Login rate limit:** 5 attempts per minute per IP, stored in D1.
- **The `admins` table is dropped** in issue 18; the admin plugin's `role` replaces it.

## Out of scope for the accounts and login tramo

- Assigning operators to tournaments (phase 4, issue 26). An operator with none sees "Todavía no tenés torneos asignados." on the Torneos list.
- Anything an operator does in a tournament (phase 4).
- Email, two-factor login, social login and self-service password reset.

## Issues for the live federation tournament (phase 4)

20. [20 One panel for admin and operator](issues/20-one-panel-for-admin-and-operator.md)
21. [21 Tournaments in the admin](issues/21-tournaments-admin.md)
22. [22 Pairs in a tournament](issues/22-pairs-admin.md)
23. [23 Matches in a tournament](issues/23-matches-admin.md)
24. [24 Result entry](issues/24-result-entry.md)
25. [25 Tournament lifecycle](issues/25-tournament-lifecycle.md)
26. [26 Assign operators to tournaments and operator permissions](issues/26-tournament-operators.md)
27. [27 Delay and notice](issues/27-delay-and-notice.md)
28. [28 Public polling and the header live dot from the database](issues/28-public-polling-and-live-dot.md)
29. [29 Measure rows read by the tournament endpoint](issues/29-measure-tournament-endpoint-reads.md)
30. [30 Edit finished tournaments](issues/30-edit-finished-tournaments.md) (after phase 4, before cutover)

Order: 20 → 21 → 22 → 23 → 24 → 25, then 26, 27 and 28 in parallel, then 29 after 28. 30 starts when the phase is complete. The phase closes with a **dress rehearsal**: the real operator replays an archived tournament through these screens on the preview database (ADR "Rollout"). It is not an issue. New matches cannot be dated in the past (issue 23), so the rehearsal loads the archived fixture on future dates.

Every issue: agents never run remote commands against the D1 databases; the owner applies remote migrations after a backup into `.wrangler/backups/`. Free tier first, and D1 specifics stay in adapters so the data layer stays portable. PRs target `feat/d1`, and their bodies start with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Decisions for the live federation tournament

Owner, 2026-12-11:

- **One panel.** Operators use the same `/admin` panel as the admin; there is no separate operator UI, and `/operador` redirects to `/admin`. The menu depends on the role: an operator sees only "Torneos", listing only the tournaments assigned to them in `draft` or `in_progress` (never `finished`). Clubes, Jugadores and Operadores are hidden for operators and blocked on the server. Every page and endpoint re-checks permission: hiding is not security.
- **Button rule.** An action the role can never do is hidden. An action the role can do but that does not apply right now depends on how far the limit reaches. A limit on the whole tournament (it finished) is one notice at the top ("Este torneo terminó. Por ahora no se puede editar."), and no row shows an "Editar". A limit on one row only (the scoring of a tournament in progress, or one with results) shows that row's "Editar" disabled (greyed, not a link) with the reason in small text under the row. Editable facts are rows (label, value, and a pencil plus the word "Editar" on the right, at least 44px to tap), drawn by `src/components/admin/EditableRow.astro` and decided by `rowEdit` in `src/server/admin/editable-row.ts`; the pairs and matches screens reuse both. Admin-only actions sit in their own block, "Acciones del torneo", so hiding it leaves no hole in the layout.
- **Assignment.** A new table `tournament_operators(tournament_id, user_id)`, composite primary key, no `expires_at`: access already ends through the tournament status and through deactivating the user. Many-to-many. The admin assigns and removes operators on the tournament screen, choosing among active operators.
- **Operator scope by status.**
  - `draft`: the whole fixture of an assigned tournament: create and edit that tournament's pairs, create and edit matches, dates and times, assign pairs to "a definir" sides, load results, delete matches without a result.
  - `in_progress`: the same without pair edits (the admin may, as an exception), plus delay and notice.
  - `finished`: no access.
  - Never: start, finish, back to draft, change scoring, assign operators, create players. Only the owner creates players (an approval flow may come later); the player selector says "¿No está? Pedile al administrador que lo cargue".
  - **How it is enforced** (issue 26). The permission helper (`can()`, `src/server/access/permissions.ts`) splits `view-tournaments` into `view-tournament-list` (any panel user; an operator's list is filtered by the repository) and `view-tournament` (one tournament: the admin always; an operator only when their id is in `context.tournament.operatorIds` and the tournament is not `finished`). Every tournament action runs that scope check first; `context.tournament` (status, results, assigned operators) is built only in `permissionFor` (`src/server/admin/tournaments.ts`). An operator gets the same 403 for a slug that does not exist, one not assigned to them and a finished one, so draft slugs cannot be probed; the admin still gets 404 for an unknown slug. Admin-only actions (tournament details, scoring, lifecycle, assignment) answer 403 to an operator before anything is read. An operator's pair edit in `in_progress` is a limit "right now", not "never": the pair links are not shown, "Agregar pareja" is disabled, one notice at the top says "Las parejas no se cambian con el torneo en juego", and a direct GET or POST answers 409 with that reason and writes nothing. The operator's pair writes also carry an SQL guard (`status = 'draft'`), so a write racing the admin's "Iniciar" is refused. `edit-delay-and-notice` exists as a permission key (scope, not finished, only `in_progress`) for issue 27.
  - **Assignment screen** (issue 26). Admin only, a sub-block of "Acciones del torneo" (`#operadores`): the assigned operators by name (a deactivated one says "Desactivado: no puede ingresar."), each with "Quitar", then "Asignar operador" with a select of active operators not yet assigned. Both post to `/admin/torneos/<slug>/operadores` (`accion=asignar|quitar`, `operador=<user id>`) and come back to the screen with a notice. An assignment is one guarded `INSERT … SELECT … ON CONFLICT DO NOTHING` (a duplicate is a no-op, never a second row; a finished tournament is refused), a removal one guarded `DELETE`; nothing is assigned or removed once the tournament is finished. The operator's next request after a removal is a 403, since every request re-reads the assignment.
  - **Read cost** (issue 26). The assignment check is folded into the tournament read every page already makes: a `json_group_array` subquery over the `tournament_operators` primary key, no extra request. An operator's list is one query through `tournament_operators_user_id_idx`. The operator directory (Better Auth) is read only on the admin's tournament screen and on assignment, page by page (100 users per call, sorted by `id`): without a limit Better Auth 1.7.30 stops at 100 users.
  - **Deactivated, never deleted** (issue 26, conscious choices). `tournament_operators.user_id` is a RESTRICT foreign key, so a user with assignments cannot be hard-deleted; that matches how operators are handled (issue 19: they are banned, never deleted). Banning an operator keeps their assignments, and they cannot sign in meanwhile; reactivating them gives back the same assignments, for the tournaments still in `draft` or `in_progress`. The admin removes an assignment with "Quitar" when that is not wanted.
  - **Rollout and rollback** (issue 26). The migration only adds a table and an index. The code needs it: deployed without it, every admin tournament screen and endpoint answers 503 ("no such table"), for the admin and the operators alike; public pages do not read it. So the order is the preview database, then production, then the merge. The supported rollback is a code revert with the table left in place (older code ignores it); a Time Travel bookmark is taken before applying, as the data fallback. The table is never dropped by hand: its `d1_migrations` row would stay, and a later apply would skip it.
- **The admin can do everything,** in any tournament, through the same screens.
- **A match with a result is never deleted,** by anyone, in any state. Its result can be corrected or cleared; clearing returns it to scheduled.
- **Changing the players of a pair with results** (owner, 2026-12-11) is allowed for every role that may edit pairs, after an explicit confirmation and without JavaScript. When a save would put different players in a pair that has at least one match with a result (`sets` set), nothing is written. The form comes back with the typed values, a warning ("Esta pareja ya jugó 3 partidos con resultado. Esos resultados van a quedar a nombre de los jugadores nuevos."), "Sí, cambiar los jugadores", which resubmits with the confirmed count, and "Cancelar". The write re-checks that count: if it changed in between (a result was loaded), the warning comes back with the new count. Edits to the zone or category only, and the same two players in the other order, need no confirmation.
- **Results (v1): final results only.** Per-set number inputs, the third set shown only when needed, validated with the `parse-sets` rules and the tournament's scoring; the API refuses incomplete sets. No W.O. button: a walkover is entered as the maximum score (for example 12-0 12-0) and counts as played; substitutions go in `note`. `matches.version` gives optimistic concurrency: on a conflict the screen shows the current result with a message and overwrites nothing. `updated_by` records the user.
  - **The result screen** (owner, 2026-12-15, after the card redesign; supersedes issue 24's "Entry point"). Each match card is one link to `/admin/torneos/<slug>/partidos/<id>/resultado`, with the list's filters; there is no separate "Cargar resultado" button. At the top, a compact header as on the card: "Vie 18 dic · 05:00" with the category and stage badges. Then the result form as a **scoreboard** (owner, 2026-12-15, prototype "R1 · Tablero"): one row per pair, its players one per line in the card's sans font, written once; one column per set, its header naming the set and, on a small second line, its target from the scoring ("Set 1" over "a 12", "Set 3" over "a 7"; owner, 2026-12-15, after trying it on a phone: this replaced a scoring line under the scoreboard), with a ~52px `inputmode="numeric"` input per side; each set's winner shows bold, as on the card. When the columns do not fit (large text, best of 5) only the scoreboard scrolls sideways, with the names column sticky. Each input's label names its pair, set and target ("…, set 3 (a 7)"). Under the scoreboard, once: the errors, each naming its set. Then the note, always visible: "Nota (opcional)" and one line, with no help text (owner, 2026-12-15: it crowded the phone). Then a full-width "Guardar" (no "Cancelar": the dialog's "Cerrar" and the page's back link do that), and "Borrar resultado" while there is a result, with a no-JavaScript confirmation (a second step that writes nothing until "Sí, borrar el resultado"). Below the form, a small "Editar fecha, parejas o nota" link to the edit page. A match with an empty side has no form: only "Faltan las parejas" and that link. Sets: every set's column always shows. With JavaScript only the sets that make sense take games (`enabledSets`): the next one only while every set before it is a finished set of its target and nobody has won (best of 3: set 2 once set 1 is valid, set 3 only at one set each; `bestOf` up to 5); the others are dimmed and disabled, so they are not posted, and each is described for screen readers by why ("Se habilita al terminar el set 1", "Solo si quedan 1 a 1"). A disabled set's games are kept, never cleared (set 1 is briefly unfinished while typing over "12"); while a disabled set still holds games, one polite line under the scoreboard says it will not be saved ("El set 3 no se va a guardar.", "Los sets 2 y 3 no se van a guardar.") and goes away once it no longer applies. With JavaScript no side can go over its set's target (`gamesFit`; `isFinishedSet` requires the winner to reach the target exactly, so nothing above it is ever valid): a keystroke or paste that would ("13" in a set to 12, "8" in a set to 7) is undone, the field keeps its previous value (the last one that fit, also after autofill or dictation) with the caret where it was, nothing else happens (no advance, no closing the keyboard), and a polite line under the scoreboard says why, with that set's target ("El máximo en este set es 12."), until the next accepted value or about four seconds. While an Android keyboard composes (some send digits that way even on a numeric field), the check waits for `compositionend`, so the value is never changed mid-composition. Without JavaScript every input is enabled, nothing is blocked, empty sets at the end are ignored and the server checks.
  - **Focus on the scoreboard** (owner, 2026-12-15; JavaScript only, `result-form.ts`). The DOM order is A1, B1, A2, B2, A3, B3 (each set's column holds side A's input then side B's), so Tab and Android's "Next" follow it. Focus moves on by itself, to the first empty enabled field in that order (B1 typed before A1 goes back to A1), only when the field was empty when entered and its value is complete (`gamesComplete`: it cannot grow into another score of that set's target, so "0", "2"–"9" and two digits move on in a set to 12, and a lone "1" waits for 10, 11 or 12); correcting a filled field never moves it. Focusing a field selects its content, so typing replaces it. The inputs carry `enterkeyhint="next"`, and the last one that takes games `"done"`; Enter goes to the next field, or on the last one closes the keyboard (iOS's numeric pad has no Enter; its ↑↓ arrows do the same). Closing the keyboard on the last field's Enter instead of submitting is deliberate (owner, for the mobile "done" key): a hardware keyboard reaches "Guardar" with Tab. Once the result has a winner with valid sets and the field just typed is complete, the keyboard closes, so "Guardar" shows. Every rule comes from `src/domain/result-entry.ts` (`enabledSets`, `setWinner`, `gamesComplete`, `gamesFit`, `checkResult`), never a second copy. Admin only, in `draft` and `in_progress` (`enter-result` in the permission helper; operators come in issue 26); a finished tournament's cards are not links. The checks are one pure module (`src/domain/result-entry.ts` over the `parse-sets` rules), run by the server and, before any request, by the browser; the tournament's scoring reaches the browser as two attributes on the form (`data-best-of`, `data-targets`). Writes post `MatchSeen` and are one conditional statement each, with the issue 23 guard; clearing sets `sets` back to NULL, so "has results" stays `sets IS NOT NULL`. Reads: the screen reads the tournament and the one match; a save that lands also reads the tournament's matches once; the list page reads nothing more.
  - **With JavaScript, a dialog over the list** (owner, 2026-12-15). A tap on a card opens a native `<dialog>` that loads the result screen and keeps its panel, so there is one server-rendered markup. Back (Android or the browser) closes it (it pushes a history entry) and Astro's router does not load the list again: `Layout.astro` adds a `popstate` listener before the router's, which the dialog uses only for an entry of the list already on screen. It is scrollable and sized to `dvh` and to the visual viewport while the keyboard is open, keeping the active input in view. Saving: the browser checks first and shows errors next to the set; then `fetch` with "Guardando…" and inputs disabled; **no optimistic update**. On success the server answers the saved card, the missing result mark of every match that has it (a result can mark or unmark other matches), which matches are still listed, the day chips and the "Falta resultado (N)" toggle, rendered as the list renders them (when the list on screen is too old for that, because a listed match has no card, another card gained or lost its result, or the selected day changed, the dialog loads the list again as the plain form's return would); they replace their twins, the dialog closes, and the next match without a result in the filtered list (after the saved one, in date and time order) gets the focus, or, when none is left, the success notice shows at the top. On a refusal (a conflict, a check the server repeats) the dialog stays open with the server's panel and what was typed; a conflict also shows the stored result and "El resultado cambió desde que abriste el partido (puede haber sido otra persona u otro intento tuyo). Revisá el resultado guardado y guardá de nuevo si hace falta.". The success also shows the same notice as the no-JavaScript return ("Se guardó el resultado", "Se borró el resultado"), and a save that takes the last card out shows the list's empty state.
  - **Retries and failures** (review of PR #58, 2026-12-15). Loads give up after 10 s ("No pudimos abrir el partido" with a link to the screen) and saves after 15 s ("No sabemos si se guardó…", the form given back as typed). **A retry is idempotent on the server:** a save whose guard fails, or that the store refuses, while the stored sets and note already equal the posted ones answers the same success as a fresh save; a clear of a match with no result left answers "cleared". Either counts only while the match still has both pairs and they are the pair ids the form saw (`seenSideA`, `seenSideB`), and only while the tournament still takes results (re-read when the store refused the write); otherwise it is a conflict, "Faltan las parejas" or the refusal. Failure messages say why and what to do: an expired session ("Tu sesión terminó. Ingresá de nuevo." with a sign-in link), a 403, 409 or 503 page's own message, "un problema nuestro" for a server error, and "revisá tu conexión" only for a network error; a failed clear never mentions «Guardar». An answer that arrives after the dialog closed or moved to another match is not shown (a save's answer still updates the list). The saved fragment ends in a marker; an answer cut short makes the dialog load the list again. The save's `UPDATE` also holds only while the tournament's stored scoring equals the one the sets were checked against (compared as JSON values). After a write, the screen reads the matches without names (`MatchAdminRepository.facts`: id, number, category, time, sets, both sides set) and, for the dialog, the saved match again for its card. Failed result writes log the action, tournament slug, match id and error class or D1 code, never a message. A stored result that is not a list of number pairs reads as no result; each read logs one line with the count and up to ten ids. A cut-short saved answer reloads the list even when the dialog has moved on.
- **Tournament screen layout** (owner, 2026-12-11). `/admin/torneos/<slug>` is a summary: the data card (Club, Puntuación rows), a "Categorías" card with one row per federation category ("Tercera · 8 parejas ›", or "sin parejas"; the whole row is a link of at least 44px to `/admin/torneos/<slug>/<categoria>`), and from issue 23 a "Partidos · 21 · 5 sin resultado ›" row. The summary reads only counts. A category's page lists that category's pairs by zone as editable rows, with "Agregar pareja" for that category in its heading, and reads only that category's pairs. Category slugs never take a fixed segment under a tournament (`nuevo`, `editar`, `puntuacion`, `parejas`, `partidos`: `RESERVED_TOURNAMENT_SECTIONS`, held by a test).
- **Matches are not per category.** One page, `/admin/torneos/<slug>/partidos`, lists every match of the tournament by date and time, grouped by day. Each match is a card (see "Match row" below). Filters (owner, 2026-12-15, after phone testing, prototype "1 · Tira de días + desplegables" at the same link as the match row) stay in the URL query, so they work without JavaScript and combine (`dia=YYYY-MM-DD|todos`, `categoria=<id>`, `falta=si`). Top to bottom, under the title and "+ Agregar partido":
  - **Day strip:** one row that scrolls sideways, "Todos" pinned at the left with a divider, then one chip per day with matches ("Mié" over "7/10"), each a link at least 44px tall, the selected one filled and `aria-current`. A day with any match missing its result (any category) has red text (`--danger`) and a small red dot, and its accessible name adds "falta cargar resultados". A small script on `astro:page-load` scrolls the strip to the selected day, or to today's chip under "Todos"; without JavaScript it scrolls by hand. Undated matches (only from imported data: the form requires a date) get no chip and show only under "Todos", in the "Sin fecha" group at the end.
  - **Default day:** with no `dia` in the query, a tournament `in_progress` with matches today (Mendoza) opens on today; otherwise on "Todos". "Todos" is then written `dia=todos`, so tapping it is not sent back to today; when the default is already every day, links leave `dia` out. An unknown day falls back to the default.
  - **One row of two controls:** "Categoría", a native select ("Todas" and each category with matches) in a GET form that keeps the other filters as hidden fields; with JavaScript a change applies at once and the "Filtrar" button is removed. "Falta resultado (N)", a red-tinted toggle link (`aria-current` and a check mark when on) that shows only the matches missing their result; N counts them in the current day and category, and the toggle shows only when N > 0 or while it is on.
  - **"Limpiar filtros":** a small link that turns Categoría and the toggle off and keeps the day, shown only while either is on. An empty list says "No hay partidos con esos filtros." with "Quitar los filtros" (the same link).
  - **The old Estado filter** is gone. An old `estado=sin-resultado` turns "Falta resultado" on (it was the way to find the matches to load); any other `estado` is ignored.
  - **Return after a save:** the save first resolves the filters as the list applied them (stale or unknown values ignored, no `dia` resolved to the default day, `resolveFilters`), then a filter that would hide the saved match is dropped, as before; a dropped day becomes `dia=todos` (never no day, which could fall back to today), and a dropped "Falta resultado" says "El partido ya tiene resultado." or "Por ahora, el partido no aparece en «Falta resultado»." (a match without a result may well have been played).
  - Everything comes from the page's one match read (no new D1 read); the pure functions (`readMatchFilters`, `defaultDay`, `effectiveFilters`, `dayStrip`, `missingToggle`, `clearFiltersHref`) take the day, or the set of forgotten matches (`forgottenMatches` in `src/domain/forgotten-matches.ts`), injected.

  "Agregar partido" is on that page; with a category filter active, the new match comes with that category preselected (and with a day selected, that day as its date).
  - **Match row** (owner, 2026-12-15, prototype variant A: https://claude.ai/artifact/USGz9mYvnmuNL1gUPo5o8t). Each match is a bordered, rounded card, and the whole card is one link to its result screen (issue 24, which links on to the edit page), named for screen readers by what it opens ("Cargar resultado del partido de las 09:00, …", "Corregir resultado…", or "Abrir partido…" while a pair is missing) with the badges, pairs, result and note, then "Falta cargar el resultado" when missing. First line: on the left the time in bold and the category and stage as pill badges ("Zona A" for a `grupo` match, else the stage name such as "Semifinal"), so they line up across cards; on the right, centered on that line, a small red circle with "!" when the result is missing, then an accent chevron "›" (no pencil, no "Editar" word). A missing result (owner, 2026-12-15, after checking on the phone: a text badge was too loud and wrapped, and a "!" after the time pushed the badges out of line) also turns the card's border red (`--danger-border`); the circle is decoration (`aria-hidden`, not interactive). A result is missing only when the match has none and either its day is before today in Mendoza (UTC-3; the instant is injected, `now` in the page options) or a match of the tournament at a later day and time, of any category, already has one; never for a match with no date (changed 2026-12-30: the order decides, not the clock; see "Order decides, not the clock" in `.scratch/admin-redesign/spec.md`). Then one line per pair, no "contra"; an empty side reads "A definir", dimmed. With a result, each set's games sit right of each pair in right-aligned tabular columns, so the two pairs line up per set; the set winner's games and the match winner's name are bold, the loser's name slightly dimmed (still over 4.5:1). Pair names use the system sans-serif and wrap only at spaces; time, badges and games keep the site's monospace. No match number on the card. A finished tournament's cards are not links and have no chevron. `matchRow` in `src/server/admin/match-row.ts` decides it all from the one match read (`sets` is already in it), so the card adds no D1 read.
- **The match form** (owner, 2026-12-11, PR #55 feedback). One screen to add or edit a match, with no category step: the form has a Categoría select, and the page embeds the tournament's pairs and zones per category (a small JSON in the page, no endpoint), so a small inline script refills the zone and pair selects when the category, stage or zone change, keeping a choice that still fits. Without JavaScript, a "Cambiar categoría" button posts the form back to refresh it, writing nothing. A Categoría filter still preselects the category.
  - **Zone only for the `grupo` stage.** For a group match of a category whose pairs have zones, the zone is a required select of only those zones, and the pair selects offer only that zone's pairs. Any other stage stores no zone, and the field is hidden. The server checks that the zone is one of the category's and that both pairs are of it. A category whose pairs have no zones has no group matches (owner, 2026-12-11): `matches_grupo_has_zone` stays and there is no migration. A tournament played in a single group loads its pairs with zone A. The form refuses such a group match with "Las parejas de Cuarta no tienen zona. Si juegan en un solo grupo, poneles la zona A en Parejas; si no, elegí otra etapa." and a link to that category's pairs page.
  - **No match number in the form.** A new match gets the tournament's highest number plus one, computed inside the INSERT (no read first), so two creates cannot both take it; the store retries once if the unique index still trips. Gaps after a delete stay (no renumbering). An edit keeps the number. The number stays internal (the stale-form guard uses it); the list no longer shows it (owner, 2026-12-15), the edit page heading still does.
  - **The same two pairs twice** in the same category, stage (and zone, for `grupo`), in either order, is allowed only after a confirmation, with the same no-JavaScript mechanism as the pair players change (issue 22): nothing is written, the form comes back with "Ya hay un Ana Díaz / Beto Paz vs Caro Sosa / Dani Gil en Grupo A. ¿Lo agregás igual?", "Sí, agregarlo igual" (which resubmits with the repeated match's id) and "Cancelar". On create, and on edit only when the sides change. No re-check at write time beyond the normal guards.
  - **Day and time** are one `datetime-local` field ("Día y hora"), stored as `YYYY-MM-DDTHH:MM` (years 2000 to 2099). With a Día filter, a new match starts on that day at 00:00 (the input cannot hold a day without a time), and saving it untouched asks for the time.
  - **Not in the past,** by day in Mendoza (UTC-3, no daylight saving; the Worker runs in UTC, so today is computed explicitly): today is fine at any hour. Checked on create, and on edit only when the day changes; other edits of a past match are fine. "La fecha ya pasó. Elegí hoy o un día que venga." The phase's dress rehearsal must therefore load its matches on future dates, and a bulk loader of archived tournaments cannot reuse `checkMatch` as is for dates.
  - **No two matches at the same time** (owner, 2026-12-14). Within one tournament, across all categories, two matches cannot share the same `scheduled_at` (same day and minute); matches with no time are exempt. This is a V1 single-court assumption: it lives in one named pure check (`sameTimeMatch` in `src/domain/match-validation.ts`), with no unique index and no migration, so it can become "same time and same court" when a court column appears. Like the past-day rule, it runs on create and on edit only when the time changes (the edited match never clashes with itself), so a clash stored before the rule does not block editing other fields. The form check reuses the tournament's matches the page already reads, so it costs no extra D1 read. The store enforces the rule at write time too: the INSERT and the UPDATE carry a `NOT EXISTS` on the tournament's other matches at that `scheduled_at` (the UPDATE only when the time changes), so two near-simultaneous saves cannot both land; the refused write comes back as `conflict`, and the page re-reads and names the clashing match. "Ya hay un partido a esa hora: Tercera · Ana Díaz / Beto Paz vs Caro Sosa / Dani Gil. Elegí otro horario."
  - **Fields step by step** (owner, 2026-12-14: empty selects are noise for older users on a phone). A new match shows only Categoría, Etapa and Día y hora. The pair selects and the note appear once a category is chosen; for a `grupo` stage, the Zona select appears first and the pairs only once a zone is chosen. A new category or zone clears both pairs, so a pair that no longer belongs never stays chosen; a new stage keeps the pairs that still fit. While a pair is chosen, and always on an edit, the pairs stay in sight (the server and the script share this rule, pinned by one table test). Hidden fields are disabled, so they are never posted; the server stays authoritative. An edit shows everything from the start. Without JavaScript, "Cambiar categoría" (now under the zone) re-renders the form with the same rules (the form posts the category and zone it was drawn with, so a category or zone change clears the pairs, as the script does); a `grupo` stage in a category without zones shows the zone A notice and its link instead of zone and pairs.
- **Loading many results** (for example from a paper sheet; owner, 2026-12-15, supersedes issue 24's "Many results in a row"): each card leads to the result screen (with JavaScript, the dialog). A save keeps every filter as the list applied them (`resolveFilters`; a result never moves a match to another day or category, so none is dropped), and lands on the next match to load: the first after the saved one, in date and time order, that passes the filters, has no result and has both pairs. Without JavaScript the save redirects to the same filtered list at `#partido-<id>` of that match, or, when none is left, to the top with "Se guardó el resultado. Más abajo en la lista no hay partidos listos para cargar."; with it, the dialog focuses that card or shows the same notice. The old "Estado = Sin resultado" is the "Falta resultado" toggle (`falta=si`): with it on, the saved match leaves the list and the next one comes first, and ten results in a row never leave the filtered list. "Cancelar" (or closing the dialog) returns to the same filtered list. "Borrar resultado" returns to the list at the cleared match, through `returnToMatches` (a toggle that would hide it is dropped, with its note).
- **Lifecycle, admin only, each with a confirmation.**
  - Start (`draft` → `in_progress`): needs at least one pair and one match, locks the scoring, and is refused with a clear message if another tournament is in progress (the partial unique index already enforces one).
  - Finish: runs the finish checks (every match has a result, a final per category); on failure it lists the problems and does not finish. Clears delay and notice.
  - Back to draft (`in_progress` → `draft`): the tournament stops being public (its page answers 404, the header dot goes off). Loaded results are kept, and assigned operators keep the draft scope.
  - Changing the scoring (only in `draft`) deletes every loaded result of that tournament, behind a very prominent warning.
  - No reopening of a finished tournament in phase 4.
  - **As built** (issue 25, 2026-12-15). The "Acciones del torneo" block is the last card of the tournament screen and shows only the transitions that leave the current status: "Empezar torneo" in a draft, "Terminar torneo" and "Pasar a borrador" in progress, nothing once finished (the finished lock notice already says why). Each button is a link to its own page (`/admin/torneos/<slug>/empezar`, `/terminar`, `/volver-a-borrador`, reserved against category slugs): GET says what will happen with a "Sí, …" button that posts, or why it cannot happen now; nothing is written until that POST, so it works without JavaScript. A disabled "Empezar torneo" shows its reason under it ("Falta cargar parejas" before "Falta cargar partidos"), from the counts the screen already reads; whether another tournament is in progress is checked on the confirmation page and again on POST, not on the screen. Each write is one conditional statement: start `WHERE status = 'draft'` with a pair and a match (`EXISTS`; the page also refuses a stored scoring it cannot read), mapping the `tournaments_single_in_progress` rejection to the same "Ya hay un torneo en juego: …" message; finish `WHERE status = 'in_progress'` with at least one pair and one match, no match without `sets` and a final in every category of the pairs and of the matches, clearing `delay_minutes`, `notice` and `notice_updated_at` in the same `UPDATE`; back to draft `WHERE status = 'in_progress'`, clearing the delay and the notice in the same `UPDATE` too (a stale notice must not come back when it starts again). A refused write is explained by running the checks again (the problems, the other tournament's name, or "El torneo cambió…", which is also logged since the checks found nothing). A repeated POST of a transition already done (a retry, a second tab) redirects to the tournament screen with that transition's notice, writing nothing. The public page and JSON of the tournament in progress use `max-age=10` (finished ones keep 60): a browser may keep showing it for up to 10 seconds after it goes back to draft. The finish page lists each problem in plain words with a link to fix it: "Falta el resultado: Tercera · Zona A · Sáb 13 feb 18:30, … contra …." (to the match's result screen), "El resultado no está completo: …", "Faltan las parejas: …" for a match with a side still undefined (to the match's edit page), "Cuarta no tiene final." (to the matches page filtered to that category), and "El torneo no tiene parejas." / "El torneo no tiene partidos." for an empty one. The checks are `finishProblems` in `src/domain/tournament-finish.ts`, the structured form of `findFinishProblems`.
  - **The scoring change with results, as built.** The scoring row stays editable in a draft with results. Its page shows a danger alert "Cambiar la puntuación borra los <N> resultados cargados de este torneo. No se puede deshacer." and, above "Guardar puntuación", a checkbox "Sí, quiero borrar los <N> resultados cargados" posted with the count it showed. The server refuses a save without the tick, or for another count (the warning comes back with the current count, nothing written). A save that keeps the stored scoring writes nothing and deletes nothing. The write is one D1 batch (one transaction): it clears `sets`, bumps `version` and stamps `updated_by` and `updated_at` on every match with a result only while the draft still has exactly the confirmed count, then saves the scoring only once no result is left. If the confirmed results were already gone, the scoring is saved and the notice says only that (nothing was deleted). Each save that deletes results logs one line: `scoring-cleared slug=<slug> deleted=<N> user=<id>`.
  - **Runbook.** Deleted results (a scoring change) can be recovered with `wrangler d1 time-travel restore` to a point before the change, within 7 days (D1 Free); it restores the whole database. Before reverting the issue 25 PR, return any `in_progress` tournament to draft: without this code nothing can move it, and the public pages would keep serving it.
- **Delay and notice,** for the admin and the operator, only while `in_progress`. Delay in minutes (0 or empty is none), shown publicly as "Los partidos vienen con ~20 min de demora". Notice: short free text shown with its update time (`notice_updated_at`), with a button to clear it. Both are cleared on finish and on back to draft (issue 25).
- **Public.** Drafts are not public (404). Since issue 25 the tournament page, `/torneos` (the tournament in progress first, labelled "En curso") and `/api/torneos/<slug>.json` serve `finished` and `in_progress`; stats, player profiles and annual tables still read only `finished`. The page of the tournament in progress re-fetches `/api/torneos/<slug>.json` every 120 seconds, paused while the tab is hidden. The header live dot comes from a small endpoint fetched once per page load (no polling), derived from a federation tournament being `in_progress`; it replaces `PUBLIC_TOURNAMENT_ACTIVE` and its redeploy.
- **Reads before caching.** Before production, measure the rows read per tournament-endpoint request (D1 Free: 5M rows a day, account-wide, shared with production) and only then decide on caching. No caching up front.
- **Live score is v2.** Per-point entry (+1 / −1) comes later. The schema stays as designed (partial sets, `version`), so v2 needs no migration.

## Out of scope for the live federation tournament

- Per-point live score (v2).
- Reopening or editing a finished tournament (issue 30, after the phase).
- Operators creating players, and a player approval flow.
- A W.O. button or a walkover flag.
- Caching the tournament endpoint or the live dot before issue 29 measures.
- Unofficial tournaments (phase 5) and removing the Sheets code and `/torneo` (phase 6).

## Issues for phase 5 (Eventos)

Stage 1, migrate what exists:

32. [32 Unofficial tournament tables](issues/32-unofficial-tournament-tables.md)
33. [33 Import Núcleo GYE from the snapshot](issues/33-import-nucleo-gye.md)
34. [34 `/eventos/<slug>` and its agenda read D1](issues/34-event-pages-on-d1.md)
35. [35 `/eventos` index page and the fixed "Eventos" menu link](issues/35-eventos-index-and-menu-link.md)

Stage 2, live eventos:

36. [36 Create an evento and its categories in the admin](issues/36-eventos-admin.md)
37. [37 Pairs, matches and results for eventos](issues/37-evento-pairs-matches-results.md)
38. [38 Operators for eventos](issues/38-evento-operators.md)
39. [39 Evento lifecycle, delay and notice, polling, and finished edits](issues/39-evento-lifecycle-and-live.md)

Order: stage 1 is 32 → 33 → 34 → 35. Stage 2 is 36 (needs 32) → 37, then 38 and 39 (39 also needs 34). Production steps (the 32 migration and the 33 import) are run by the owner after a backup, never by an agent, and before 34 is merged, as in issues 13 and 14. 32 and 33 wait on one owner answer (below). Cutover waits for phase 6.

## Decisions for phase 5

Owner, 2026-12-18:

- **Separate tables,** as the ADR and the ERD decided:
  - `unofficial_tournaments`: like `tournaments` minus `scoring`, with `delay_minutes`, `notice` and `notice_updated_at`. No single-in-progress index: several eventos can be `in_progress` at once, and alongside a federation tournament in progress.
  - `unofficial_categories`: `id`, `tournament_id`, `name`, `scoring` JSON, `sort_order`; `UNIQUE (tournament_id, name)` and `UNIQUE (id, tournament_id)`.
  - `unofficial_pairs` and `unofficial_matches` mirror `pairs` and `matches`, with composite FKs to the evento's own categories and pairs and the same CHECKs, but no one-pair-per-player-per-category trigger (a player may be in several pairs of one evento category). They share `players` and `stages`. Every FK is `ON DELETE RESTRICT`.
  - **No fork of the phase 4 code:** the repositories, handlers and screens work for both kinds through a kind parameter wherever practical. The raw-SQL guards (the lifecycle statements, the issue 30 finished-edit stamp) need the most care.
- **Scoring per category,** the same JSON shape as `tournaments.scoring`, locked once the evento leaves draft. Result validation reads the match's category scoring. Núcleo GYE's three categories use `{"bestOf":1,"targets":[21]}`.
- **Players:** every evento player is a row in the shared `players` registry. One with no official category and no federation tournament gets no public profile. The import links a name to an existing player only on an exact match and creates the rest; ambiguous names (accents, spelling, a possible homonym) go to the owner as a list, decided one by one, never linked by guessing. A player may play several categories.
- **Operators** reuse the Better Auth accounts. `unofficial_tournament_operators` (user × evento, many to many, mirroring `0009`) is assigned from the evento's Operadores screen, with the same permissions as federation operators. It replaces the ADR's email-based `unofficial_operators`.
- **Lifecycle:** `draft` → `in_progress` → `finished`, with the federation rules. The admin corrects a finished evento with the issue 30 rules.
- **Live dot:** federation only. An evento never lights it.
- **URLs:** `/eventos/<slug>` and `/eventos/<slug>/agenda` are unchanged (printed on QR codes). A new `/eventos` lists the evento in progress first, then finished ones newest first. The header gets one fixed "Eventos" link, replacing `enMenu` and `nombreMenu`. Drafts are never public.
- **Order:** two stages; cutover only after phase 6.
- **Production steps** (migrations on the production D1, the Núcleo import) are run by the owner after a backup, never by an agent.

Resolved (owner, 2026-12-18): in an evento a player may be in several pairs of the same category (Núcleo GYE: Sol Moran in N2A-2 and N2B-3, Lautaro Quiroga in GB-2 and GC-1, all real). `unofficial_pairs` has no one-pair-per-player-per-category trigger. The import takes pairs from the `parejas` tab; the stale `equipo_a`/`equipo_b` columns are ignored.

## Out of scope for phase 5

- Eventos in stats, player profiles, annual tables, `/torneos` or the federation sitemap.
- A live dot for eventos.
- Importing eventos other than Núcleo GYE.
- Removing `csv.ts` and the `sheet` loader (phase 6).

## Issues for phase 6 (no more Google Sheets)

40. [40 Category and position filters on the admin player list](issues/40-admin-player-filters.md)
41. [41 Remove `/torneo` and its pages](issues/41-remove-torneo-pages.md)
42. [42 Remove the Sheets code](issues/42-remove-sheets-code.md)
43. [43 Docs and the fixture skill describe D1](issues/43-docs-without-sheets.md)
44. [44 Unlisted eventos](issues/44-unlisted-eventos.md) (added 2026-12-22, before cutover)

Order: 40 → 41 → 42 → 43. No migration and no production D1 step. Cutover (`feat/d1` into `main`, the domain move) comes after 43, on a day with no tournament.

## Decisions for phase 6

Owner, 2026-12-21:

- **`/torneo/export` (the PDF) is removed,** not ported: it was unused.
- **`/torneo/diagnostico` is removed whole.** The sheet checks (`diagnoseTournamentSheets`) are enforced by the D1 constraints and the admin validation. The likely-promotions check (three consecutive titles in a category with no promotion) is dropped; it may come back later as its own feature. The missing category or position check is replaced by filters on the admin player list (issue 40), with a "Sin cargar" option.
- A player's position carries forward from the latest year with one (`positionIn`), and a category holds until the next change, so nothing is lost at the start of a year: only a player with no category or no position at all is "Sin cargar".
- Old `/torneo` links redirect to `/torneos/`.

Owner, 2026-12-22:

- **Eventos can be unlisted.** Eventos will also be used for small things such as a cuadrangular. Each evento has a "Mostrar en la lista de eventos" setting; new eventos start unlisted. An unlisted evento is public by link, left out of `/eventos` and the sitemap, and marked `noindex`. The Núcleo GYE stays listed.
- **The listing stays editable after an evento finishes** (issue 44): admin only, as its own permission. The name, club and the rest of the finished lock are unchanged.

## Out of scope for phase 6

- Porting the PDF export.
- A likely-promotions check on D1.
- The `semi` → `semifinal` rename.

## Out of scope for the clubs tramo

- Any table other than `clubs` and `admins`.
- Moving public pages to on-demand rendering. Public pages stay prerendered and keep reading `src/data/clubs.ts` until a later phase switches them to D1.
- Operator permissions, tournament lifecycle and live score.
- Moving the custom domain or touching the Pages project.
