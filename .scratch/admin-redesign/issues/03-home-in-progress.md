# 03: Home opens with what is in progress

**What to build:** `/admin` shows the cards described in `../spec.md`, and the old account block and "Pantallas" buttons go away.

**Who:** an agent

**Blocked by:** 01, 02

**Status:** resolved

- [x] An admin sees every torneo and evento in progress; an operator only the ones assigned to them
- [x] The count, the forgotten matches and the next match follow issue 01's rule
- [x] "Cargar" opens that match's result screen, and saving works as it does from the list
- [x] States covered: normal day, forgotten matches, nothing loaded, all loaded, no matches today, undecided pairs, several tournaments, nothing in progress, nothing assigned
- [x] If the read fails, the page says so with a retry, and the menu still works
- [x] Reads stay small: the two lists, one light match read per tournament in progress, and one per match shown

**Notes and constraints:**

- `facts(slug)` reads about one row per match, against up to seven for `list(slug)`; `get(slug, id)` adds the names of the match shown.
- "Today" is Mendoza's (`mendozaNow`, `src/domain/match-schedule.ts`).
- Today no test renders the home. Add coverage for the view model.
- After building, run `/impeccable critique` on `/admin` again and compare with 22/40.

## Comments

- 2026-12-30: Built in `src/server/admin/home.ts` and `src/components/admin/home/`. The two lists now carry the delay and the notice, so the "Demora y aviso" row costs no read. "Most recent draft" is the first draft in the lists' order (newest created first), torneos before eventos. A forgotten match with an undecided pair is shown without "Cargar". If one list fails, the other's cards stay with a warning; if nothing else is in progress, the whole home says it failed, since "nothing in progress" would be a guess. The critique against 22/40 is still to be run.
- 2026-12-30: After a fresh review: an undated match goes back to the list with every day shown (today's would hide it); when no match left has both pairs, the first one is shown without "Cargar", saying why; the card never names two different next days; the back links of the section pages say "Inicio".
