# 07: Static archive for events

**What to build:** After the event, its data stays on the site without the sheet. A freeze variant for events fetches the CSVs, resolves matches, validates with the event's scoring rule, and writes the event (data plus source CSVs and the scoring rule) to its own location, separate from federation archives. It skips player registry linking and never touches the federation archive registry, which feeds statistics and player pages. Setting `fuente: { tipo: "archivo" }` makes the same `/eventos/<slug>` page and agenda render from static data, so printed QR codes keep working. Out of scope for the live delivery; see the spec at `.scratch/torneo-nucleo-gye/spec.md`.

**Blocked by:** 03, 04

**Status:** wontfix

**Suggested agent:** to be decided after the event

- [ ] The event freeze writes the archive to the events location and nothing under federation archives
- [ ] It fails if any `G:`/`P:` reference is unresolved or any result is invalid
- [ ] Player names are not checked against the player registry
- [ ] Statistics and player pages are unaffected
- [ ] With `fuente.tipo === "archivo"`, the event page and agenda render with no network fetch
- [ ] The build fails if an event is set to `archivo` and its archive is missing

## Comments

- 2026-12-18: Won't fix. Superseded by the D1 migration, phase 5: the event is imported into D1 as a finished evento ([33](../../d1-migration/issues/33-import-nucleo-gye.md)), and `/eventos/nucleo-gye-2026` and its agenda read it from D1 at the same URLs ([34](../../d1-migration/issues/34-event-pages-on-d1.md)), so the printed QR codes keep working with no static archive. The sheet's data is kept in `.scratch/d1-migration/research/nucleo-gye-2026-snapshot/`.
