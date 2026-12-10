---
status: accepted
---

# Replace Google Sheets with Cloudflare D1

Live tournaments are loaded into a Google Sheet that the site reads as CSV in the browser. A stray colon, dash or misspelled name breaks the whole tournament, and only the admin can fix it. We want a club operator to load a tournament safely, so we are moving all data to Cloudflare D1 (SQLite) accessed through Drizzle, with validated admin and operator screens. The work happens in the federation recess (Dec 2026 to Feb 2027); the first federation tournament on the new system is around March 2027.

Data model diagram: https://claude.ai/artifact/HYV5QUkt16qUSHw2yzN9ZC

## Decision

- **Storage:** Cloudflare D1, because the site already runs on Cloudflare and the free plan is far above our volume (about 100 visitors on a tournament day). Schema and migrations live in Drizzle. Migrations are generated with `drizzle-kit generate` and applied from versioned files; `drizzle-kit push` is never used against a remote database. There are three databases: a local one for development, `paleta-mendoza-preview` for preview deploys, and `paleta-mendoza` for production.
  - The Free plan's binding limits are **10 ms of CPU per request** and **5M D1 rows read per day for the whole account** (rows scanned, not rows returned; production, preview and every Preview share it). Waiting on D1 does not count as CPU.
  - Remote measurement and load tests run under an explicit request budget. On 2026-12-09 about 6,100 benchmark requests used up the day's reads and blocked D1 until 00:00 UTC.
- **Hosting:** a Cloudflare Worker with static assets, not Pages. `@astrojs/cloudflare` for Astro 6 and later no longer supports Pages. Pages keeps serving `main` until the cutover moves the custom domain to the Worker.
- **Rendering:** hybrid. The admin and operator screens, the API, the live tournament, players, tournaments and stats render on demand. Everything else stays static. Derived data is still computed on read, with no stored aggregate and no per-isolate memo, under these rules (measured on real Preview CPU in issues 15 and 16):
  - **A tournament page is a light shell plus a JSON endpoint.** The server renders only the header, the meta and skeletons; a client island fetches `/api/torneos/<slug>.json`. Server-rendering the full tournament and serializing its props cost 15–25 ms of CPU, while the shell costs about 5 ms and the endpoint about 3 ms.
  - **Stats, profiles and the sitemap aggregate in SQL.** Each page makes one D1 batch that returns per-player figures (about 20 rows), not match rows. Decoding D1 rows and mapping them in the Worker was most of the CPU, and with reads in JavaScript it grew with every tournament (a projected 31–43 ms for a profile at 50 tournaments). With SQL, the pages measure 3–4 ms p50 and at most 6.6 ms p90, and barely grow.
  - **The live tournament (phase 4) caches its polled endpoint for 15–30 s,** so many viewers cost one D1 read per interval instead of one per viewer.
- **Portability:** we may leave D1 for Postgres (for example Supabase) if the free tier stops fitting. Pages and the domain depend only on repository interfaces (`src/data/repositories/types.ts`). D1 and SQLite specifics stay inside the D1 adapter; its SQL is portable except for a small, documented `SQLITE` helper. A contract suite runs the same tests on every adapter, with an in-memory reference implementation.
- **Auth:** HTTP Basic Auth (admin email plus the Worker secret `ADMIN_PASSWORD`) identifies the admin, and the `admins`, `tournament_operators` and `unofficial_operators` tables decide what each person can do. The identity step is pluggable (`IdentityResolver`), so it can be replaced without touching the permission lookup. Previews get no default password.
  - Cloudflare Access (email codes) was the plan, and is deferred to v2: Zero Trust asks for a payment card even on the Free plan (owner, 2026-12-04, issue 04). Operator login is decided in phase 4.
- **Store relational, read as a document.** The API returns a whole tournament as one JSON in the shape the domain code already uses, so `resolver.ts` and `standings.ts` don't change.
- **Federation and unofficial tournaments are separate tables.** They follow different rules: official categories versus free per-event categories, a fixed scoring versus scoring per category, and official rankings versus none. With separate tables, an unofficial result cannot leak into a federation ranking. Both share the `players` registry and the domain engine.
- **Everything moves to D1, including players.** The per-player JSON files, the archived tournament JSON files and the `freeze` script are removed. A finished tournament is a row with `status = finished`. The Sheets code (`csv.ts`, the `sheet` source, `freeze`) is deleted once the archives and Núcleo GYE are imported and pass a parity test (the same standings and stats from JSON and from D1).
- **Derived data is computed, not stored:** match state, standings, pair names, tournament dates, promotions and demotions.

## Data model

Shared:

- `clubs`: `id` (slug PK), `name`, `logo_path`.
- `categories`: `id` (slug PK), `name` UNIQUE, `sort_order` UNIQUE with gaps (10, 20, 30, 40). It is seeded with Primera to Cuarta. A new category such as Elite (0) or Quinta (50) is an `INSERT`, and the order is never renumbered.
- `stages` (lookup table): `grupo` 10, `repechaje` 20, `cuartos` 30, `semifinal` 40, `final` 50. A new stage between two others is an `INSERT`, and the order is never renumbered. (2026-12-08, owner: `cuartos` added at 30, with `semifinal` and `final` moved to 40 and 50, before the table was created in issue 13. The first draft listed `grupo` 10, `repechaje` 20, `semifinal` 30, `final` 40.)
- `players`: `id` INTEGER PK, `slug` UNIQUE, `name` (full name), `club_id` NULL FK.
- `player_categories`: `player_id`, `since` (date), `category_id`, with PK (`player_id`, `since`). A promotion or demotion is derived by comparing `sort_order` with the previous row.
- `player_positions`: `player_id`, `year`, `position` (`delantero` | `zaguero`), with PK (`player_id`, `year`). It holds one position per season.
- `admins`: `email` PK.

Federation:

- `tournaments`: `id` INTEGER PK, `slug` UNIQUE, `name` (the edition, such as Clausura, is part of the name), `club_id`, `status` (`draft` | `in_progress` | `finished`), `scoring` JSON (default `{"bestOf":3,"targets":[12,12,7]}`), `delay_minutes`, `notice`, `notice_updated_at`. A partial unique index allows only one federation tournament `in_progress` at a time.
- `pairs`: `id`, `tournament_id`, `category_id`, `zone`, `player_1_id`, `player_2_id`.
  - `CHECK` that the two players are different.
  - A unique index on the unordered player pair per tournament and category, so (A, B) and (B, A) cannot both exist.
  - A trigger enforces one pair per player per tournament and category. A player may play several categories.
  - `UNIQUE (id, tournament_id, category_id)` backs the composite FKs.
- `matches`: `id`, `tournament_id`, `category_id`, `stage_id`, `number` (UNIQUE per tournament), `zone`, `scheduled_at` (`YYYY-MM-DDTHH:MM`, Mendoza local time), `note`, `sets` JSON, `side_a_pair_id`, `side_b_pair_id`, `version`, `updated_by`, `updated_at`.
  - Each side is a pair or NULL (to be defined). It uses a composite FK (side, `tournament_id`, `category_id`) to `pairs`.
  - `CHECK`s: the sides differ, sets require both sides, `sets` is a JSON array, `scheduled_at` matches its pattern, and the `grupo` stage requires a zone.
  - `version` guards live scoring against lost updates: an update applies only if the version is unchanged.
- `tournament_operators`: `email`, `tournament_id`, `expires_at`.

Unofficial:

- `unofficial_tournaments`: same as `tournaments`, without `scoring`.
- `unofficial_categories`: `id`, `tournament_id`, `name`, `scoring` JSON, `sort_order`. Each event defines its own categories (Núcleo A, Goma B, Mujeres), each with its own scoring.
- `unofficial_pairs` and `unofficial_matches` mirror the federation tables. A composite FK (`category_id`, `tournament_id`) points to `unofficial_categories`.
- `unofficial_operators`: `email` PK, with no expiry. They cover any unofficial tournament in progress.

Cross-cutting rules:

- **Match state** is derived from `sets` and the tournament's `scoring`:
  - NULL means scheduled.
  - Incomplete sets mean live. The start of a match is stored as `[[0,0]]`.
  - Complete sets mean finished.
  - Only finished matches count for standings.
- **Zone** is a single character, A–Z or 0–9, or NULL, enforced by a `CHECK`. Zone coherence between pairs and matches is checked in the API, because knockouts cross zones.
- **Deletes:** every FK uses `ON DELETE RESTRICT`; there is no `CASCADE`, because Drizzle table rebuilds on D1 plus cascades can wipe data. Generated migrations are reviewed by hand.
- **Annual tables** list a player only in their official category on each tournament date. Matches played in a higher category still appear on the tournament page and in the player's profile, but count in no annual table.
- **Public profiles:** a player who appears only in unofficial tournaments (often a minor) gets no public profile.
- **Validations** are pure functions (input plus current state in, errors out). The API and a small CLI share them, so AI-assisted bulk loading (pairs arrive over WhatsApp) goes through the same rules. Nothing writes raw SQL to production.

## Lifecycle and permissions

`draft` → `in_progress` → `finished`. Only the admin starts and finishes a tournament.

- **`draft`:** only the admin can see it and edit it. Pairs and the fixture are loaded here and can be edited freely.
- **`in_progress`:** the tournament is public. A federation tournament `in_progress` turns on the header live dot, replacing the `PUBLIC_TOURNAMENT_ACTIVE` env var and its redeploy. The header gets the dot from a small cached endpoint, so static pages stay static.
- **`finished`:** read-only for everyone except the admin. Finishing is refused while any match is incomplete. `scoring` can't be edited after `draft`.

| Action                                                         | Admin | Operator (`in_progress` only) |
| -------------------------------------------------------------- | ----- | ----------------------------- |
| Clubs, categories, stages, players                             | yes   | no                            |
| Create tournament, categories, scoring; grant access           | yes   | no                            |
| Start and finish                                               | yes   | no                            |
| Edit pairs                                                     | yes   | no                            |
| Results, live score, delay and notice                          | yes   | yes                           |
| Assign pairs to TBD sides, create matches                      | yes   | yes                           |
| Change date and time of an unplayed match                      | yes   | yes                           |
| Delete a match that has a result                               | yes   | no                            |
| Edit a finished tournament                                     | yes   | no                            |

## Operations

- **No offline mode.** A failed save shows a clear error and a retry button, and keeps what was typed.
- **Walkover or retirement:** the winner gets the maximum score of the scoring (12-0 12-0, 21-0), and it counts as played. This is the federation rule; there is no walkover field.
- **A player substitution** is written in the match `note`, not as a pair edit.
- **Courts** are not modelled. Every Mendoza club has one court.
- **Operator login:** the session lasts the whole tournament, and the operator logs in the day before.
- **Rollout:** there is no Sheets backup. Before March, a dress rehearsal replays an archived tournament through the operator screens on the preview database, ideally with the real operator. If something fails on the day, the admin loads from a phone. The UI is mobile first.
- **Backups:** run `wrangler d1 export` before every schema migration, and a weekly export, on top of D1's 7-day Time Travel.

## Considered options

- **Firestore or another NoSQL store:** rejected. The failures are broken references (pair to player, match to pair), which foreign keys prevent and a document store leaves to code. The read shape is a document anyway, and the API returns one.
- **Supabase:** rejected for now. Free projects pause after 7 idle days, which would happen during every recess. It stays the main fallback if D1's free limits stop fitting, which is why the data layer is kept portable.
- **A stored aggregate, or a per-isolate memo, for stats:** rejected (issue 16). A stored aggregate can drift from the matches. A memo helps little at our traffic, because most requests land on a cold isolate. Aggregating in SQL kept D1 the single source of truth and fit the CPU limit.
- **Workers Paid ($5/month):** not needed so far. It lifts both the CPU limit and the daily read limit, and stays the last resort if the free tier stops fitting.
- **Prisma:** rejected. Prisma Migrate for D1 is early access, and migrations are central here.
- **A season table for scoring, or validity columns on categories:** rejected (YAGNI). Each tournament stores its own scoring, and adding a category is an `INSERT`.
- **A `final_summary` snapshot at finish:** rejected. It can be backfilled with the current code on the day a rule changes.
- **`G:`/`P:` source-match columns** (side = winner or loser of another match): rejected. They were never used in the archives; the admin or operator assigns pairs by hand.
- **A stored match `status` column:** rejected. It is derived from `sets` and `scoring`, so storing it allows contradictions.
- **Positions per category:** rejected. Annual tables would lose players who play up, and existing positions have no category.
- **`source`/`origen` on player categories and positions:** rejected. All data is treated as real, and promotions and demotions are derived.
- **UUID primary keys:** rejected. There is no offline or multi-database need, and IDs aren't secret. An integer PK plus a unique slug lets a slug be fixed in one row. Clubs, categories and stages keep their slug as PK.
- **Keeping Sheets as a fallback for the first tournament:** rejected. There is time for a full rehearsal, and two live systems double the work.
