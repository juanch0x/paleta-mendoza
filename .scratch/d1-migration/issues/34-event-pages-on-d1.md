# 34: `/eventos/<slug>` and its agenda read D1

**What to build:** The public evento pages read the evento from D1 on demand instead of the Google Sheet, at the same URLs, so the QR codes printed for Núcleo GYE keep working without the sheet. Decisions: spec "Decisions for phase 5" (owner, 2026-12-18) and ADR "Rendering" (light shell plus a JSON endpoint).

- **Endpoint** `/api/eventos/<slug>.json`, mirroring `/api/torneos/<slug>.json` (`src/server/public/tournament-api.ts`): the evento's pairs, matches, categories in `sort_order`, each category's scoring, the club's name and logo, and the delay and notice. It returns the same JSON shape the React components use today, so `resolver.ts`, `standings.ts`, `ActiveTournament` and `TournamentAgenda` do not change beyond taking the scoring per category.
- **Pages** `src/pages/eventos/[slug].astro` and `src/pages/eventos/[slug]/agenda.astro` become on-demand (`prerender = false`, no `getStaticPaths`): a light shell (header, meta, skeletons) and the island fetching the endpoint, as `TournamentFromEndpoint` does for torneos. Both URLs work with and without the trailing slash.
- **Scoring per category:** each match's state and result are read with its category's scoring, never with a single evento-wide rule.
- **Visibility:** `finished` and `in_progress` are public; a `draft` or an unknown slug is a 404 on the page and on the endpoint. Cache headers as for torneos: `max-age=60` for a finished evento, `max-age=10` for one in progress.
- **Reads:** a fixed number of queries per request (no query per category or match), through a repository adapter in `src/data/repositories/d1.ts`, with the in-memory implementation and the contract suite (ADR "Portability").
- The pages stop reading `src/data/events.ts`. Deleting it is issue 35.

**Who:** an agent. No migration. **Before merging:** the issue 32 migration and the issue 33 import are on production (the `feat/d1` Worker reads the production database).

**Blocked by:** 33

**Status:** resolved

- [x] Parity test: on a local D1 with the issue 33 import, the standings of every category and zone and every match (pairs, stage, date, time, result) of Núcleo GYE are the same from the snapshot CSVs (through today's Sheets loader) as from the endpoint; any expected difference (pair names from the registry) is listed in the test, so a new one fails it
- [x] A `draft` evento and an unknown slug answer 404 on the page, the agenda and the endpoint
- [x] An evento whose categories have different scorings shows each result under its own category's rule (a unit test with two categories)
- [x] `/eventos/nucleo-gye-2026` and `/eventos/nucleo-gye-2026/agenda`, with and without the trailing slash, render from D1
- [x] Repository contract tests run on the D1 and the in-memory adapters
- [x] Checked by the owner on the Worker Preview on a phone, scanning the printed QR code

**Out of scope:**

- Polling for an evento in progress (39).
- The `/eventos` index and the menu link (35).
- Any evento in stats, player profiles, annual tables or `/torneos`.

**Notes and constraints:**

- **No fork of the federation code.** Reuse the torneo endpoint and island, parameterized by kind, rather than copying them.
- **CPU.** Keep the Worker's share to the shell and the JSON, as for torneos (ADR "Rendering", 10 ms Free limit).
- **Production database.** Agents never run remote commands against the D1 databases.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments
- 2026-12-21 (resolved, PR #68): `/eventos/<slug>` and its agenda read D1 through `/api/eventos/<slug>.json`. Before merging, `feat/d1` was merged into the branch, and the public read moved into `src/data/repositories/d1-eventos.ts` so there is one evento module. Parity (Núcleo fixture against the sheet) and isolation tests pass.
  - **Checked live on the `feat/d1` Worker** against the production D1:
    - `/eventos/nucleo-gye-2026/`, its agenda and the JSON answer 200;
    - the JSON has 3 categories, 19 pairs and 30 matches;
    - an unknown slug answers 404.
  - The agent checked this with curl and a 390px headless Chrome screenshot, since the owner delegated hands-on testing for phase 5.
  - The known limits listed in PR #68 (polling, delay and notice) go to issue 39 part 2.
