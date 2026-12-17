# 29: Measure rows read by the tournament endpoint

**What to build:** A measurement, not a feature: how many D1 rows one `/api/torneos/<slug>.json` request reads for a tournament of real size, and from it the daily reads on tournament day with 120-second polling. Then a decision on caching, recorded here. Decisions: spec "Decisions for the live federation tournament", "Reads before caching" (owner, 2026-12-11).

- **Prefer existing traffic:** read `rowsRead` for the endpoint from D1 analytics (or Workers analytics) of requests already made on the preview database (the dress rehearsal, hand checks), instead of making new ones.
- **If new requests are needed:** the owner runs them, capped at 20 requests in all, against the preview database, on a tournament with as many pairs and matches as a real federation tournament. Count and record them here.
- Record: rows read per request (p50 and highest), the tournament's size (pairs, matches), the live-dot endpoint's rows per request, and an estimate for a tournament day (open tabs × 30 requests an hour × hours) next to the 5M rows a day of D1 Free, account-wide and shared with production.
- **Decide** with the owner: no cache, a short `Cache-Control` on the endpoint, or another option. Record the decision and open an issue for it if code is needed.

**Who:** the owner runs the measurement (an agent may prepare the analytics query or script, but never runs remote commands against the D1 databases).

**Blocked by:** 28

**Status:** ready-for-human

- [ ] Rows read per endpoint request recorded, with the tournament size and the number of requests used (20 at most if new ones were made)
- [ ] Rows read per live-dot request recorded
- [ ] Tournament-day estimate written next to the 5M rows a day limit
- [ ] Caching decision recorded here, with a follow-up issue if it needs code

**Out of scope:**

- Implementing any cache (a follow-up issue if the decision calls for it).
- Load testing.

**Notes and constraints:**

- **Production database.** Measure on the preview database. Agents never run remote commands against the D1 databases; the read budget is account-wide, so every extra request counts against production too.
- 2026-12-17 (from the issue 28 resilience review): also measure Worker requests, not only D1 rows. Since issue 28 the header live dot calls `/api/torneo-en-juego.json` (at most about once a minute per tab), and every call is a Worker request against the free plan's 100k a day, shared with admin, `/api/torneos/*` and the SSR pages. During the dress rehearsal, read the daily request count in the Cloudflare dashboard next to the D1 rows, and consider a notification at about 70% of 100k.
