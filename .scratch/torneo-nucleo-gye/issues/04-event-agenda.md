# 04: Event agenda at /eventos/<slug>/agenda

**What to build:** The day-by-day agenda for an event (Friday and Saturday for Núcleo GYE), with estimated times and the status notice. The shared tournament header stops reading the federation config directly. It receives identity (name, logo) and navigation links (main view, agenda) from its caller, so the event page and its agenda link to each other and `/torneo` keeps its own links. See the spec at `.scratch/torneo-nucleo-gye/spec.md`.

**Blocked by:** 03

**Status:** ready-for-agent

**Suggested agent:** Antigravity

- [ ] `/eventos/nucleo-gye-2026/agenda` shows both days with estimated times and the status notice
- [ ] The event header links between the event page and its agenda, never to `/torneo`
- [ ] `/torneo` and `/torneo/agenda` headers look and link exactly as before
- [ ] Invalid results show "Error de carga" in the event agenda (once 02 is merged)
