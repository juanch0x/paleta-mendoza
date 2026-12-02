# 02: A mistyped result shows "Error de carga" on that match only

**What to build:** Today one unparseable `sets` cell makes the whole tournament fail to load ("No pudimos cargar el torneo"). Instead, that match is loaded with an invalid-result marker that keeps the raw value. It renders in red with the visible text "Error de carga" in the main tournament view and in the agenda, and standings ignore it until it is fixed. The rest of the page works normally. This applies to federation tournaments now and to events once ticket 03 lands. Structural problems still fail the load as today. See the spec at `.scratch/torneo-nucleo-gye/spec.md`.

**Blocked by:** 01

**Status:** resolved

**Suggested agent:** Claude Sonnet

- [x] An invalid `sets` value is loaded as an invalid result instead of failing the load
- [x] Structural errors (missing headers or required fields, duplicate ids, unknown pair ids, bad date/time) still fail the load
- [x] Invalid matches show "Error de carga" as text (not only color) in the main view and the agenda
- [x] Standings exclude invalid matches
- [x] Loader tests: one invalid row among valid ones; federation results `12-7 12-8` and `12-10 8-12 7-5` stay valid; structural errors still throw
- [x] Standings test: invalid matches are excluded
- [x] Render test: an invalid match shows "Error de carga"
- [ ] Verified manually on `/torneo` with a mistyped result (pending, needs live sheet)
