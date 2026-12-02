# 03: First event live at /eventos/<slug>

**What to build:** Tracer bullet for events. A versioned, Zod-validated event registry declares Torneo Núcleo GYE. Its fields are `slug` `nucleo-gye-2026`, `nombre`, `nombreMenu`, `club` (GyE), `puntuacion` `{ mejorDe: 1, tantos: [21] }`, `enMenu`, `categorias` (Núcleo A, Núcleo B, Goma) and `fuente` (`{ tipo: "sheet", parejasUrl, partidosUrl, estadoUrl? }` or `{ tipo: "archivo" }`). A configurable scoring rule implements "best of N with per-set targets": the set winner reaches exactly the target, the loser stays below it, and the match ends at a majority of sets. A static route generated from the registry renders the existing tournament view from the event's sheet. It uses the event's scoring rule, the event's category order, and the event's name and logo in the header. `/torneo` is untouched. See the spec at `.scratch/torneo-nucleo-gye/spec.md`.

**Blocked by:** 01

**Status:** ready-for-agent

**Suggested agent:** Claude Sonnet

- [ ] Config schema rejects duplicate slugs, unknown clubs, `tantos` length different from `mejorDe`, and `tipo: "sheet"` without the required URLs; the build fails on an invalid config
- [ ] Scoring rule tests (one set to 21): `21-15`, `0-21`, `21-20` are valid; `22-20`, `21-21`, `20-18`, `2115`, `21-` and two sets are rejected
- [ ] Scoring rule test (best of 3 to 21, 21, 15): the match ends once the majority is reached
- [ ] `/eventos/nucleo-gye-2026` shows "¿Cuándo juego?", standings and matches per category and zone, reading from the sheet
- [ ] Categories appear as Núcleo A, Núcleo B, Goma; federation category order is unchanged
- [ ] Standings order by wins, then points difference
- [ ] The delay/message notice works from the event's `estado` tab when `estadoUrl` is set
- [ ] Event and federation client caches never collide
- [ ] `/torneo` keeps working at the same time
- [ ] Sheet URLs may be placeholders until ticket 06 publishes the tabs
