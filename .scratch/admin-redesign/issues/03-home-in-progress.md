# 03: Home opens with what is in progress

**What to build:** `/admin` shows the cards described in `../spec.md`, and the old account block and "Pantallas" buttons go away.

**Who:** an agent

**Blocked by:** 01, 02

**Status:** ready-for-agent

- [ ] An admin sees every torneo and evento in progress; an operator only the ones assigned to them
- [ ] The count, the forgotten matches and the next match follow issue 01's rule
- [ ] "Cargar" opens that match's result screen, and saving works as it does from the list
- [ ] States covered: normal day, forgotten matches, nothing loaded, all loaded, no matches today, undecided pairs, several tournaments, nothing in progress, nothing assigned
- [ ] If the read fails, the page says so with a retry, and the menu still works
- [ ] Reads stay small: the two lists, one light match read per tournament in progress, and one per match shown

**Notes and constraints:**

- `facts(slug)` reads about one row per match, against up to seven for `list(slug)`; `get(slug, id)` adds the names of the match shown.
- "Today" is Mendoza's (`mendozaNow`, `src/domain/match-schedule.ts`).
- Today no test renders the home. Add coverage for the view model.
- After building, run `/impeccable critique` on `/admin` again and compare with 22/40.
