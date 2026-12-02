# 06: Publish the sheet and go live

**What to build:** The event is live in production by Thursday 2026-12-03 at noon. The `parejas`, `partidos` and `estado` tabs of the `NUCLEO-GYE-DEC-2026` sheet are published to the web as CSV, the URLs go into the event config, the site is deployed, and a smoke test is run in production. The sheet was already loaded on 2026-12-02 from the organizer's Excel export (16 pairs, 25 matches).

**Blocked by:** 02, 03, 04, 05

**Status:** ready-for-human

- [ ] Sheet shared as "anyone with the link can view" (no "publish to web" needed with the gviz URL format)
- [x] CSV URLs added to the event config (gviz format, derived from the sheet id)
- [x] Set `enMenu: true` for the event
- [ ] Fresh-context review of the full diff before the PR
- [ ] Deployed to production
- [ ] Smoke test: enter a valid result (`21-15`) and an invalid one (`2115`); check the event page, standings and agenda; clear both
- [ ] Menu link visible on mobile and desktop
- [ ] QR code generated from `/eventos/nucleo-gye-2026/` and scanned on a phone
