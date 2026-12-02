# 05: Event link in the site menu

**What to build:** The site header shows a link for each event with `enMenu: true`, labeled with its `nombreMenu`, on desktop and mobile. Setting `enMenu: false` hides it. Existing conditional links (the `/torneo` shortcut and statistics) are unchanged. See the spec at `.scratch/torneo-nucleo-gye/spec.md`.

**Blocked by:** 03

**Status:** ready-for-agent

**Suggested agent:** Codex (or Claude Haiku)

- [ ] With `enMenu: true` a "Núcleo GYE" link appears on desktop and mobile and opens `/eventos/nucleo-gye-2026/`
- [ ] With `enMenu: false` the link disappears
- [ ] Existing conditional links behave as before
