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

1. **Clubs** (this tramo): Worker setup, D1 and Drizzle, the `clubs` table, Cloudflare Access, and the first admin screen. Broken into issues below.
2. **Players**: `players`, `player_categories`, `player_positions`; import the player JSON files (merge `erik-castro` into `eric-castro` first) and delete them.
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

## Out of scope for this tramo

- Any table other than `clubs` and `admins`.
- Moving public pages to on-demand rendering. Public pages stay prerendered and keep reading `src/data/clubs.ts` until a later phase switches them to D1.
- Operator permissions, tournament lifecycle and live score.
- Moving the custom domain or touching the Pages project.
