# Núcleo GYE 2026: sheet snapshot

A copy of the three tabs of the live Google Sheet behind `/eventos/nucleo-gye-2026`, downloaded on 2026-12-18 through the same gviz CSV URLs that `src/data/events.ts` uses. Before this snapshot, the sheet was the only copy of the event's data. It is the source for the phase 5 import if the sheet changes or is lost.

- `parejas.csv`: 19 pairs.
- `partidos.csv`: 30 matches (ids 1 to 30), all with results.
- `estado.csv`: empty.
- `evento.json`: the evento's details the import needs beyond the sheet (slug, name, club, categories in `events.ts` order with their scoring). Written by hand for issue 33, not downloaded.
