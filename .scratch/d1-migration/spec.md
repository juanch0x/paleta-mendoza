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

1. **Clubs**: Worker setup, D1 and Drizzle, the `clubs` table, the admin login (planned as Cloudflare Access; shipped as interim Basic Auth, replaced by Better Auth in issue 18), and the first admin screen. Broken into issues below.
2. **Players**: `categories`, `players`, `player_categories`, `player_positions`; import the player JSON files (merge `erik-castro` into `eric-castro` first), move the player pages to on-demand rendering, delete the JSON files, and add the players admin. Broken into issues below.
3. **Legacy tournaments**: `stages`, `tournaments`, `pairs`, `matches`; import the archived tournaments as `finished`, move the tournament pages and stats to D1 on demand, and delete the archive JSON. Broken into issues below.
4. **Live federation tournament**: operator panel, tournament lifecycle (`draft` → `in_progress` → `finished`), live score, and the header live dot derived from `in_progress`.
   - Before it, **accounts and login** (issues 18 and 19): Better Auth, the admin login and operator accounts. **4a** then assigns operators to tournaments (many-to-many, from the tournament side).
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

## Issues for the legacy tournaments tramo

13. [13 Stages, tournaments, pairs and matches tables](issues/13-tournaments-pairs-matches-tables.md)
14. [14 Import the archived tournaments and read them from D1](issues/14-import-archived-tournaments.md)
15. [15 Tournament pages and /torneos read D1 on demand](issues/15-tournament-pages-on-d1.md)
16. [16 Player profiles, annual tables and archive diagnostics read tournaments from D1](issues/16-stats-and-profiles-read-tournaments-from-d1.md)
17. [17 Delete the archive JSON and move archive validation to the database](issues/17-delete-archive-json.md)

Order: 13 → 14, then 15 and 16 in parallel, then 17. Production steps (the 13 migration and the 14 import) are run by the owner after a backup, never by an agent, and must be done before 15 or 16 is merged, because the `feat/d1` Worker reads the production database.

## Out of scope for the legacy tournaments tramo

- The live tournament: lifecycle actions (start, finish), `tournament_operators`, the operator panel, live score, delay and notice, and the header live dot (phase 4). The columns and indexes they need (`status`, the one-`in_progress` index, `version`, `delay_minutes`, `notice`) are created in issue 13 so phase 4 needs no table rebuild.
- An admin screen for finished tournaments. The ADR gives "edit a finished tournament" to the admin but does not place it in this phase, and phase 4 builds the pair and match screens it would reuse. Until then, a correction to a finished tournament is made by hand in D1 by the owner, after a backup (as with old category rows, issue 12).
- `/torneo`, `/torneo/agenda`, `/torneo/export` and the Sheets source of the active tournament (phases 4 and 6).
- Unofficial tournaments and Núcleo GYE (phase 5).
- Renaming the domain stage value `semi` to `semifinal` (the read model maps it until the Sheets parsing is gone, phase 6).
- Storing any stats aggregate. Stats stay computed on read unless a measurement in 15 or 16 says otherwise.

## Decisions for the legacy tournaments tramo

- **Archived tournaments are imported as `finished`** with the default federation scoring, and their display date, host club, logo and `alcance` are derived, not stored (ADR, ERD "derived archive fields").
- **Pair names are derived from the player registry** (ADR). 24 of the 109 archived pairs were typed in the Sheet without accents ("Isaias", "Hernan"), so the tournament pages show the registry spelling after the switch. The parity test lists these differences.
- **The stage `semifinal` is stored as the ADR says;** the archives and the domain say `semi`, so the import maps `semi` → `semifinal` and the read model maps it back.
- **The tournament import is one-time per database,** like the player import (issue 08).
- **Archive rules become constraints** where they can (categories and players are FKs) and stay functions where they cannot: the finish checks (complete results, a final per category), reused by phase 4, and the below-official-category diagnostic on `/admin/jugadores`.
- **No per-isolate cache of D1 tournaments;** the public cache stays `max-age=60` (issue 09).

- **Edition on the tournament page** (owner, 2026-12-08): derived as the part of `name` before " · " (issue 14).
- **`freeze` is deleted in issue 17** (owner, 2026-12-08): it only writes archive JSON that nothing reads. `csv.ts` and the `sheet` source still wait for phase 6.
- **Stages** (owner, 2026-12-08): grupo 10, repechaje 20, cuartos 30, semifinal 40, final 50. A new stage is one `INSERT` migration.

## Issues for the accounts and login tramo

18. [18 Better Auth login for the admin, replacing Basic Auth](issues/18-better-auth-login.md)
19. [19 Operator accounts in the admin panel](issues/19-operator-accounts.md)

Order: 18 → 19. The 18 migration is applied to production by the orchestrator only with the owner's OK and after a backup, never by an agent, and before 18 is merged. `BETTER_AUTH_SECRET` and the admin account are set up by the owner in their own terminal.

## Decisions for the accounts and login tramo

Owner, 2026-12-10 (ADR "Auth" and "Accounts and roles"):

- **Better Auth with email and password** replaces Basic Auth (`ADMIN_PASSWORD`, `IdentityResolver`), which is deleted. Cloudflare Access is rejected: it couples login to Cloudflare. The auth tables live in our database through the Drizzle adapter, so they move with the data if we leave D1.
- **Sign-up is disabled.** The admin creates operators (name and email) in the panel. The system issues a one-time "set your password" link, valid for 72 hours, that the admin sends by WhatsApp. There is no email provider.
- **The account is created with a random unknown password, then the link is issued.** The admin plugin's `createUser` without a password creates no credential account to reset.
- **A forgotten password:** the admin regenerates the link, which at once replaces the password with a random one and revokes the user's sessions.
- **Passwords:** at least 8 characters, no complexity rules, a show-password toggle. Hashed with WebCrypto PBKDF2, not scrypt (CPU limit).
- **Sessions:** 30 days, sliding. Logout ends the session.
- **Operators are deactivated, never deleted** (`banUser` / `unbanUser`), to keep authorship history for 4a.
- **The owner is the only admin.** A local script, run by the owner, creates or recovers the admin and prints a one-time link. No admin in the UI, no default password on Previews.
- **Login rate limit:** 5 attempts per minute per IP, stored in D1.
- **The `admins` table is dropped** in issue 18; the admin plugin's `role` replaces it.

## Out of scope for the accounts and login tramo

- Assigning operators to tournaments (phase 4a). Until then an operator sees "Todavía no tenés torneos asignados".
- Anything an operator does in a tournament (phase 4).
- Email, two-factor login, social login and self-service password reset.

## Out of scope for the clubs tramo

- Any table other than `clubs` and `admins`.
- Moving public pages to on-demand rendering. Public pages stay prerendered and keep reading `src/data/clubs.ts` until a later phase switches them to D1.
- Operator permissions, tournament lifecycle and live score.
- Moving the custom domain or touching the Pages project.
