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

**Status:** ready-for-agent

- [ ] The admin adds a pair in a category and it appears in the list with the players' registry names
- [ ] The selector does not offer a player already paired in that tournament and category, and does offer them in another category
- [ ] The same two players in reverse order, the same player twice, or an already-paired player sent straight to the API are refused with a plain message and nothing is written
- [ ] The pure validation functions have unit tests with no database
- [ ] Changing the category of a pair used by a match is refused; changing its players is allowed
- [ ] The "¿No está? Pedile al administrador que lo cargue" copy is shown under the selector
- [ ] An operator gets 403 on these actions until 26
- [ ] Checked by hand on `astro dev` against local D1, on a phone-sized screen

**Out of scope:**

- Creating players from the tournament screen, and a player approval flow.
- Deleting a pair (not asked for).
- The bulk CLI (it only reuses the validations later).
- Operator permissions (26).

**Notes and constraints:**

- **Production database.** Agents never run remote commands against the D1 databases. Test on local D1 and the preview database.
- **Reads.** The selector searches on the server with a limit, or loads the registry once per page; do not query per keystroke without a limit.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.
