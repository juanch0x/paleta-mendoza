# 05: Clubs admin screen

**What to build:** The first screen that writes to the database. An admin can list, create and edit clubs. The page renders on demand and is mobile first, comfortable on desktop. Validations are pure functions (input plus current state in, list of errors out), separate from the database access, so the API and a future CLI share them. A failed save shows a clear error with a retry button and keeps what was typed. Deleting clubs is out of scope: clubs are referenced by other tables with `ON DELETE RESTRICT`.

The `clubs` table has no `updated_by`/`updated_at` columns in the model (only matches do), so none are added here.

**Blocked by:** 04

**Status:** resolved

- [x] Admin page lists clubs from D1
- [x] Create and edit forms with server-side validation (slug format and uniqueness, required name, logo path)
- [x] Validations are pure functions with their own unit tests
- [x] A failed save shows a clear error and a retry, without losing the form contents
- [x] Only admins can reach the page and its write endpoints
- [x] Usable on a phone screen

## Comments

- 2026-12-04: Implemented in [PR #32](https://github.com/juanch0x/paleta-mendoza/pull/32), which targets `feat/d1`. Waiting for human review; not resolved until merged.
  - Screens: `/admin/clubes` (list), `/admin/clubes/nuevo` (create), `/admin/clubes/<id>/editar` (edit). All `prerender = false`, behind the Basic Auth + `admins` middleware and its same-origin rule for POST. Plain HTML forms posted to the page itself, then a 303 redirect to the list (POST, redirect, GET); they work without JavaScript. No delete.
  - Validation: pure functions in `src/domain/club-validation.ts` (slug format, length and uniqueness, required name, logo from the allowed list), unit-tested. Request handling in `src/server/admin/clubs.ts`, tested with an in-memory repository: a failed validation answers 422 with the typed values and an error summary; a database failure answers 503 with the typed values and a "try again" message; GET, HEAD and OPTIONS never write. The id is read-only on edit (taken from the URL; a posted `id` is ignored).
  - Logo: chosen from the files already in `public/images/clubs/`, listed in `src/data/club-logos.ts` (a test keeps the list and the folder in sync). Limitation: a club with a new logo needs a commit that adds the file and lists it; there is no upload. Open question for later: upload to R2 if clubs need to add logos without a deploy.
  - Public pages still read `src/data/clubs.ts` (issue 03), so admin edits do not show on the public site yet. The list page says so.
  - Reusable admin components in `src/components/admin/` (layout, text field, button, alert, error summary), using only theme tokens. Status color tokens (`danger`, `success`, `warning` with `-subtle` and `-border`) were added to `global.css` in the same PR.
  - Checked by hand on `astro dev` against local D1 only, with the dev bypass (`admin@example.com`). No remote D1 command was run.

- 2026-12-04: Follow-up [PR #33](https://github.com/juanch0x/paleta-mendoza/pull/33) (club id from the name), targeting `feat/d1`. The create form no longer has an id field. The server derives the id from the name with `slugify` (`src/domain/club-slug.ts`: invisible characters stripped, accents removed, lowercase, other characters become single hyphens, at most 60 code points) and ignores any posted id. A name without letters or digits, or one whose id is already taken ("Ya existe un club con un nombre equivalente"), is a field error on the name. A small script imports the same `slugify` to preview the id while typing; without JavaScript a note says the id is generated on save. Edit is unchanged (id read-only, from the URL).
  - **Logo upload: deferred.** No new clubs are expected soon, so new logos keep going through a commit (file in `public/images/clubs/` plus an entry in `src/data/club-logos.ts`). The planned approach, if it is ever needed, is storing the image in D1 as a BLOB and serving it from `/media/<id>`, because R2 likely needs a payment card on the account. `logo_path` stays a string column, so pointing it at `/media/<id>` is a drop-in change with no migration of the clubs table.
- 2026-12-18 (resolved, PR #32, merged 2026-12-04): the clubs admin screen is merged. The status had been left stale.
