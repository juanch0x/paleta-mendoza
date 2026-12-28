# 11: Players admin screen

**What to build:** An admin can list, create and edit players. It follows the clubs admin (issue 05 and PR #33): pages render on demand behind the admin middleware, native HTML forms posted to the page itself, then a 303 to the list (POST, redirect, GET), no JavaScript required, mobile first, theme tokens only, the shared components in `src/components/admin/`. No delete: players are referenced by other tables with `ON DELETE RESTRICT`.

Screens: `/admin/jugadores` (list), `/admin/jugadores/nuevo` (create), `/admin/jugadores/<slug>/editar` (edit).

- **Fields:** "Nombre" (the full name, one field), "Slug" (read-only input showing the slug derived from the name; on create a small script previews it while typing, and without JavaScript a note says it is generated on save), "Club" (optional select of the D1 clubs, with "Sin club").
- **Slug:** derived on the server with the shared `slugify` from PR #33. Move `slugify`, `stripInvisible` and `codePointLength` from `src/domain/club-slug.ts` to a shared module (for example `src/domain/slug.ts`), keeping the clubs behavior and tests. A posted slug is ignored. The slug is immutable: on edit it does not change when the name changes, so shared profile links keep working.
- **Duplicate names are refused for now** (owner decision, 2026-12-04, replacing the earlier "homonyms allowed" plan). Creating a player whose slugified name matches an existing slug re-renders the form with the typed values and the error "Ya existe un jugador con ese nombre" with a link to that profile; nothing is written. Renaming a player on edit to a name whose slug belongs to another player is refused the same way (the slug itself never changes on edit). If a real homonym appears, the owner tells them apart in the name (e.g. "Juan Pérez (Regatas)"). Allowing homonyms later (a "¿Es otra persona?" confirmation plus a `-2` slug suffix) needs no schema change, because `slug` is already UNIQUE.
- **List:** players by name, with their current official category and club, and a name filter that reuses `filterPlayers` (without JavaScript the full list shows). Each row links to the edit page.
- **Validation** is pure (input plus current state in, field errors out) in `src/domain/player-validation.ts`, with messages as Spanish UI copy, so the future CLI that loads players from WhatsApp messages uses the same rules: name required after stripping invisible characters and collapsing spaces, at most 80 code points; the derived slug is not empty; a slug that is taken is an error ("Ya existe un jugador con ese nombre"); the club, when given, exists.
- **Failures:** a failed validation answers 422 with the typed values and an error summary; a database failure answers 503 with the typed values and a retry message; GET, HEAD and OPTIONS never write. Request handling lives in `src/server/admin/players.ts`, tested with an in-memory repository, like `clubs.ts`.
- If issue 09 is not merged yet, the list says that edits do not show on the public site yet (as the clubs list does).

Category history and positions are issue 12. No CLI in this issue.

**Blocked by:** 08, and PR #33 (shared `slugify` in `src/domain/club-slug.ts`, branch `feat/admin-club-slug`), which must be merged into `feat/d1` first

**Status:** resolved

- [ ] Admin list of players from D1, with name filter, usable on a phone
- [ ] Create and edit forms; the Slug field is read-only and derived from the name; a posted slug is ignored; editing the name keeps the slug
- [ ] Creating a player with a name whose slug already exists re-renders the form with the error, the link to the existing profile and the typed values, and writes nothing; two concurrent creates of the same name result in one player and one duplicate error (UNIQUE constraint)
- [ ] Renaming a player on edit to another player's name is refused with the same error; the slug is unchanged
- [ ] `slugify` lives in a shared module; club tests still pass
- [ ] Validations are pure functions with their own unit tests (empty name, invisible characters, too long, duplicate name, unknown club)
- [ ] A failed save shows a clear error and a retry, without losing the form contents
- [ ] Only admins can reach the pages and their POSTs; POSTs keep the same-origin rule
- [ ] Checked by hand on `astro dev` against local D1 only

## Comments

- 2026-12-07: Implemented in [PR #40](https://github.com/juanch0x/paleta-mendoza/pull/40) (targets `feat/d1`). Decisions the issue left open: the duplicate-name link goes to the existing player's admin edit page (the public profile still reads JSON, so a player created in D1 has none yet); a name is taken when its slug equals another player's slug or the slug of their current name (a renamed player keeps the old slug); two concurrent renames to the same name are not blocked by the database (only `slug` is UNIQUE).
- 2026-12-08: PR #40 merged into `feat/d1`. No migration; nothing to run in production. Owner tested it on the preview.
