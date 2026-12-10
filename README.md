# Paleta Mendoza

Tournament fixtures, standings, playoffs, and news for Federación de Paleta de Mendoza.

The site is deliberately simple to operate: the current tournament is read from a
Google Sheet, while finished tournaments are stored as versioned JSON files in this
repository. There is no database and no custom admin panel.

## Quick path: run the site locally

```bash
pnpm install
pnpm dev
```

Open `http://localhost:4321`. Before publishing code changes, run:

```bash
pnpm test
pnpm build
```

## How tournament data works

| Tournament state | Source                             | Purpose                                     |
| ---------------- | ---------------------------------- | ------------------------------------------- |
| Active           | Google Sheets CSV URLs             | Editable from a phone during the tournament |
| Archived         | `src/data/torneos/archivos/*.json` | Immutable historical record                 |

Only one tournament should be active at a time. The site never synchronizes the
same tournament between a Sheet and JSON: when it ends, it is frozen into JSON.

### Configure the active tournament

1. Create a new tournament spreadsheet by copying the base template.
2. In Google Sheets, set sharing to **Anyone with the link — Viewer**.
3. Copy the two required CSV endpoints, one for the `parejas` sheet and one for `partidos`. Optionally, publish an `estado` sheet for live operational notices.
   The expected URL format is:

   ```text
   https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/gviz/tq?tqx=out:csv&sheet=parejas
   https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/gviz/tq?tqx=out:csv&sheet=partidos
   https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/gviz/tq?tqx=out:csv&sheet=estado
   ```

4. Put them in `.env`. The tournament remains hidden until `PUBLIC_TOURNAMENT_ACTIVE` is explicitly `true`:

   ```dotenv
   PUBLIC_ACTIVE_TOURNAMENT_PAREJAS_CSV_URL="https://docs.google.com/...&sheet=parejas"
   PUBLIC_ACTIVE_TOURNAMENT_PARTIDOS_CSV_URL="https://docs.google.com/...&sheet=partidos"
   PUBLIC_ACTIVE_TOURNAMENT_STATUS_CSV_URL="https://docs.google.com/...&sheet=estado"
   PUBLIC_TOURNAMENT_ACTIVE="true"
   ```

5. Keep `.env` for local development only. Configure the same variables in
   Cloudflare Pages under **Settings → Environment variables**, then trigger a new
   deployment. The CSV URLs are public read-only URLs, but the local `.env` file is
   still not committed.

Set `PUBLIC_TOURNAMENT_ACTIVE="false"` between editions. The site then keeps
the historical tournaments available, hides active-tournament navigation, and
redirects active-only agenda, export, and diagnostics routes to `/torneos/`.

### Configure tournament diagnostics

The `/torneo/diagnostico` route reads the same Sheet through the Google Sheets API
to report physical coordinates such as `partidos!M354`. It requires these
server-side variables locally and in Cloudflare Pages; never prefix them with
`PUBLIC_`:

```dotenv
GOOGLE_SHEETS_API_KEY="..."
GOOGLE_SHEETS_SPREADSHEET_ID="..."
TOURNAMENT_DIAGNOSTICS_TOKEN="..."
```

- `GOOGLE_SHEETS_SPREADSHEET_ID` is the identifier between `/d/` and `/edit` in
  the Google Sheets URL. It is required; the application does not embed a fallback
  Sheet ID.
- In Cloudflare, configure all three as encrypted secrets for Preview and
  Production. The route returns a safe configuration error if the spreadsheet ID
  or API key is missing, and remains hidden (`404`) without the diagnostics token.

> The public Sheet is the operational panel. Do not put formulas or standings logic
> in it: it contains raw data only, and TypeScript calculates the tournament.

#### Optional `estado` sheet

Use one row with these headers:

| demora_minutos | mensaje_importante                          | actualizado_en |
| -------------: | ------------------------------------------- | -------------- |
|             30 | Presentarse con 15 minutos de anticipación. | 19:42          |

- `demora_minutos` is a non-negative whole number. A value greater than zero adds an estimated time to pending matches with a published time.
- `mensaje_importante` and `actualizado_en` are optional.
- Leave the sheet empty, or set delay to `0` with no message, to hide the notice.
- The status sheet is optional and isolated: if it is missing, invalid, or unreachable, the fixture, scores, and standings keep their current behavior.

### Daily Sheet workflow

- Add every pair once in `parejas`, using a stable unique ID such as `3B-2`.
- Use pair IDs in `partidos`; the helper columns in the template display names for
  easier score entry.
- Leave `sets` blank while a match is pending. A match with a result is treated as
  played; there is no `estado` column.
- Record withdrawals as `12-0 12-0` directly in `sets`.
- Leave `fecha` blank to hide an unannounced or rescheduled match from the site.
- Use `G:<match-id>` or `P:<match-id>` in a playoff participant cell to reference
  the winner or loser of an earlier match. Plain text labels are allowed before the
  participant is known.

The site accepts incomplete data: pending group games and unresolved playoff
references remain visible without breaking the tournament view.

### Scoring and standings

- Matches are best of three sets.
- Regular sets are played to 12 points; a deciding set is played to 7.
- Zone ranking order is: match difference, set difference, then total-point
  difference.
- There is no head-to-head tiebreaker. If all three differences are equal, pairs
  share the same position.
- Qualification to playoffs is entered manually in the Sheet. The site calculates
  zone tables but does not invent seeding rules between zones.

## Archive a finished tournament

On the `feat/d1` branch `pnpm freeze` is retired: it exits with an error,
because it resolved Sheet names against the player JSON files, which D1
replaced. No Sheets tournament runs there; the next tournament is entered in
D1. The steps below apply to `main`.

When every scheduled match has its final score, run the freeze command from the
repository root:

```bash
pnpm freeze -- \
  --slug 2026-09 \
  --nombre "Apertura" \
  --fecha "September 2026" \
  --edition "Apertura" \
  --host-club-name "Club anfitrión" \
  --club-id "regatas" \
  --club-logo "/images/clubs/regatas.png" \
  --parejas-url "https://docs.google.com/...&sheet=parejas" \
  --partidos-url "https://docs.google.com/...&sheet=partidos"
```

The command downloads both CSV files, validates the full tournament, and writes:

- `src/data/torneos/archivos/<slug>/torneo.json`
- `src/data/torneos/archivos/<slug>/parejas.csv` and `partidos.csv` (immutable source snapshots)
- an entry in `src/data/torneos/registro.json`

The generated JSON is formatted with the repository's Prettier config, so no
manual formatting step is needed.

It intentionally fails if a match has no score or a playoff reference cannot be
resolved. Fix the Sheet first; use `--overwrite` only to correct an existing archive.
Then review, commit, and push the generated JSON. Cloudflare Pages publishes the
historical page on the next deployment.

## Publish changes

Cloudflare Pages is connected to the `main` branch. A push to `main` builds and
deploys the site automatically.

Cloudflare Pages configuration:

| Setting                | Value        |
| ---------------------- | ------------ |
| Production branch      | `main`       |
| Build command          | `pnpm build` |
| Build output directory | `dist`       |

This is a static **Pages** project, not a Cloudflare Worker. Do not configure a
`wrangler deploy` command.

The `feat/d1` branch moves the site to a Cloudflare Worker with static assets
(see `.scratch/d1-migration/spec.md`). There the build writes static output to
`dist/client` and the Worker to `dist/server`. The Pages settings above apply
until cutover.

Worker Builds settings that the code depends on:

| Setting                          | Value                  |
| -------------------------------- | ---------------------- |
| Production branch                | `feat/d1`              |
| Deploy command                   | `npx wrangler deploy`  |
| Non-production (Preview) command | `npx wrangler preview` |

The Preview command must stay `npx wrangler preview`. It reads the `previews`
block in `wrangler.jsonc`, which binds `DB` to the `paleta-mendoza-preview`
database. `npx wrangler versions upload` ignores that block and would bind the
top-level production `DB` to every branch build.

### Admin login (HTTP Basic Auth, interim)

On the `feat/d1` Worker, `/admin/*` and `/api/admin/*` render on demand behind
HTTP Basic Auth. The browser asks for a user name and a password: the user
name is your admin email and the password is the shared Worker secret
`ADMIN_PASSWORD`. `src/middleware.ts` checks both on every admin request, on
every hostname, and then looks the email up in the D1 `admins` table. This is
temporary: Cloudflare Access is deferred because Zero Trust asks for a payment
card even on the Free plan. The guard reads identity through a resolver
(`src/server/access/basic-auth.ts`), so a Google or Access login can replace
it later without touching the `admins` check.

| Request                                         | Answer                               |
| ----------------------------------------------- | ------------------------------------ |
| No credentials, wrong password or unknown email | 401 with a `WWW-Authenticate` prompt |
| Right password and an email in `admins`         | The admin page                       |
| `ADMIN_PASSWORD` unset or shorter than 24 chars | 503 (fail closed)                    |

A wrong password and an email that is not an admin get the same 401, so the
answer never says which part was wrong. Basic Auth sends the password on every
request, so always open the admin with an `https://` URL.

Every admin response, admitted or refused, is sent with `Cache-Control:
no-store`, `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors
'none'`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.
If checking access fails unexpectedly (for example D1 is unreachable), the
answer is a 503 and the admin page or endpoint never runs.

**CSRF.** The browser re-sends Basic Auth credentials on its own, so another
site could make an admin's browser send a request to `/api/admin`. The
middleware refuses any admin request other than `GET`, `HEAD` or `OPTIONS`
with a 403 unless `Sec-Fetch-Site` is `same-origin` (or, when a browser does
not send that header, `Origin` is this site's origin). That check runs before
the login. Because reads are not checked, **admin pages and endpoints must
never change data on `GET`** (or `HEAD`/`OPTIONS`); use `POST`, `PUT`, `PATCH`
or `DELETE` for anything that writes.

**The password must be random and at least 24 characters.** The Worker
treats anything shorter as unset and answers 503, but it cannot check that
the value is random. There is no rate limiting on login attempts yet
(deferred to the Better Auth login), so the password's length and randomness
are the only protection against guessing.
Generate one with:

```sh
openssl rand -base64 24   # 32 characters
```

Wrangler prompts for the value, so it never lands in your shell history:

```sh
# Production Worker
npx wrangler secret put ADMIN_PASSWORD

# Worker Previews: they do not inherit production secrets. The base config is
# copied into each Preview when it is created.
npx wrangler preview base-config secret put ADMIN_PASSWORD

# Previews that already exist keep their old secrets; set it on each one
# (--name defaults to the current git branch).
npx wrangler preview secret put ADMIN_PASSWORD --name <preview-name>
```

A Preview without the secret answers 503 on every admin path. See
[Previews: Secrets](https://developers.cloudflare.com/workers/previews/configuration/#secrets).

Add an admin (the email is never committed; it goes in an environment
variable and the generated SQL lands in the gitignored `.wrangler/seed/`):

```sh
ADMIN_EMAIL=someone@example.com pnpm db:admin:local    # local D1
ADMIN_EMAIL=someone@example.com pnpm db:admin:preview  # paleta-mendoza-preview
# Production: generate the SQL, then run it against paleta-mendoza
ADMIN_EMAIL=someone@example.com pnpm db:admin:sql
npx wrangler d1 execute paleta-mendoza --remote --file .wrangler/seed/admin.sql
```

Local development reads secrets from `.dev.vars` (gitignored). Either test the
real login with `ADMIN_PASSWORD=<24+ random characters>`, or skip it with
`ADMIN_DEV_BYPASS_EMAIL=<an admin email>`; in both cases add that email with
`pnpm db:admin:local`. The bypass only works in the Vite dev server
(`import.meta.env.DEV`, which `astro build` sets to `false`) and only for
`localhost`, `127.0.0.1` or `[::1]`, so a deployed Worker ignores it.
`src/tests/admin-dev-bypass-build.test.ts` checks the built Worker in
`dist/server` for that (CI runs it after `pnpm build`; locally it skips when
there is no build). Never add `ADMIN_DEV_BYPASS_EMAIL` or `ADMIN_PASSWORD` to
`wrangler.jsonc`; a test fails if you do.

**Clubs admin (`/admin/clubes`).** Lists, creates and edits clubs in D1
(there is no delete). The forms are plain HTML posted to the page itself, so
they work without JavaScript; a successful save redirects to the list. The
rules live in `src/domain/club-validation.ts` (pure, unit-tested) and the
request handling in `src/server/admin/clubs.ts`. The logo is chosen from the
files already in `public/images/clubs/`, listed in `src/data/club-logos.ts`:
a new logo still needs a commit that adds the file and lists it. Public pages
still read `src/data/clubs.ts`, so admin edits do not show on the public site
yet. To try it locally: `pnpm db:migrate:local`, `pnpm db:seed:local`,
`ADMIN_EMAIL=admin@example.com pnpm db:admin:local`, then
`ADMIN_DEV_BYPASS_EMAIL=admin@example.com` in `.dev.vars`.

**Players admin (`/admin/jugadores`).** Lists players by name with their club
and the category in effect today (Mendoza), filters by name in the browser
(without JavaScript the full list shows), and creates and edits a player's
name and club in D1, like the clubs admin (no delete). The slug is derived
from the name with `slugify` (`src/domain/slug.ts`, shared with clubs) on
create and never changes afterwards, so a rename keeps shared profile links
working. Duplicate names are refused for now: a name whose slug matches
another player's slug or current name answers "Ya existe un jugador con ese
nombre" with a link to that player; tell real homonyms apart in the name,
such as "Juan Pérez (Regatas)". The rules live in
`src/domain/player-validation.ts` and the request handling in
`src/server/admin/players.ts`. Edits show on the public player pages within a minute (see
"Public player pages" below). To try it locally with real players, load them
as described in "Players" below.

**Category and position (player form).** Categoría and Posición are fields
of the player form, saved with the name and club in one D1 batch. The edit
form loads the player's latest category and the position in effect this year
(Mendoza time). There is no date field: a category change is dated today
(Mendoza). Behind the scenes a save writes history rows: a new category adds a
row from today; if the latest row is already from today, that row changes
instead, and going back to the category before it deletes it (a same-day
undo). Going back to the previous category on a later day is a new row from
today. Older rows are never touched. A position row means "from this year
on", so a new position writes this year's row (going back to last year's
position deletes it). The first category row and the first position row hold
from the beginning: before their date or year they are the ones in effect
(`categoryOn`, `positionIn` in `src/domain/player-official.ts`). A change of
category or position asks for confirmation, worded for what is written ("Vas
a registrar un ascenso de Tercera a Segunda a partir de hoy", "Vas a deshacer
el cambio a Segunda registrado hoy"): a `<dialog>` with JavaScript, otherwise
the server answers the save with a confirmation page (hidden fields, "Sí,
guardar" posts `confirmar=1`, "Volver" returns to the form with what was
typed). Both post the day the confirmation was planned on (`hoy`); if the
server's day differs by the time it arrives (a tab left open past midnight),
nothing is written and the confirmation is asked again from today's plan. If the rows a save changes were changed by another save since they
were read, the batch fails and nothing is written. Categories come from the
D1 `categories` table in `sort_order`. On create both fields are optional and
write the first rows (category from today, position for this year), only to
the player that request inserted, without a confirmation. The rules live in
`src/domain/player-official-change.ts`. There is no history screen: a wrong
old row (a date or a category before the latest change) is corrected by hand
in D1 by the owner. Players themselves are never deleted.

**Categories (D1 `categories`).** The official categories (Primera 10, Segunda
20, Tercera 30, Cuarta 40) are inserted by a migration
(`drizzle/0003_seed_categories.sql`), not by a seed script or the admin, so
`pnpm db:migrate:local` and `pnpm db:migrate:preview` are enough. A lower
`sort_order` is a higher category. To add one (Elite 0, Quinta 50), generate a
custom migration with `pnpm db:generate --custom --name <name>`, write one
`INSERT`, and add the same row to `listStaticCategories()` in
`src/data/repositories/static.ts`; the parity test fails until both match.
Never renumber existing orders.

**Players (D1 `players`, `player_categories`, `player_positions`).** D1 is
the only source of the player registry: players, their category history and
their positions change only through the players admin (or by hand in D1). The
JSON files they were imported from, and the one-time import script, were
deleted after the import (issue 10; the production import is recorded in
`.scratch/d1-migration/issues/08-players-tables-and-import.md`). Integer
player ids differ between databases; the slug is the stable key, and archives
reference players by slug. `src/data/repositories/players.test.ts` tests the
D1 repository over SQL fixtures.

A fresh local D1 has no players. To work with the real ones, copy the clubs
and players of the preview database into it (a read of the preview database).
The copy only loads into a freshly migrated local D1: it inserts the clubs
itself, so it fails (`UNIQUE constraint failed: clubs.id`) after
`pnpm db:seed:local` or on a database that already has rows. To start over,
delete `.wrangler/state` (it removes every local D1 row, admins included) and
migrate again:

```bash
rm -rf .wrangler/state   # only to reset an existing local D1
pnpm db:migrate:local
mkdir -p .wrangler/seed
npx wrangler d1 export paleta-mendoza-preview --remote --config wrangler.preview-db.jsonc \
  --no-schema --table clubs --table players --table player_categories --table player_positions \
  --output .wrangler/seed/preview-players.sql
npx wrangler d1 execute DB --local --file .wrangler/seed/preview-players.sql
```

Then add your admin with `ADMIN_EMAIL=... pnpm db:admin:local`.

**Tournaments (D1 `stages`, `tournaments`, `pairs`, `matches`).** The four
archived tournaments are imported once per database as `finished` (issue 14);
the tournament, player and statistics pages read them from D1 (issues 15
and 16, below). The stages (Grupo 10, Repechaje 20, Cuartos de final 30,
Semifinal 40, Final 50) are inserted by a migration
(`drizzle/0006_seed_stages.sql`), like the categories; a new stage between
two others is one `INSERT`. The database refuses data the
domain would reject: a player in two pairs of one tournament and category
(triggers and an expression index in `drizzle/0007_pairs_player_rules.sql`,
which drizzle-kit cannot express), a match side from another tournament or
category (composite foreign keys), sets without both sides, a malformed
`scheduled_at`, and a second `in_progress` tournament. Every delete is
restricted. `src/db/tournament-tables.test.ts` pins each constraint.

The import (`buildTournamentSeedSql` in `src/db/seed.ts`) reads the registry
and the archive files and writes `.wrangler/seed/tournaments.sql`. It stores
no display date, host club, logo, `alcance` or pair name: the D1 read model
(`createD1ArchivedTournamentRepository`) derives them, so 24 pair names show
the registry spelling (accents) instead of the Sheet text. It fails, naming
the tournament, on an unknown category, stage or player, a side that is a
label, or a tournament that fails the finish checks
(`src/domain/tournament-finish.ts`). It is one-time per database: the scripts
count `tournaments` first and refuse to run when it has rows, and the file
runs as one batch, so a failure loads nothing. On a local D1 with the
players (above):

```bash
pnpm db:tournaments:local    # local D1
pnpm db:tournaments:preview  # paleta-mendoza-preview
```

Production is imported by the owner after a backup (see
`.scratch/d1-migration/issues/14-import-archived-tournaments.md`).
`src/data/repositories/archived-tournaments-parity.test.ts` checks that the
D1 records, standings, annual tables and stats equal the JSON ones. Without
the preview copy in `.wrangler/seed/preview-players.sql` (CI) it runs the
real import with stand-in players named by their slug, and skips only the
pair-name list and the annual tables and stats, which need the real players.

**Archive validation.** The build validates every archived tournament with the
rules that need no player registry (scores, a final per category, official
categories; `archiveRules` in `src/data/archive-validation.ts`, through
`validateArchive`), because prerendered pages have no D1. The rules that check
pairs against the players (every pair has two registered players, every
player's category history uses official categories, and no one plays below
their official category on the tournament date; `archivePlayerRules`) run
against the D1 players in two places: the players admin list
(`/admin/jugadores`) shows a banner naming each tournament and its problems,
always, including between tournaments; and `/torneo/diagnostico` lists them
while a tournament is active (it redirects to `/torneos/` otherwise). Until a
problem is fixed, the annual tables silently skip that player. Freeze runs
both rule sets (`validateArchiveWithPlayers`).

**Public player pages (on demand from D1).** `/jugadores`, every profile
(`/jugadores/<slug>[/<periodo>]`), `/estadisticas[/<categoria>[/<periodo>]]`,
`/jugadores/registro.json`, `/torneo/diagnostico` and
`/sitemap-jugadores.xml` render on demand in the Worker and read players,
categories and the finished tournaments from D1 (`src/server/public/`), with
no per-isolate memo, so a correction to a finished tournament shows without a
deploy. Each page reads only what it shows: tournament outlines (name and
first match date, no match; `outlines`, `outlinesOf`) to resolve periods and
public profiles, then the pairs and matches of the period shown only
(`records`). Statistics read one year at most; a profile reads the
tournaments its player played; `/jugadores`, `registro.json` and the sitemap
read no match. An unknown player, period or category answers 404, and so does a
player without a public profile (no official category entry and no
federation tournament, `src/domain/public-profile.ts`). The pages answer only
at their trailing-slash URL (`/jugadores/<slug>/`) and redirect the other form
with a 301. When D1 fails, pages show `src/pages/500.astro` and
`registro.json` and the sitemap answer a 503, all uncached and without error
detail. Public responses carry
`Cache-Control: public, max-age=60` (browsers only: the CDN does not cache a
Worker's own response unless Workers Cache is turned on, which it is not).
`@astrojs/sitemap` only lists prerendered pages, so `robots.txt` also lists
`/sitemap-jugadores.xml`. To check that the on-demand pages match a static
build from before issue 09 (such as `main`), run
`scripts/compare-player-pages.ts` (usage in the file).

**Public tournament pages (on demand from D1).** `/torneos`,
`/torneos/<slug>` and `/api/torneos/<slug>.json` run on demand in the Worker
and read the finished tournaments through
`createD1ArchivedTournamentRepository` (`src/server/public/tournaments.ts`),
so a finished tournament added or corrected in D1 shows without a deploy.
A tournament page is a light shell: the server reads only that tournament's
summary (`summary`, one query) and renders its header
(`TournamentIdentity`, not hydrated), and the `TournamentFromEndpoint` island
fetches the pairs and matches from `/api/torneos/<slug>.json` (`get`) in the
browser, with a retry on failure. The endpoint's error bodies are stable
machine codes: 404 `{"error":"not-found"}`, which the island shows as a
tournament no longer available, and 500 `{"error":"unavailable"}`.
This keeps the Worker under the Free plan's CPU limit (issue 15). The list
and its sitemap read only summaries (`summaries`). An unknown slug, a draft
and a tournament in progress answer 404 (JSON for the endpoint). The
active-tournament card on `/torneos` still reads the Sheets configuration
(`activeTournamentConfig`, `hasActiveTournament()`). Caching, the
trailing-slash 301 and the error page work as for the player pages;
`robots.txt` lists `/sitemap-torneos.xml`. To check a running Worker
against the archive files, run `scripts/compare-tournament-data.ts` (usage in
the file): pair ids and the pair names listed in
`src/data/repositories/expected-pair-name-changes.ts` are the only accepted
differences.

**Never combine the bypass with `astro dev --host`** (or any other way of
exposing the dev server on the network). The loopback check reads the
hostname from the request's `Host` header, which anyone who can reach the dev
server can set to `localhost`, so they would be signed in as the bypass
email.

## Styling

Components use only the theme tokens from `src/styles/global.css`
(`background`, `foreground`, `accent`, `muted`, `border`, and the status
colors `danger`, `success`, `warning` with their `-subtle` and `-border`
variants), as in `text-danger` or `bg-success-subtle`. Never use Tailwind
palette colors such as `text-red-700` or `dark:text-red-300`: every token
already has a light and a dark value. A new color goes into `global.css` as a
token, with both values and WCAG AA contrast for text.

The exceptions are places that cannot read CSS variables: the react-pdf export
(`TournamentExportPdf.tsx`), the OG image templates, the inline styles of the
admin refusal pages (`src/server/access/responses.ts`), and the white plate
behind club logos.

## Useful commands

| Command                 | Purpose                                   |
| ----------------------- | ----------------------------------------- |
| `pnpm dev`              | Start the local development server        |
| `pnpm test`             | Run tournament logic tests                |
| `pnpm build`            | Type-check and build the production site  |
| `pnpm preview`          | Preview the latest local production build |
| `pnpm freeze -- --help` | Show archive command arguments (`main`)   |
| `pnpm format:check`     | Check formatting                          |
| `pnpm lint`             | Run linting                               |

## Main project locations

| Path                                             | Responsibility                                                   |
| ------------------------------------------------ | ---------------------------------------------------------------- |
| `src/components/tournament/ActiveTournament.tsx` | Tournament UI, fixture search, zones, and playoffs               |
| `src/data/`                                      | CSV parsing, match resolution, standings, and archive validation |
| `src/data/torneos/registro.json`                 | Index of historical tournaments                                  |
| `src/data/torneos/archivos/`                     | Frozen tournament snapshots                                      |
| `src/data/blog/`                                 | News and champion posts in Markdown                              |
| `scripts/freeze.ts`                              | Command-line archive workflow (retired on `feat/d1`)             |
| `.env.example`                                   | Required active-tournament environment variables                 |

## Before a tournament starts

- [ ] Copy the tournament spreadsheet template.
- [ ] Add categories, zones, pairs, and the initial fixture.
- [ ] Set Google Sheet sharing to anyone-with-link viewer.
- [ ] Set both active CSV URLs in Cloudflare Pages environment variables.
- [ ] Check the live site on a phone.
- [ ] Publish any registration or tournament announcement post.

## After a tournament ends

- [ ] Confirm every match has a final score in the Sheet.
- [ ] Run `pnpm freeze` (on `main`) and inspect the generated JSON diff.
- [ ] Commit and push the archive.
- [ ] Verify the new historical tournament page after deployment.
- [ ] Create the next active tournament spreadsheet.
