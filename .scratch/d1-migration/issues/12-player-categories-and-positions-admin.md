# 12: Category history and positions in the players admin

**What to build:** On the player edit page, the admin records promotions, demotions and the position of each season. Same pattern as issue 11: native forms, POST then 303 back to the edit page with a saved message, no JavaScript required, mobile first, pure validations shared with the future CLI.

**Delete is allowed here** (owner decision, 2026-12-04). The admin can edit and delete any category history row and any position row. This is an exception to the rule that only matches can be deleted. Reason: these rows are leaves (nothing references them, so no `RESTRICT` FK is involved), and a row added by mistake, such as a duplicate category entry, would otherwise show a fake promotion or demotion forever. Players themselves still cannot be deleted. Each delete is a small POST form with a confirmation step that works without JavaScript (for example a "¿Borrar esta fila?" page or a confirm checkbox), then a 303 back to the edit page.

**Categorías** section:

- Lists the history oldest first: "Desde" (DD/MM/AAAA), "Categoría", and the derived change from issue 07 ("Ascenso", "Descenso", nothing for the first row).
- "Agregar categoría": a date input "Desde" and a select of the D1 categories in `sort_order`.
- Each row has an edit form that can change its date and its category, and a delete action. The row is identified by its current `since` (sent as a hidden field), since (`player_id`, `since`) is the key.

**Posiciones** section:

- Lists one row per year, newest first: "Año", "Posición" (Delantero / Zaguero).
- "Agregar posición": year and a select with `delantero` / `zaguero` (shown as "Delantero" / "Zaguero"). Each row's position can be edited or deleted; the year is the key and stays on edit.

**Validation** (pure, in `src/domain/player-validation.ts` next to issue 11's rules):

- Category entry: the date is a real calendar date `YYYY-MM-DD`; the category exists; no other entry of this player has the same date; after the change (add, edit or delete), no two consecutive entries have the same category (that would be neither a promotion nor a demotion). A delete that would leave two equal neighbours is refused with a message that says which row to fix first.
- Position: the year is an integer from 2000 to 2100; no other position for that year; the position is `delantero` or `zaguero`.

Errors keep the typed values (422); a database failure answers 503 with a retry; the other forms on the page keep working.

**Blocked by:** 11

**Status:** resolved

- [ ] The edit page lists the category history with the derived Ascenso / Descenso label, and the positions per year
- [ ] Add, edit (including its date) and delete a category entry; add, edit and delete a position
- [ ] Delete needs a confirmation step and works without JavaScript; deleting a row that does not exist answers 404 and writes nothing
- [ ] The player itself has no delete action
- [ ] Validations are pure functions with unit tests: invalid date, unknown category, duplicate date, same category as the neighbouring entry (on add, edit and delete), year out of range, duplicate year, invalid position
- [ ] A failed save shows a clear error and a retry, without losing what was typed
- [ ] Request handling tested with an in-memory repository; GET never writes
- [ ] Usable on a phone; checked by hand on `astro dev` against local D1 only

## Comments

- 2026-12-08: Implemented in [PR #41](https://github.com/juanch0x/paleta-mendoza/pull/41) (targets `feat/d1`). Decisions the issue left open: forms post to their own routes (`/admin/jugadores/<slug>/categorias`, `/posiciones`) and a refused or failed save renders the whole edit page; delete confirmation is a GET page (`.../borrar?desde=` / `?anio=`) whose button posts, and it shows the consecutive-category refusal upfront; the refusal names the later row of the clashing pair; the rule checks the whole history after the change (no existing data breaks it); a successful save redirects without a `#section` fragment so the notice's autofocus works; dates use a native date input, so a browser drops an impossible typed date instead of keeping it; the history date has no year range (positions do: 2000 to 2100). No migration.
- 2026-12-08: Redesigned on the owner's request (same PR). Category and position are now fields of the player edit form (Categoría, Desde, Posición, one "Guardar cambios"), and the history rows are written behind the scenes in one D1 batch with the player. The per-row editor, its add/edit/delete forms, the confirm-delete pages and the `categorias` / `posiciones` routes are gone. A change of category or position asks for confirmation (native `<dialog>`, or a server confirmation page without JavaScript). `positionIn` now returns the latest position with `year <= anio` ("from this year on"). Decisions the redesign left open: a future Desde is refused; a date-only change needs no confirmation; a position set back to last year's value deletes this year's row (like the category revert); on create the fields need no confirmation; a revert with a different date is recorded as a new row, not a revert.
- 2026-12-08: Review fixes (same PR). Desde now loads the latest category row's date, so changing it to any other date (today included) corrects that row; choosing another category moves it to today with JavaScript. The confirmation says "Vas a deshacer el cambio a …" for a revert and "Vas a corregir el registro del …" when the latest row changes category on its own date. A create writes the first rows only to the player it inserted (it used to write them to an existing player with the same slug and no rows). A save whose latest category row or position row changed since it was read fails without writing.
- 2026-12-08: Simplified on the owner's request (same PR). The Desde field is gone: a category change is dated today (Mendoza). A change inserts a row from today; if the latest row is already from today it is updated instead, and going back to the category before it deletes it (same-day undo); a change back on a later day is a new row. Older rows are never touched; the stale-row guard and the create fix stay. There is no date-only correction and no history screen: the owner corrects old rows by hand in D1 (a later version may add a screen). The first category row and the first position row now hold from the beginning (`categoryOn`, `positionIn`), so only later rows mark a change; the player-registry diagnostic only lists players without any rows. The HTML comparison of the public pages showed no difference on local D1 (every first row there is from 2026-01-01 or the 2026 season, and every archived tournament is from 2026).
- 2026-12-08: Review fixes (same PR). A confirmation holds only for the day it was planned on: the dialog and the no-JS page post `hoy`, and a confirmed save whose `hoy` is missing or is not the server's today writes nothing and asks again from today's plan (a same-day undo confirmed before midnight, or a position confirmed on Dec 31). A first category or position says "También cuenta para los torneos anteriores." in the confirmation and the field hint. Tests pin the "first row holds from the beginning" decision in the archive validation and the annual tables, and that a `since` posted by an old cached form is ignored.

Resolved 2026-12-08: merged as PR #41. No migration and no production steps. Category changes are dated today, the first row holds from the beginning, and there is no history-edit UI (old rows are fixed by hand; a v2 may add a screen).
