# 11: Players admin screen

**What to build:** An admin can list, create and edit players. It follows the clubs admin (issue 05 and PR #33): pages render on demand behind the admin middleware, native HTML forms posted to the page itself, then a 303 to the list (POST, redirect, GET), no JavaScript required, mobile first, theme tokens only, the shared components in `src/components/admin/`. No delete: players are referenced by other tables with `ON DELETE RESTRICT`.

Screens: `/admin/jugadores` (list), `/admin/jugadores/nuevo` (create), `/admin/jugadores/<slug>/editar` (edit).

- **Fields:** "Nombre" (the full name, one field), "Slug" (read-only input showing the slug derived from the name; on create a small script previews it while typing, and without JavaScript a note says it is generated on save), "Club" (optional select of the D1 clubs, with "Sin club").
- **Slug:** derived on the server with the shared `slugify` from PR #33. Move `slugify`, `stripInvisible` and `codePointLength` from `src/domain/club-slug.ts` to a shared module (for example `src/domain/slug.ts`), keeping the clubs behavior and tests. A posted slug is ignored. The slug is immutable: on edit it does not change when the name changes, so shared profile links keep working.
- **Homonyms are allowed** (owner decision, 2026-12-04). Two different people can have the same name:
  - On create, when the slugified name matches an existing player's slug (or one of its suffixed forms), the form re-renders with the typed values and a warning: "Ya existe <Nombre> (link to that profile). ¿Es otra persona?", plus a checkbox "Sí, es otra persona". If several players already share the name, the warning lists each with a link. Without the checkbox the player is not created. This works without JavaScript.
  - With the checkbox checked, the player is created with the first free suffixed slug: `juan-perez-2`, then `-3`, and so on. It is race-safe: the insert relies on the `slug` UNIQUE constraint, and on a conflict it retries with the next suffix (bounded number of attempts, then a 503 with a retry message).
  - On edit, renaming a player to a name that matches another player shows a non-blocking warning with the link and saves anyway (the slug does not change).
  - Any future name-based import (the WhatsApp CLI) must stop and ask when a name matches more than one player, and never pick one silently.
- **List:** players by name, with their current official category and club, and a name filter that reuses `filterPlayers` (without JavaScript the full list shows). Each row links to the edit page.
- **Validation** is pure (input plus current state in, field errors out) in `src/domain/player-validation.ts`, with messages as Spanish UI copy, so the future CLI that loads players from WhatsApp messages uses the same rules: name required after stripping invisible characters and collapsing spaces, at most 80 code points; the derived slug is not empty; a slug that is taken is not an error but a homonym warning that needs the confirmation above on create; the club, when given, exists. Picking the next free suffix is a pure function too (taken slugs in, slug out).
- **Failures:** a failed validation answers 422 with the typed values and an error summary; a database failure answers 503 with the typed values and a retry message; GET, HEAD and OPTIONS never write. Request handling lives in `src/server/admin/players.ts`, tested with an in-memory repository, like `clubs.ts`.
- If issue 09 is not merged yet, the list says that edits do not show on the public site yet (as the clubs list does).

Category history and positions are issue 12. No CLI in this issue.

**Blocked by:** 08, and PR #33 (shared `slugify` in `src/domain/club-slug.ts`, branch `feat/admin-club-slug`), which must be merged into `feat/d1` first

**Status:** ready-for-agent

- [ ] Admin list of players from D1, with name filter, usable on a phone
- [ ] Create and edit forms; the Slug field is read-only and derived from the name; a posted slug is ignored; editing the name keeps the slug
- [ ] Creating a homonym without the checkbox re-renders the form with the warning, the link to the existing profile and the typed values, and writes nothing
- [ ] Creating a homonym with "Sí, es otra persona" checked creates the player as `<slug>-2`, then `-3` for the next one
- [ ] Two concurrent creates of the same name both succeed with different slugs (unique constraint plus retry; tested with an in-memory repository that simulates the conflict)
- [ ] Renaming a player to another player's name on edit shows a non-blocking warning and saves; the slug is unchanged
- [ ] `slugify` lives in a shared module; club tests still pass
- [ ] Validations are pure functions with their own unit tests (empty name, invisible characters, too long, homonym warning, next free suffix, unknown club)
- [ ] A failed save shows a clear error and a retry, without losing the form contents
- [ ] Only admins can reach the pages and their POSTs; POSTs keep the same-origin rule
- [ ] Checked by hand on `astro dev` against local D1 only

## Comments
