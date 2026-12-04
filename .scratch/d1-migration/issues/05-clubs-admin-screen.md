# 05: Clubs admin screen

**What to build:** The first screen that writes to the database. An admin can list, create and edit clubs. The page renders on demand and is mobile first, comfortable on desktop. Validations are pure functions (input plus current state in, list of errors out), separate from the database access, so the API and a future CLI share them. A failed save shows a clear error with a retry button and keeps what was typed. Deleting clubs is out of scope: clubs are referenced by other tables with `ON DELETE RESTRICT`.

The `clubs` table has no `updated_by`/`updated_at` columns in the model (only matches do), so none are added here.

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] Admin page lists clubs from D1
- [ ] Create and edit forms with server-side validation (slug format and uniqueness, required name, logo path)
- [ ] Validations are pure functions with their own unit tests
- [ ] A failed save shows a clear error and a retry, without losing the form contents
- [ ] Only admins can reach the page and its write endpoints
- [ ] Usable on a phone screen

## Comments
