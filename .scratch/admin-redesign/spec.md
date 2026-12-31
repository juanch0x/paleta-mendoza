# Admin redesign

Give the admin panel a clear hierarchy and make it feel like one application. The work goes one screen at a time: diagnose, look at options, fix, then move to the next screen. Product context: `PRODUCT.md`.

**Screens:** 1. home and the panel's shell (this spec) · 2. `/admin/torneos` (diagnosed, to be rechecked) · then the remaining ones, top-down.

## Decisions for the home and shell (owner, 2026-12-30)

- **The home stays** for both roles and opens with what is in progress. An operator is not sent straight to the matches, because they may have several torneos or eventos.
- **One card per torneo or evento in progress**, torneo first:
  1. Name, "Torneo en curso · club" or "Evento en curso · club", and "Hoy: 3 de 7 partidos con resultado". When every result of today, or of the whole tournament, is loaded, it says so; for a complete tournament the admin also gets a link to its screen, where "Terminar torneo" is.
  2. Only when there are forgotten matches: "Quedó 1 partido sin cargar" (danger tone) with the oldest one; with several, also "Ver los N sin cargar", the list with all of them.
  3. "Próximo a cargar": one match, with time, category and both pairs. The whole row links to its result screen, and "Cargar" has the shape of a button. On a later day it is "Próximo partido" and its link is plain. A match without both pairs links to its edit screen, "Elegir parejas".
  4. The rows "Ver todos los partidos" and "Demora y aviso", with its current state.
- **Order decides, not the clock.** Matches often start one or two hours late and no start or end time is stored. There is one court and matches are played one at a time, so a match without a result is **forgotten** only if:
  - its day is before today (Mendoza), or
  - a later match of the same tournament already has a result.
  - A match with no date is never forgotten.
- The home and the matches list use the same rule.
- The home is titled "Inicio" in every state, as in the menu, and is read again when its user comes back to it after five minutes or more.
- **Known limit:** on a day when nothing is loaded there is no warning until the next day. "0 de 7" and "Próximo a cargar" cover it.
- **Fixed menu in the whole panel:** a bottom bar on phones (Inicio, Torneos, Eventos, Más) and a sidebar on desktop. Every entry has an icon and its label.
- **"Más"** (phones, both roles): Jugadores, Clubes and Operadores for the admin; the account and "Cerrar sesión" for both.
- **Panel header:** the site name goes to `/admin`, and "Ver el sitio" is the one way out. No live dot and no public menu.
- **No theme switch in the panel.** It follows the theme chosen on the site, or the system's.
- **Start and finish** ("Empezar torneo", "Terminar torneo") leave the bar fixed to the bottom, where the menu goes, and move into the tournament screen.

Rejected: listing up to three pending matches (too long on a phone), showing only a count (one more step in the most repeated task), and adding the loaded delay to the clock (depends on someone keeping it up to date).

## Assumptions to confirm while building

- With nothing in progress, the admin sees the most recent draft torneo with "Seguir preparándolo"; an operator sees a message.
- A next match whose pairs are not both decided cannot take a result. The home skips it and offers the first one of the same day that can. If none of that day can, it shows the first one with "Elegir parejas": it never passes over a day.
- If today has no matches, the card says so and gives the next match's day.

## Out of scope

- Letting operators edit pairs while a tournament is in progress. The owner wants it, as a separate permissions change.
- The public header and footer (known defects: header overflow at 640 to 750px, footer cut off at 640 to 900px).
- Redesigning the inner screens beyond the new shell.
- Failed sign-out looking successful (`src/server/auth/pages.ts`): separate fix.
