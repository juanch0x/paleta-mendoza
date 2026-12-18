# 29: Measure rows read by the tournament endpoint

**What to build:** A measurement, not a feature: how many D1 rows one `/api/torneos/<slug>.json` request reads for a tournament of real size, and from it the daily reads on tournament day with 120-second polling. Then a decision on caching, recorded here. Decisions: spec "Decisions for the live federation tournament", "Reads before caching" (owner, 2026-12-11).

- **Prefer existing traffic:** read `rowsRead` for the endpoint from D1 analytics (or Workers analytics) of requests already made on the preview database (the dress rehearsal, hand checks), instead of making new ones.
- **If new requests are needed:** the owner runs them, capped at 20 requests in all, against the preview database, on a tournament with as many pairs and matches as a real federation tournament. Count and record them here.
- Record: rows read per request (p50 and highest), the tournament's size (pairs, matches), the live-dot endpoint's rows per request, and an estimate for a tournament day (open tabs × 30 requests an hour × hours) next to the 5M rows a day of D1 Free, account-wide and shared with production.
- **Decide** with the owner: no cache, a short `Cache-Control` on the endpoint, or another option. Record the decision and open an issue for it if code is needed.

**Who:** the owner runs the measurement (an agent may prepare the analytics query or script, but never runs remote commands against the D1 databases).

**Blocked by:** 28

**Status:** ready-for-human

- [x] Rows read per endpoint request recorded, with the tournament size and the number of requests used (20 at most if new ones were made)
- [x] Rows read per live-dot request recorded
- [x] Tournament-day estimate written next to the 5M rows a day limit
- [ ] Caching decision recorded here, with a follow-up issue if it needs code

**Out of scope:**

- Implementing any cache (a follow-up issue if the decision calls for it).
- Load testing.

**Notes and constraints:**

- **Production database.** Measure on the preview database. Agents never run remote commands against the D1 databases; the read budget is account-wide, so every extra request counts against production too.
- 2026-12-17 (from the issue 28 resilience review): also measure Worker requests, not only D1 rows. Since issue 28 the header live dot calls `/api/torneo-en-juego.json` (at most about once a minute per tab), and every call is a Worker request against the free plan's 100k a day, shared with admin, `/api/torneos/*` and the SSR pages. During the dress rehearsal, read the daily request count in the Cloudflare dashboard next to the D1 rows, and consider a notification at about 70% of 100k.
- 2026-12-18 (agent, measured locally at the owner's request): measured on a local in-memory D1 (Miniflare, `remoteBindings: false`), not on the preview database, so it used none of the shared budget and made no remote requests. The tournament was a copy of the biggest real archive, Clausura Regatas 2026 (4 categories, 7 groups, 31 pairs, 61 matches; read from `b1bda0c~1:src/data/torneos/archivos/clausura-regatas-2026.json`), set to `in_progress` with 40 matches played. Each figure is from 5 requests, all identical, so p50 equals max.
  - `/api/torneos/<slug>.json`: **281 rows**, one batch of 3 statements (tournament + club 2, pairs + category + players 156, matches + category 123). About 5 × pairs + 2 × matches + 3. A finished tournament of the same size reads 283.
  - `/torneos/<slug>/` page shell: **63 rows**, one summary statement.
  - `/api/torneo-en-juego.json`: **1 row** with a tournament in progress, **0** with none, through `tournaments_single_in_progress`.
  - `EXPLAIN QUERY PLAN`: every table goes through an index, with no full scans. The pairs query sorts in a temporary B-tree.
  - Estimate, an upper bound (JSON 30 requests per hour per tab, live dot at its ceiling of 60 per hour per tab):

    | Scenario | D1 rows (of 5M a day) | Worker requests (of 100k a day) |
    |---|---|---|
    | 5 tabs × 10 h | ≈424.5k (8.5%) | 4,500 (4.5%) |
    | plus 50 tabs × 1 h | ≈849k (17%) | 9,000 (9%) |

    Each page load adds 63 rows and 1 Worker request. Admin traffic is not included.
  - How to re-run: `pnpm exec tsx scripts/measure-d1-reads.ts` on the local branch `measure/d1-endpoint-reads` (0d51aec, not pushed). It wraps the D1 binding, sums `meta.rows_read` per statement, and prints each statement's SQL and query plan.
  - Still to do: once real traffic exists, the owner checks the D1 rows read and the Worker requests in the Cloudflare dashboard against this estimate. The no-cache decision of 2026-12-17 stands unless those numbers differ.
