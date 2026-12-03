# Spec: Events (non-federation tournaments), starting with Torneo Núcleo GYE

**Status:** ready-for-agent

## Problem Statement

The site can follow one federation tournament at a time, and its setup is tied to deploy-time environment variables and a config with one club's details written into the code. Now a separate, non-federation tournament is coming up: Torneo Núcleo GYE, on Friday 2026-12-04 from 18:00 and Saturday 2026-12-05 from 10:00. It has three categories (Núcleo A, Núcleo B and Goma), five groups of pairs and 25 round-robin matches, each played as a single set to 21.

Players and families need to follow it from their phones: when they play, results, standings and the schedule. Today the site has no place for it:

- It cannot be shown next to a federation tournament without replacing it.
- Its scoring (one set to 21) is rejected by the current result validation, which only accepts federation sets to 12 and 7.
- One mistyped result in the sheet takes down the whole tournament page for everyone.
- Once the event ends, nothing keeps its data on the site. The URL printed on the QR codes would break when the sheet goes away.

## Solution

Add **events**: tournaments that are not part of the federation and live under their own permanent URL, `/eventos/<slug>`, with an agenda at `/eventos/<slug>/agenda`. Each event is declared in a versioned, validated config. The config sets its name, menu label, host club, scoring rule, category order, whether it appears in the menu, and where its data comes from.

While the event is live, the data comes from a Google Sheet that organizers edit directly, with the same tabs and columns as federation tournaments. Results show up without a rebuild. The scoring rule is configurable per event. Federation tournaments keep their current rule and behavior.

A mistyped result no longer breaks the page, for events or for federation tournaments. That match is shown in red with the text "Error de carga" and left out of the standings until someone fixes it.

After the event, a later delivery archives it to static data. The same URL keeps working, so the printed QR codes stay valid.

## User Stories

1. As a player, I want to scan a QR code at the venue and land directly on the event page, so that I don't have to search the site.
2. As a player, I want to type my name in "¿Cuándo juego?" and see my upcoming matches, so that I know when and against whom I play.
3. As a player, I want to see every match of my category grouped by zone, so that I understand my group's fixture.
4. As a player, I want to see the standings of my zone, so that I know where my pair stands.
5. As a player, I want standings ordered by matches won minus matches lost, then sets won minus sets lost, then points for minus points against, so that the table reflects how this event is decided.
6. As a player, I want results shown as a single set (e.g. 21-15), so that they match how we actually play.
7. As a player, I want to see categories in the event's own order (Núcleo A, Núcleo B, Goma), so that the page follows how the organizers present the tournament.
8. As a player, I want to see the zone label as "Zona A" and "Zona B", consistent with the rest of the site, so that the interface stays familiar.
9. As a family member, I want a day-by-day agenda for Friday and Saturday, so that I can plan when to be at the venue.
10. As a family member, I want estimated times to reflect any delay announced by the organizers, so that I don't arrive too early or too late.
11. As a family member, I want to read an important message from the organizers at the top of the page, so that I learn about changes (court, schedule) in time.
12. As an older user on a phone, I want an error on a match to be shown with text and not only color, so that I can understand it without relying on color perception.
13. As a visitor, I want a link to the event in the site menu while it is running, so that I can find it without the QR code.
14. As a visitor, I want the event to use the host club's (GyE) logo and name, so that I recognize it.
15. As a visitor, I want the federation tournament page to keep working while the event is live, so that following one does not hide the other.
16. As an organizer, I want to load results by typing `21-15` in the sheet's `sets` column, so that updating is as easy as it is today.
17. As an organizer, I want a mistyped result to affect only that match, so that one typo doesn't take down the page during the event.
18. As an organizer, I want a mistyped result to be clearly flagged on the page as "Error de carga", so that I notice and fix it quickly.
19. As an organizer, I want a flagged match to be excluded from standings until fixed, so that the table never shows wrong numbers.
20. As an organizer, I want to announce a delay in minutes and a message in the `estado` tab, so that everyone sees updated estimated times.
21. As an organizer, I want to add playoff matches later as new rows referencing group results or other matches, so that the format can evolve without code changes.
22. As an organizer, I want results of a federation tournament with a typo to also show "Error de carga" on that match only, so that the same safety applies there.
23. As the site maintainer, I want to declare an event in a versioned config file instead of environment variables, so that adding or changing an event does not require touching deploy settings.
24. As the site maintainer, I want the event config to be validated at build time, so that a broken config fails the build instead of a live page.
25. As the site maintainer, I want the event name and menu label to be editable in the config, so that renaming is a one-line change.
26. As the site maintainer, I want the slug defined in the config, so that the URL is explicit and reviewed (knowing that changing it breaks printed QR codes).
27. As the site maintainer, I want to express scoring as "best of N sets, with a target per set", so that future events with other formats need only configuration.
28. As the site maintainer, I want to show or hide the menu link with a config flag, so that I can turn it off with a small commit after the event.
29. As the site maintainer, I want the event's data source to be switchable between "sheet" and "archive" in the config, so that the same URL survives archiving.
30. As the site maintainer, I want federation scoring and category ordering to stay exactly as they are, so that this change does not put the federation tournament at risk.
31. As the site maintainer, I want events to never appear in player statistics or player pages, so that federation data stays clean.
32. As the site maintainer, I want event and federation caches to be independent, so that one tournament never shows the other's cached data.

## Implementation Decisions

**Events as a new concept, alongside the active federation tournament**
- An **event** is a tournament that is not part of the federation. It is identified by a slug and declared in a versioned, Zod-validated event registry in the repo. No environment variables are used for events.
- Event config fields:
  - `slug`: permanent; it is printed in QR codes.
  - `nombre`
  - `nombreMenu`
  - `club`: one of the existing club ids.
  - `puntuacion`
  - `enMenu`: boolean.
  - `categorias`: ordered list of category names, used for display order.
  - `fuente`
- `fuente` is a discriminated union:
  - `{ tipo: "sheet", parejasUrl, partidosUrl, estadoUrl? }`
  - `{ tipo: "archivo" }`: rendering from the archive belongs to the follow-up delivery. The schema already reserves the variant.
- Schema validation rejects:
  - duplicate slugs
  - unknown clubs
  - a scoring rule whose list of targets does not match its number of sets

**Configurable scoring (events only)**
- `puntuacion` is `{ mejorDe: number, tantos: number[] }`. The first event uses `{ mejorDe: 1, tantos: [21] }`.
- Rule semantics:
  - In each set, the winner reaches exactly that set's target and the loser stays below it.
  - The match ends when one side wins the majority of `mejorDe` sets, with no extra sets after that.
  - No win-by-2, no point caps, no draws.
- Federation tournaments keep their current fixed rule (2 or 3 sets: 12, 12, then 7). They are not migrated to the configurable rule.
- The tournament loader receives the scoring rule as a parameter. Federation callers pass the existing rule and events pass their configured one. There is one parsing path, not two.

**Tolerant results (shared with federation)**
- A `sets` value that does not satisfy the scoring rule no longer makes the whole load fail. The match is loaded with an "invalid result" marker that keeps the raw value.
- Structural problems still fail the load as today: missing headers, missing required fields, duplicate ids, unknown pair ids, bad dates or times.
- Standings ignore invalid matches.
- Match views (the main tournament view and the agenda) render invalid matches in red with the visible text "Error de carga". This applies to both federation tournaments and events.

**Routes and views**
- New static routes: `/eventos/<slug>` and `/eventos/<slug>/agenda`, generated from the event registry. There is no `/eventos` index page.
- Both reuse the existing React islands: the active tournament view and the agenda.
- The shared tournament header stops reading the federation config directly. It receives identity (name, logo) and navigation links (main view and agenda) as props, so events link to their own pages and not to `/torneo`.
- Category display order comes from the event's `categorias` when present. Federation ordering is unchanged.
- Standings ordering reuses the existing logic (matches won minus matches lost, then sets won minus sets lost, then points for minus points against). With a single set, the set difference equals the match difference.
- The `estado` tab is reused through the existing optional status loading. A missing or broken `estado` simply shows no notice.
- Client cache keys are derived from the source URLs, so event and federation data never collide.

**Menu**
- The site header shows a link for each event with `enMenu: true`, labeled with `nombreMenu`, on desktop and mobile. Existing conditional links are unchanged.

**Data contract (sheet)**
- Same tabs and columns as federation tournaments: `parejas`, `partidos`, `estado`. The extra plain-text helper columns in `partidos` (`dia`, `equipo_a`, `equipo_b`) are ignored by the site.
- The pair stays the unit (`Pareja` with two player names). Players are not linked to the player registry.
- Zone values are `A` and `B`. Pair ids follow `[CATEGORY][ZONE]-n`: `N1` = Núcleo A, `N2` = Núcleo B, `G` = Goma.

## Testing Decisions

- Good tests exercise external behavior through the highest available seam: given CSV text and a scoring rule, what tournament comes out. They don't assert on internal helpers or intermediate structures. Tests use realistic rows taken from the event's data.
- **Seam 1 (primary), the tournament loader** (CSV text plus scoring rule in, resolved tournament out):
  - `21-15`, `0-21` and `21-20` are valid for one set to 21.
  - `22-20`, `21-21`, `20-18`, `2115`, `21-` and two sets are each loaded as "invalid result" without breaking other matches.
  - Federation results such as `12-7 12-8` and `12-10 8-12 7-5` stay valid, and invalid federation results are flagged the same way.
  - Structural errors still fail the load.
  - `G:`/`P:` references still resolve.
  - A multi-set config (e.g. best of 3 to 21, 21, 15) ends the match once the majority is reached.
  - Prior art: the existing active tournament loader and CSV parsing tests.
- **Seam 2, the event config schema**: a valid event parses, and duplicate slugs, unknown clubs, a `tantos` length that does not match `mejorDe`, and missing sheet URLs for `tipo: "sheet"` are rejected. Prior art: the club tests and other schema-backed data tests.
- **Seam 3, standings**: invalid matches are excluded, and with single-set results the order is match difference, then points for minus points against. Prior art: the existing standings tests.
- **Seam 4, one render test**: an invalid match renders the visible text "Error de carga". Prior art: the tournament status notice component test.
- Not covered by automated tests: Astro routes, header link and the sheet wiring. They are checked by a production smoke test before the event:
  - enter a valid and an invalid result
  - check the page, standings and agenda
  - clear both results
  - scan the QR code on a phone

## Out of Scope

- **Static archive of events.** A freeze variant that writes the event to its own location (separate from federation archives and never in the federation archive registry), skips player registry linking, and lets `fuente: { tipo: "archivo" }` render the same URL from static data. This is a follow-up delivery after the event.
- Player statistics, player registry linking, and any appearance in statistics or player pages.
- `/eventos` index page.
- PDF export for events.
- Migrating federation scoring to the configurable rule.
- Win-by-2, point caps, draws or any scoring beyond "best of N with per-set targets".
- Hiding the menu link automatically by date.
- Sheet diagnostics for events.

## Further Notes

- Deadline: in production by Thursday 2026-12-03 at noon (earlier if possible). The event starts Friday 2026-12-04 at 18:00.
- The sheet `NUCLEO-GYE-DEC-2026` (id `1j63ZQq5ECdVP3TyLNAaDUl6tiKLXeGzmKciQkhiUGZ4`) was loaded on 2026-12-02 from the organizer's Excel export with 16 pairs and 25 matches, through the `paleta-bot` service account. Its `_referencia` tab documents the id convention and the `21-15` result format for organizers.
- Pending human step: publish the `parejas`, `partidos` and `estado` tabs to the web as CSV and add the URLs to the event config.
- Once the QR code is printed, the slug `nucleo-gye-2026` must not change.
- The audience is mostly older adults on phones. Labels must be explicit, and status must never be conveyed by color alone.
