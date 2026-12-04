# D1 migration

## Goal

Replace the Google Sheets tournament backend with Cloudflare D1 (SQLite) and Drizzle, plus an admin and operator panel, so tournament data is entered through validated forms instead of free-text sheets. The first federation tournament on the new system is expected around March 2027, with no Sheets fallback.

## References

- Decision record: [`docs/adr/0001-replace-sheets-with-d1.md`](../../docs/adr/0001-replace-sheets-with-d1.md)
- Domain terms and naming rule: [`GLOSSARY.md`](../../GLOSSARY.md)
- Data model diagram (ERD): https://claude.ai/artifact/HYV5QUkt16qUSHw2yzN9ZC

## Hosting

`@astrojs/cloudflare` (Astro 6 and later) no longer supports Cloudflare Pages, so the new system runs on Cloudflare Workers with static assets.

- A **new Worker** builds and deploys the `feat/d1` branch, with per-branch preview builds.
- The existing **Pages project keeps serving `main`** (production) and is not touched during this work.
- Cost and limits are the same on both: static assets are free and unlimited, and Pages Functions already count against the Workers request quota.
- **Cutover:** merge `feat/d1` into `main`, switch the Worker's production branch to `main`, move the custom domain `paletamendoza.com.ar` from Pages to the Worker, and disconnect Pages from the repo. Do it on a day with no tournament, since moving the domain can cause a brief interruption.

## Branch strategy

- `feat/d1` is a long-lived feature branch. Each issue below is a small PR that targets `feat/d1`, not `main`.
- Merge `main` into `feat/d1` regularly (at least weekly, and after each PR) so conflicts stay small.
- Nothing reaches production until cutover.

## Roadmap

Each phase ends with the old source and the D1 source producing the same output (a parity test).

1. **Clubs**: Worker setup, D1 and Drizzle, the `clubs` table, Cloudflare Access, and the first admin screen. Broken into issues below.
2. **Players**: `categories`, `players`, `player_categories`, `player_positions`; import the player JSON files (merge `erik-castro` into `eric-castro` first), move the player pages to on-demand rendering, delete the JSON files, and add the players admin. Broken into issues below.
3. **Legacy tournaments**: `tournaments`, `pairs`, `matches`; import the archived tournaments as `finished`.
4. **Live federation tournament**: operator panel, tournament lifecycle (`draft` → `in_progress` → `finished`), live score, and the header live dot derived from `in_progress`.
5. **Unofficial tournaments (Eventos)**: the `unofficial_*` tables, `/eventos` index page, and import of Núcleo GYE.
6. **Sheets code removal**: delete `csv.ts`, the `sheet` source and `freeze` once everything is imported and passes parity.

## Issues for the clubs tramo

1. [01 Cloudflare adapter and Worker config](issues/01-cloudflare-adapter-and-worker.md)
2. [02 Cloudflare setup: Worker and D1 databases](issues/02-cloudflare-worker-and-d1-setup.md)
3. [03 D1, Drizzle and the clubs table](issues/03-d1-drizzle-clubs-table.md)
4. [04 Cloudflare Access and admins](issues/04-access-and-admins.md)
5. [05 Clubs admin screen](issues/05-clubs-admin-screen.md)

## Issues for the players tramo

6. [06 Categories table](issues/06-categories-table.md)
7. [07 Derived promotions and official-only annual tables](issues/07-derived-promotions-and-official-annual-tables.md)
8. [08 Players tables and import from JSON](issues/08-players-tables-and-import.md)
9. [09 Public player pages read D1 on demand](issues/09-public-player-pages-on-d1.md)
10. [10 Delete the player JSON files](issues/10-delete-player-json.md)
11. [11 Players admin screen](issues/11-players-admin-screen.md)
12. [12 Category history and positions in the players admin](issues/12-player-categories-and-positions-admin.md)

Order: 06 → 07 → 08, then 09 → 10 and 11 → 12 in parallel. 11 also needs PR #33 (shared `slugify`).

## Out of scope for the players tramo

- A categories admin screen. Categories are inserted by a migration at a year boundary (issue 06).
- The CLI that loads players from WhatsApp messages. It reuses the pure validations of issues 11 and 12 and comes later.
- Player aliases: dropped for now (issue 08 lists them for reference).
- Deleting players. Players are never deleted.
- Showing a player's club on the public profile, and moving the public clubs pages to D1.
- Tournaments, pairs and matches in D1. Archives keep being read from JSON until the legacy tournaments phase.

## Decisions for the players tramo

- **Duplicate names are refused for now** (2026-12-04). A player whose name gives an existing slug is rejected; the owner disambiguates the name by hand if a real homonym appears. Allowing homonyms later (confirmation + `-2` suffix) needs no schema change. Any future name-based import, such as the WhatsApp CLI, must still stop and ask when a name is ambiguous, and never pick a player silently.
- **Category history and position rows can be deleted.** This is an exception to the rule that only matches can be deleted: these rows are leaves that nothing references, and a row added by mistake would otherwise show a fake promotion or demotion (issue 12).
- **`freeze` is retired on `feat/d1`** when the player JSON files are deleted (issue 10).
- **Demotions in annual tables** keep today's behavior; out of scope.

## Out of scope for the clubs tramo

- Any table other than `clubs` and `admins`.
- Moving public pages to on-demand rendering. Public pages stay prerendered and keep reading `src/data/clubs.ts` until a later phase switches them to D1.
- Operator permissions, tournament lifecycle and live score.
- Moving the custom domain or touching the Pages project.
