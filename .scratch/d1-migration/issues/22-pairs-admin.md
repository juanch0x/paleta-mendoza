# 22: Pairs in a tournament

**What to build:** On the tournament screen, create and edit the pairs of each category with a player selector that hides players already in a pair of that tournament and category. Validations are pure functions shared by the API and a future bulk CLI. Decisions: spec "Decisions for the live federation tournament" (owner, 2026-12-11).

- **List:** the tournament's pairs grouped by category (and zone when set), each shown with its derived name (players from the registry, as on the public pages).
- **Create and edit** ("Agregar pareja", "Editar"): category, two players, optional zone (one letter or digit, as the `pairs_zone` check allows).
- **Player selector:** search by name over the players registry; players already in a pair of this tournament and category are not offered (a player may play several categories). Below it: "¿No está? Pedile al administrador que lo cargue". Nobody creates players from here; only the owner does, in Jugadores.
- **Validations as pure functions** in `src/domain/` (input plus current state → errors), for example `pairProblems(input, existingPairs)`: two different players, neither already in a pair of that tournament and category, not the same two players as another pair in reverse order, a known category. The API calls them before writing; the DB rules stay as the last guard (`pairs_distinct_players`, and the triggers and unordered unique index in `drizzle/0007_pairs_player_rules.sql`). A DB rejection that slips through is shown as the same plain message, never as a raw error. The future bulk CLI reuses these functions, so they take no request or database object.
- **Editing a pair used by matches:** changing its category is refused while any match uses it (the composite foreign key from `matches` would break). Changing its players or zone is allowed.
- Add the pair actions to the permission helper: admin always (any status except `finished`, which is issue 30). The operator rules (draft only) come in 26.

**Who:** an agent. No migration. No production step.

**Blocked by:** 21

**Status:** resolved

- [x] The admin adds a pair in a category and it appears in the list with the players' registry names
- [x] The selector does not offer a player already paired in that tournament and category, and does offer them in another category
- [x] The same two players in reverse order, the same player twice, or an already-paired player sent straight to the API are refused with a plain message and nothing is written
- [x] The pure validation functions have unit tests with no database
- [x] Changing the category of a pair used by a match is refused; changing its players is allowed
- [x] The "¿No está? Pedile al administrador que lo cargue" copy is shown under the selector
- [x] An operator gets 403 on these actions until 26
- [x] Checked by hand on `astro dev` against local D1, on a phone-sized screen

**Out of scope:**

- Creating players from the tournament screen, and a player approval flow.
- Deleting a pair (not asked for).
- The bulk CLI (it only reuses the validations later).
- Operator permissions (26).

**Notes and constraints:**

- **Production database.** Agents never run remote commands against the D1 databases. Test on local D1 and the preview database.
- **Reads.** The selector searches on the server with a limit, or loads the registry once per page; do not query per keystroke without a limit.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments

- 2026-12-11 (agent, branch `feat/d1-pairs-admin`): implemented. The open item is the phone-sized browser check (the last box).
  - **Domain:** `src/domain/pair-validation.ts` has pure functions with no request or database object, for the bulk CLI to reuse. `pairProblems(input, state)` checks: a known category; no category change while a match uses the pair; two different players, both in the registry; not the same two players as another pair of the category, in either order; neither player already in another pair of the category; a zone of one letter or digit. `readPair` resolves the typed names, and `checkPair` runs both and returns at most one error per field. `selectablePlayers` gives the selector its list. `playerLabels` names the players for the selector. A shared name gets the club, then the slug when the club does not separate them, so every label is unique. Typing just the name works when only one player has it (accents and case ignored). Players are keyed by slug and the adapter maps them to the integer ids.
  - **Data:** `PairAdminRepository` (`types.ts`) and `createD1PairAdminRepository` (`d1.ts`). Each write is a single guarded statement: the tournament exists and is not finished, the pair belongs to it, and the category changes only when no match uses the pair. Otherwise the answer is `not-editable`. A refusal from the database's own rules (CHECK, trigger, unordered unique index, composite FK from `matches`) comes back as `conflict` (`isConstraintError`), never as a raw error. The page then re-runs the checks on what is stored now and shows the same plain message. If nothing turns up, it shows a generic message with no error text.
  - **Permissions:** `add-pair` and `edit-pair`. The admin may use them in any status except `finished`, which gets the top notice and no controls. An operator gets `never` until 26.
  - **Screens:** the tournament screen has a "Parejas" section (`pairsSection`, pure). Pairs are grouped by category in category order. Zone subheadings ("Zona A", "Sin zona") appear only when some pair of the category has a zone. Each pair is an `EditableRow` with its registry name ("Ana Díaz / Beto Paz") and "Editar". "Agregar pareja" sits in the section heading. Adding a pair happens in two steps: `/admin/torneos/<slug>/parejas/nueva` lists one tappable row per category with its pair count (the selector depends on the category), then `?categoria=<id>` shows the form. After saving, the screen shows "Se agregó la pareja" with a link to "Agregar otra pareja en <categoría>". Editing a pair is at `/parejas/<id>`. When a match uses the pair, the category is shown as fixed with the reason under it. Pairs are not deleted.
  - **Selector:** two text inputs share one native `<datalist>` holding the registry minus the players already paired in that category (the edited pair's own players stay in). The browser filters the list as you type, with no JavaScript, and the server resolves and re-checks the names. The registry is read once per form page, with no per-keystroke queries. "¿No está? Pedile al administrador que lo cargue" sits under the players. On an edit, the list follows the pair's current category. If the category select changes, the server catches any clash.
  - **Routes:** both pages are in `TOURNAMENT_ROUTE_HANDLERS` and go through `tournamentRoute`. That route now also passes `params.pair` and builds the pairs repository. The route test covers them as an operator.
  - **No migration.**
  - **Hand check on `astro dev` (local D1, curl):** migrated and seeded local D1, plus 7 players (two named "Juan Pérez" in different clubs) and a draft and a finished tournament, all with SQL; admin and operator on `example.com`. As admin:
    - The empty screen shows "Todavía no hay parejas cargadas." and "Agregar pareja". Step 1 lists the four categories.
    - The Tercera form offers all 7 players (the two Juan Pérez as "Juan Pérez (Regatas)" and "Juan Pérez (Villa Emilia)") and shows the "¿No está?" copy.
    - "ana diaz" / "Beto Paz" with zone "a" was saved as Zona A and listed as "Ana Díaz / Beto Paz", with "Agregar otra pareja en Tercera".
    - Tercera then no longer offers Ana and Beto, and Primera still does.
    - Each of these got a 422 with a plain message and nothing written: reverse order, the same player twice, an already-paired player, a plain "Juan Pérez" (ambiguous), an unknown name, and zone "AB".
    - A twin's label was saved. With a match inserted by SQL, the pair's edit page shows the category as fixed with the reason. A category change was refused (422) and a change of players and zone was saved.
    - An unknown pair gets a 404. The finished tournament shows the one notice and no "Agregar pareja", and GET and POST of its add page are 409.
    
    As operator: GET and POST on the screen, both add steps and the edit page are 403, and nothing was written. Not checked in a real browser on a phone-sized screen (no browser used by the agent): left for the owner, including how the native datalist suggestions feel on iOS and Android.
  - **Stray `types.ts` change:** its source is `scratchpad/types.py` (Dec 9) in the shared session scratchpad. A python script run from that folder that imports `re`/`enum` loads it in place of the stdlib `types` module, and it edits `src/data/repositories/types.ts` under the cwd. Run scratchpad scripts with `python3 -I` or from a subfolder, or delete that file.
- 2026-12-11 (agent, review follow-ups): two fresh reviews found nothing blocking. Their follow-ups:
  - **Edit failure tests:** `editPairPage` now has tests mirroring `newPairPage`: a finished tournament (409 with the reason, no pair read), unknown and malformed pair ids (404), a store `conflict` (the same plain message, or the generic one), `not-editable` ("changed"), a thrown write (503, keeping the form), and 422 for a reversed duplicate or an already-paired player while editing.
  - **Reads after a conflict:** the re-check reuses the registry and categories already read for the request and reads only the tournament's pairs again. That one read is needed, because the request's own copy is the one that passed the checks, so it cannot show the clash. It happens only on this rare path.
  - **Error summary:** when the category is fixed (a new pair, or a pair used by a match), the value has `tabindex="-1"` and the summary's link focuses it. The reason and the error are tied to it with `aria-describedby`.
  - **Messages without a form:** `pairProblems` (slugs, as a bulk loader passes them) says "Falta el jugador N." and "No hay ningún jugador «slug» en el registro de jugadores.". The form keeps its own messages from `readPair`, with the typed text and "elegilo de las sugerencias".
  - **Accepted as is:** when an edit changes the category and the players together, the player suggestions still follow the pair's original category. The server checks the result against the new one, so a clash is refused with its plain message.
- 2026-12-11 (agent, owner decision): changing the players of a pair whose matches have results is allowed after a confirmation (spec, phase 4 decisions).
  - **Decision function:** `playersChangeToConfirm(pair, input, confirmed)` in `src/domain/pair-validation.ts` returns the result count to confirm, or `undefined` when the save may go ahead. A save goes ahead when the same two players stay (in either order), when no match has a result, or when the confirmed count equals the current one. `resultsMoveWarning(count)` gives the copy.
  - **Data:** `PairAdminEntry.resultCount` counts the matches with `sets` set on either side. When the players change, `update` takes `expectedResults`, and the `UPDATE` holds only while that count still holds.
  - **Flow:** `editPairPage` handles the edit.
    - A first POST with new players on a pair with results answers 409 with the warning and the typed values, and writes nothing.
    - The form posts the hidden `confirmarResultados=<count>`, and its button reads "Sí, cambiar los jugadores". "Cancelar" goes back to the tournament.
    - If the confirmed count is stale, or a result lands between the check and the write, the warning comes back with the new count.
    - Zone-only edits and a swap of the same two players never ask.
  - **Hand check on `astro dev` (local D1, curl):** a pair with 1 result got the warning, and its player was not changed until the confirmation, which then saved it. After a second result was inserted by SQL, a confirmation for 1 got the warning again for 2 partidos and wrote nothing. A zone-only edit saved without asking.
- 2026-12-11 (agent, branch `feat/d1-pairs-admin`): new layout from the owner's review of PR #53.
  - **Tournament screen** (`/admin/torneos/<slug>`): a summary. The data card (Club, Puntuación) then a "Categorías" card: one row per federation category, highest first, with "8 parejas", "1 pareja" or "sin parejas" and a chevron; the whole row is a link (at least 48px tall) to the category's page. It reads only the counts (`PairAdminRepository.categoryCounts`, one `GROUP BY`). The matches count is left for issue 23.
  - **Category page** (`/admin/torneos/<slug>/<categoria>`, `tournamentCategoryPage`): that category's pairs by zone ("Zona A", then "Sin zona"; no headings when no pair has a zone), each an `EditableRow`. "Agregar pareja" sits in the heading and goes straight to the form for that category. Back link to the tournament. Same button rule: a finished tournament gets one notice at the top and no controls. It reads only that category's pairs (`list(slug, categoryId)`). An unknown category, or a reserved segment, is a 404.
  - **After saving** a pair (add or edit) the redirect goes to the category page, `?pareja=agregada` or `?pareja=guardada`; after an add it keeps "Agregar otra pareja en <categoría>". The forms' back link and "Cancelar" go to the category page too.
  - **Reserved segments:** `RESERVED_TOURNAMENT_SECTIONS` (`nuevo`, `editar`, `puntuacion`, `parejas`, `partidos`) in `src/domain/tournament-validation.ts`. The route test checks that every fixed page under `/admin/torneos/[slug]/` is in it and that no seeded category slug is. Categories are only added by migration, so the test against the seed is the guard; the page also answers 404 for a reserved segment.
  - **Hand check on `astro dev` (local D1, curl):** the summary showed the four categories with their counts and links; `/tercera` listed its pairs by zone with "Agregar pareja" for Tercera; `/quinta` answered 404; `/editar` still opened the details form; adding a pair in Cuarta redirected to `/cuarta?pareja=agregada` with "Agregar otra pareja en Cuarta"; a finished tournament's category page showed the single notice and no controls; an operator got 403. The phone-sized check is still the owner's.

- 2026-12-11 (orchestrator, Preview check): the owner checked on a phone against the PR's Preview (`feat-d1-pairs-admin`): adding and editing pairs, the player suggestions, refusals. After the first look the owner found the screen cramped; the tournament screen became a summary with a Categorías card and a page per category, checked again and accepted. Two fresh reviews (risk, reliability) found nothing blocking; their follow-ups and the owner decision on changing players of a pair with results (confirm first) landed in the PR. Merged as PR #53.
