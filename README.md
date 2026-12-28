# Paleta Mendoza

Tournament fixtures, standings, playoffs, and news for Federación de Paleta de Mendoza.

Tournaments, the player registry and the clubs live in Cloudflare D1 and are
edited in the admin panel (see `.scratch/d1-migration/spec.md`).

## Quick path: run the site locally

```bash
pnpm install
pnpm db:migrate:local    # create the local D1 (under .wrangler/state)
pnpm db:seed:local       # the four clubs
pnpm dev
```

Open `http://localhost:4321`. To use the admin, put
`BETTER_AUTH_SECRET=<32+ random characters>` in `.dev.vars` (gitignored),
create your account with
`pnpm auth:admin -- --target local --email <you>` and sign in at
`/ingresar` (see "Admin login"). A fresh local D1 has no players or
tournaments; see "Players" to copy them from the preview database.

Before publishing code changes, run:

```bash
pnpm test
pnpm build
```

## How a torneo or an evento is run

Everything is entered in the admin panel (`/admin`), which writes to D1.
Nothing needs a redeploy: public pages read D1 on each request.

- **Torneo** (federation tournament): `/admin/torneos`. Official
  categories, counts for player stats and the annual tables, lights the
  header live dot while in progress. Only one can be in progress at a time.
- **Evento** (unofficial tournament): `/admin/eventos`. Its own categories,
  each with its own scoring; does not count for stats and never lights the
  live dot. Several can be in progress at once. "Mostrar en la lista de
  eventos" (on its create and edit forms, unticked by default) decides
  whether `/eventos` and the evento sitemap list it; unlisted (a
  cuadrangular), it is public by its link only and marked `noindex`. The
  admin can still change it once the evento finished ("Lista de eventos" on
  the evento's screen).

Steps, the same for both:

1. **Create it** ("Crear un torneo" at `/admin/torneos/nuevo`, "Crear un
   evento" at `/admin/eventos/nuevo`): name and host club (an evento also
   gets its page address, `/eventos/<slug>`). It starts as a `draft`, which
   is not public. An evento then gets its categories and their scoring;
   a torneo has one scoring for the whole tournament.
2. **Load the fixture:** pairs per category (and zone), then matches
   ("Agregar partido") with stage, day and time. Players must already be in
   the registry: only the admin creates them, in `/admin/jugadores`.
3. **Assign operators** (admin only, the tournament's "Operadores"). An
   operator account (`/admin/operadores`) sees only the torneos and eventos
   assigned to it, while in `draft` or `in_progress`.
4. **Start it** ("Empezar torneo" / "Empezar evento"): needs at least one
   pair and one match, and locks the scoring. The tournament becomes public.
5. **During play,** the admin or an operator loads results (tap a match
   card) and may set a **delay** in minutes ("Los partidos vienen con ~20 min
   de demora") and a short **notice**, both shown on the public page. Pairs
   can no longer be edited by an operator.
6. **Finish it** ("Terminar torneo" / "Terminar evento"): refused, with the
   problems listed, unless every match has a result and every category has
   a final. Clears delay and notice.
7. **Corrections after the finish:** the admin can still correct the pairs,
   matches and results of a finished torneo or evento through the same
   screens; each save re-runs the finish checks. No new match can be added,
   and a result can be changed but not cleared. The name, club, scoring and
   operators are locked.

| Status        | Public           | Who can edit                                               |
| ------------- | ---------------- | ---------------------------------------------------------- |
| `draft`       | No (404)         | Admin, assigned operators                                  |
| `in_progress` | Yes, live        | Admin; assigned operators (matches and results, not pairs) |
| `finished`    | Yes, the archive | Admin only (corrections, see step 7)                       |

"Pasar a borrador" takes an `in_progress` tournament back to `draft` (it
stops being public; results are kept). Changing the scoring in a draft
deletes every loaded result, behind a warning. Start, finish, back to draft,
scoring and operator assignment are admin only.

Public pages:

| Page                                          | What                                                    |
| --------------------------------------------- | ------------------------------------------------------- |
| `/torneos/`, `/torneos/<slug>/`               | Torneos, the one in progress first ("En curso")         |
| `/eventos/`, `/eventos/<slug>/`, `.../agenda` | Eventos (the URLs printed on QR codes)                  |
| `/api/torneos/<slug>.json`, `/api/eventos/…`  | The data the pages fetch; refreshed every 120 s in play |
| `/jugadores/`, `/estadisticas/`               | Players and stats, from finished torneos only           |

Old `/torneo` links (the pre-D1 pages) redirect (301) to `/torneos/`.

The header's live dot is on while a torneo is `in_progress` in D1, and links
to its `/torneos/<slug>/` page. The browser reads it from
`/api/torneo-en-juego.json` at most once a minute per tab, and a failed
request keeps the last answer.

### Scoring and standings

- Scoring is set per torneo, and per category in an evento (for example one
  set to 21). The federation default is best of three sets: regular sets to
  12 points, a deciding set to 7.
- Zone ranking order is: match difference, set difference, then total-point
  difference.
- There is no head-to-head tiebreaker. If all three differences are equal, pairs
  share the same position.
- Qualification to playoffs is entered manually. The site calculates zone
  tables but does not invent seeding rules between zones.

## D1 databases and migrations

| Database                  | Used by                                       | Wrangler config              |
| ------------------------- | --------------------------------------------- | ---------------------------- |
| local (`.wrangler/state`) | `pnpm dev`, `pnpm db:*:local`                 | `wrangler.jsonc` (`--local`) |
| `paleta-mendoza-preview`  | Worker Previews (every non-production branch) | `wrangler.preview-db.jsonc`  |
| `paleta-mendoza`          | The production Worker                         | `wrangler.jsonc`             |

The schema lives in `src/db/schema.ts`; migrations are SQL files in
`drizzle/`. To change the schema, edit `schema.ts`, run `pnpm db:generate`,
review the generated SQL, and apply it with `pnpm db:migrate:local`.
Migrations reach D1 only through `wrangler d1 migrations apply`; never use
`drizzle-kit push`.

**Remote databases: backup first.** Before applying a migration (or any
hand correction) to `paleta-mendoza-preview` or `paleta-mendoza`, export
the database and write down a Time Travel bookmark. The export blocks every
other request while it runs, so run it off-peak and never on a match day:

```sh
mkdir -p .wrangler/backups
npx wrangler d1 export paleta-mendoza --remote --output .wrangler/backups/backup-paleta-mendoza-$(date +%Y%m%d-%H%M).sql
npx wrangler d1 time-travel info paleta-mendoza   # write down the bookmark
npx wrangler d1 migrations list paleta-mendoza --remote
npx wrangler d1 migrations apply paleta-mendoza --remote
```

For the preview database use `paleta-mendoza-preview` with
`--config wrangler.preview-db.jsonc` (`pnpm db:migrate:preview` applies its
migrations). Apply to preview first, then production, then merge the code
that needs the migration. `wrangler d1 time-travel restore` can return a
database to an earlier point (it restores the whole database). How far back
depends on the Cloudflare plan: 7 days on Workers Free, 30 on Workers Paid.

## Publish changes

The site is a Cloudflare Worker with static assets, built by Workers Builds. A
push to `main` builds and deploys it to `https://paletamendoza.com.ar`; every
other branch gets a Preview URL. The build writes static output to
`dist/client` and the Worker to `dist/server`.

Workers Builds settings that the code depends on:

| Setting                          | Value                  |
| -------------------------------- | ---------------------- |
| Production branch                | `main`                 |
| Deploy command                   | `npx wrangler deploy`  |
| Non-production (Preview) command | `npx wrangler preview` |

The Preview command must stay `npx wrangler preview`. It reads the `previews`
block in `wrangler.jsonc`, which binds `DB` to the `paleta-mendoza-preview`
database. `npx wrangler versions upload` ignores that block and would bind the
top-level production `DB` to every branch build.

### Cutover from Cloudflare Pages

These steps replace the old Pages site with the Worker. Do them on a day with
no tournament, since moving the domain can cause a brief interruption. Delete
this section and `scripts/check-cutover.ts` afterwards.

1. Save the URLs of the current site:
   `npx tsx scripts/check-cutover.ts capture https://paletamendoza.com.ar`.
2. Check the Worker:
   `npx tsx scripts/check-cutover.ts check https://paleta-mendoza.thejuasz.workers.dev`.
3. Back up `paleta-mendoza` and write down the bookmark (see "D1 databases and
   migrations").
4. Disconnect the Pages project from the repo, so that merging to `main` does
   not start a Pages build.
5. Set the Worker's production branch to `main`, then merge `feat/d1` into
   `main`. In this order the merge is a production build, not a Preview. Check
   that the deployed version is the merge commit before going on.
6. Move `paletamendoza.com.ar` from the Pages project to the Worker.
7. Run the check again on `https://paletamendoza.com.ar`, sign in at
   `/ingresar` and save a change. If something is broken, move the domain back
   to the Pages project, which still serves its last deployment.
8. Redirect `paleta-mendoza.pages.dev` to the new domain.

Until step 6, `pnpm auth:admin -- --target production` needs
`--origin https://paleta-mendoza.thejuasz.workers.dev`, because its default is
the public domain.

### Admin login (Better Auth)

On the Worker, `/admin/*` and `/api/admin/*` render on demand
behind a Better Auth login with email and password
(`docs/adr/0001-replace-sheets-with-d1.md`, "Auth"). The admin signs in at
`/ingresar` and signs out with the "Cerrar sesión" button on every admin
page (a `POST` form to `/cerrar-sesion`). `src/middleware.ts` reads the
session on every admin request, on every hostname, and lets in only a user
whose role (the Better Auth admin plugin's `role`) is `admin`. The auth
tables (`user`, `account`, `session`, `verification`, `rate_limit`) live in
D1; the code is in `src/server/auth/`.

| Request                                  | Answer                                    |
| ---------------------------------------- | ----------------------------------------- |
| Admin page without a session             | 303 to `/ingresar` (and back after login) |
| `/api/admin/*` without a session         | JSON 401                                  |
| A session whose user is not `admin`      | 403 (pages and `/api/admin/*`)            |
| A session whose user is `admin`          | The admin page                            |
| `BETTER_AUTH_SECRET` unset or < 32 chars | 503 on every admin route (fail closed)    |

- **Sign-up is disabled.** Nobody can create an account by themselves; the
  admin account is created only by `pnpm auth:admin` (below).
- **Passwords:** at least 8 characters, no complexity rules. A wrong
  password and an unknown email get the same message. Hashes are PBKDF2
  (SHA-256, WebCrypto) instead of Better Auth's default scrypt, which is too
  CPU-heavy for the Workers Free plan, at 10,000 iterations (the NIST floor;
  see the ADR's accepted risks). Each hash stores its iteration count, so
  the count can change without breaking old hashes.
- **Better Auth loads lazily:** only the admin and login routes import it,
  so public pages never pay for it on a cold isolate
  (`src/tests/auth-chunk-build.test.ts` checks the build).
- **Sessions** last 30 days and slide with use. There is no cookie cache:
  signing out, a password set through a link, or a ban ends the session at
  once.
- **Rate limit:** 5 sign-in attempts per minute per IP (`cf-connecting-ip`),
  counted in D1 so every Worker isolate shares the count. The sixth attempt
  gets "Hiciste muchos intentos".
- **Set-password links** (`/crear-contrasena?token=…`) work once, for 72
  hours, and end the user's other sessions. There is no email provider: the
  links are copied and sent by WhatsApp. A link is a live credential; never
  paste one in a commit, a log or an issue. The database keeps only a hash
  of each token.
- **`/api/auth/*`** answers only `POST /api/auth/sign-in/email`; every other
  path is a 404 that never reaches Better Auth or D1
  (`src/server/auth/http-api.ts`).

Every admin and login response (`/ingresar`, `/crear-contrasena`,
`/cerrar-sesion`, `/api/auth/*`), admitted or refused, is sent with
`Cache-Control: no-store`, `X-Robots-Tag: noindex`, `X-Frame-Options: DENY`,
`Content-Security-Policy: frame-ancestors 'none'`, `X-Content-Type-Options:
nosniff` and `Referrer-Policy: no-referrer`. If checking the session fails
unexpectedly (for example D1 is unreachable), the answer is a 503 and the
admin page or endpoint never runs.

**CSRF.** The browser sends the session cookie on its own, so another site
could make an admin's browser send a request to `/api/admin`. The middleware
refuses any admin or login request other than `GET`, `HEAD` or `OPTIONS`
with a 403 unless `Sec-Fetch-Site` is `same-origin` (or, when a browser does
not send that header, `Origin` is this site's origin). That check runs before
the session is read. Because reads are not checked, **admin pages and
endpoints must never change data on `GET`** (or `HEAD`/`OPTIONS`); use
`POST`, `PUT`, `PATCH` or `DELETE` for anything that writes.

**`BETTER_AUTH_SECRET`** signs the session cookie. It must be random and at
least 32 characters; the Worker treats anything shorter as unset and answers 503. Only the owner sets it, in their own terminal. Generate one with
`openssl rand -base64 32`; Wrangler prompts for the value, so it never lands
in your shell history:

```sh
# Production Worker
npx wrangler secret put BETTER_AUTH_SECRET

# Worker Previews: they do not inherit production secrets. The base config is
# copied into each Preview when it is created.
npx wrangler preview base-config secret put BETTER_AUTH_SECRET

# Previews that already exist keep their old secrets; set it on each one
# (--name defaults to the current git branch).
npx wrangler preview secret put BETTER_AUTH_SECRET --name <preview-name>
```

A Preview without the secret answers 503 on every admin path. See
[Previews: Secrets](https://developers.cloudflare.com/workers/previews/configuration/#secrets).
Never add `BETTER_AUTH_SECRET` to `vars` in `wrangler.jsonc`; a test fails if
you do.

**The admin account** is created or recovered only by a script the owner
runs in their own terminal. It prints one set-password link (72 hours, one
use) on the target's public origin, and never prints, accepts or stores a
password:

```sh
pnpm auth:admin -- --target local --email someone@example.com [--name "Nombre"]
pnpm auth:admin -- --target preview --email someone@example.com --origin https://<preview>.workers.dev
pnpm auth:admin -- --target production --email someone@example.com
```

A new email gets an account with role `admin` and a random password nobody
knows; an existing email gets role `admin`, a new random password, all its
sessions ended and its older links cancelled. Either way, open the printed
link, choose a password and sign in at `/ingresar`.

The script reaches D1 through Wrangler's `getPlatformProxy` and runs the same
code as the Worker (`createAuth`, the PBKDF2 hasher, Better Auth's API):
`--target local` uses the local D1 of `astro dev` (`.wrangler/state/v3`);
`--target preview` and `--target production` bind `paleta-mendoza-preview` or
`paleta-mendoza` remotely with your Wrangler login (a throwaway config with
`remote: true` under the gitignored `.wrangler/tmp/`) and ask you to type the
target name first. `--origin` is required for `preview`, because every
Preview shares the preview database; it defaults to `http://localhost:4321`
for `local` and `https://paletamendoza.com.ar` for `production`. It needs no
secret: it never signs a session cookie.

**Local development** reads secrets from `.dev.vars` (gitignored): put
`BETTER_AUTH_SECRET=<32+ random characters>` there, run
`pnpm db:migrate:local`, then
`pnpm auth:admin -- --target local --email <you>` and sign in for real at
`http://localhost:4321/ingresar`. There is no dev bypass.

**Auth schema.** The auth tables in `src/db/schema.ts` are generated by the
Better Auth CLI: `pnpm auth:schema` writes `.wrangler/tmp/auth-schema.ts`
from `scripts/better-auth-schema.config.ts`; copy the tables into
`src/db/schema.ts` (keeping `onDelete: "restrict"`), then `pnpm db:generate`
and review the migration. Never run the CLI's `migrate` or
`drizzle-kit push`: migrations reach D1 only through
`wrangler d1 migrations apply`.

**Clubs admin (`/admin/clubes`).** Lists, creates and edits clubs in D1
(there is no delete). The forms are plain HTML posted to the page itself, so
they work without JavaScript; a successful save redirects to the list. The
rules live in `src/domain/club-validation.ts` (pure, unit-tested) and the
request handling in `src/server/admin/clubs.ts`. The logo is chosen from the
files already in `public/images/clubs/`, listed in `src/data/club-logos.ts`:
a new logo still needs a commit that adds the file and lists it. Public pages
read club names and logos from D1 (tournament headers, player pages), so an
admin edit shows on the next load. The one exception is the round club mark
in a tournament header (`src/components/tournament/ClubMark.tsx`), which
still reads its logo and alt text from `src/data/clubs.ts` by club id. To try it locally: `pnpm db:migrate:local`, `pnpm db:seed:local`, then
create your admin with `pnpm auth:admin -- --target local --email <you>` and
sign in at `/ingresar` (see "Admin login").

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
player ids differ between databases; the slug is the stable key.
`src/data/repositories/players.test.ts` tests the D1 repository over SQL
fixtures.

A fresh local D1 has no players. To work with the real ones, copy the clubs
and players of the preview database into it (a read of the preview database).
The copy only loads into a freshly migrated local D1: it inserts the clubs
itself, so it fails (`UNIQUE constraint failed: clubs.id`) after
`pnpm db:seed:local` or on a database that already has rows. To start over,
delete `.wrangler/state` (it removes every local D1 row, accounts included) and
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

Then create your admin with `pnpm auth:admin -- --target local --email <you>`.

**Tournaments (D1 `stages`, `tournaments`, `pairs`, `matches`).** D1 is
the only source of finished tournaments. The first four were imported once
per database from the archive JSON (issue 14; the production import is
recorded in `.scratch/d1-migration/issues/14-import-archived-tournaments.md`),
and the JSON and the import were deleted afterwards (issue 17). A fresh
local D1 has no tournaments; create one in `/admin/torneos` (see "How a
torneo or an evento is run") or insert rows with SQL, as the tests do. The
stages (Grupo 10, Repechaje 20, Cuartos de final 30, Semifinal 40, Final 50)
are inserted by a migration (`drizzle/0006_seed_stages.sql`), like the
categories; a new stage between two others is one `INSERT`. The database
refuses data the domain would reject: an unknown category, stage or player
and a pair without two players (foreign keys, NOT NULL), a player in two
pairs of one tournament and category (triggers and an expression index in
`drizzle/0007_pairs_player_rules.sql`, which drizzle-kit cannot express), a
match side from another tournament or category (composite foreign keys),
sets without both sides, a malformed `scheduled_at`, and a second
`in_progress` tournament. Every delete is restricted.
`src/db/tournament-tables.test.ts` pins each constraint.

The D1 read model (`createD1ArchivedTournamentRepository`) stores no display
date, host club, logo, `alcance` or pair name: it derives them on read, so a
pair name shows the registry spelling of its players.
`src/data/repositories/archived-tournaments.test.ts` tests it over SQL
fixtures, and `src/data/repositories/public-page-reads.test.ts` checks every
store of the public pages against the in-memory reference
(`src/data/repositories/memory.ts`) and the domain (`buildPlayerStats`,
`buildAnnualTables`), page by page over the sitemap.

**Archive validation.** There are no archive files to validate. Each rule
moved where it now belongs:

| Rule                                                   | Now                                                                                                                     |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Official categories                                    | Foreign keys `pairs.category_id`, `matches.category_id` and `player_categories.category_id` to `categories`             |
| Every pair has two registered players                  | Foreign keys `pairs.player_1_id` and `player_2_id` to `players`, NOT NULL                                               |
| Every match scored, valid scores, a final per category | The finish checks (`src/domain/tournament-finish.ts`, pure), run when the admin finishes or edits a finished tournament |
| No one below their official category                   | A diagnostic (`src/server/public/archive-player-problems.ts`)                                                           |

No constraint can express the last rule: it depends on the player's category
history on the tournament date (its first match date). It runs against D1 on
the players admin list (`/admin/jugadores`), which shows a banner naming each
tournament and its problems, always, including between tournaments. Until a
problem is fixed, the annual tables silently skip that player.

**Public player pages (on demand from D1).** `/jugadores`, every profile
(`/jugadores/<slug>[/<periodo>]`), `/estadisticas[/<categoria>[/<periodo>]]`,
`/jugadores/registro.json` and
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
and its sitemap read only summaries (`summaries`). An unknown slug and a draft
answer 404 (JSON for the endpoint); `finished` and `in_progress` are public. The page of the
tournament in progress refreshes its data every 120 seconds while the tab is
visible (none while hidden, once on return when stale), one at a time, and
stops after 30 minutes with no interaction until the next one. A failed
refresh keeps the data on screen (after two in a row the page says so, with
the time of the data shown), and a 404 (back to draft) stops it. Caching, the
trailing-slash 301 and the error page work as for the player pages;
`robots.txt` lists `/sitemap-torneos.xml`.

## Styling

Components use only the theme tokens from `src/styles/global.css`
(`background`, `foreground`, `accent`, `muted`, `border`, and the status
colors `danger`, `success`, `warning` with their `-subtle` and `-border`
variants), as in `text-danger` or `bg-success-subtle`. Never use Tailwind
palette colors such as `text-red-700` or `dark:text-red-300`: every token
already has a light and a dark value. A new color goes into `global.css` as a
token, with both values and WCAG AA contrast for text.

The exceptions are places that cannot read CSS variables: the OG image
templates, the inline styles of the
admin refusal pages (`src/server/access/responses.ts`), and the white plate
behind club logos.

## Useful commands

| Command                   | Purpose                                             |
| ------------------------- | --------------------------------------------------- |
| `pnpm dev`                | Start the local development server                  |
| `pnpm test`               | Run the tests                                       |
| `pnpm build`              | Type-check and build the production site            |
| `pnpm preview`            | Preview the latest local production build           |
| `pnpm format:check`       | Check formatting                                    |
| `pnpm lint`               | Run linting                                         |
| `pnpm db:generate`        | Generate a migration from `src/db/schema.ts`        |
| `pnpm db:migrate:local`   | Apply migrations to the local D1                    |
| `pnpm db:migrate:preview` | Apply migrations to `paleta-mendoza-preview`        |
| `pnpm db:seed:sql`        | Build the clubs seed SQL from `src/data/clubs.ts`   |
| `pnpm db:seed:local`      | Load the clubs into the local D1                    |
| `pnpm db:seed:preview`    | Load the clubs into `paleta-mendoza-preview`        |
| `pnpm auth:schema`        | Generate the Better Auth tables (see "Auth schema") |
| `pnpm auth:admin`         | Create or recover the admin account                 |

## Main project locations

| Path                                             | Responsibility                                        |
| ------------------------------------------------ | ----------------------------------------------------- |
| `src/components/tournament/ActiveTournament.tsx` | Tournament UI, fixture search, zones, and playoffs    |
| `src/data/`                                      | Match resolution, standings, and repositories         |
| `src/data/repositories/d1.ts`                    | D1 repositories: players, clubs, finished tournaments |
| `src/data/blog/`                                 | News and champion posts in Markdown                   |
| `src/pages/admin/`, `src/server/admin/`          | Admin panel pages and their request handling          |
| `src/db/schema.ts`, `drizzle/`                   | D1 schema and migrations                              |

## Before a tournament starts

- [ ] Every player is in `/admin/jugadores` with the right category.
- [ ] Create the torneo or evento, load its pairs and matches, and assign
      its operators.
- [ ] Start it ("Empezar torneo" / "Empezar evento") and check its public page on a phone.
- [ ] Publish any registration or tournament announcement post.

## After a tournament ends

- [ ] Every match has a result; finish it ("Terminar torneo" / "Terminar evento").
- [ ] Verify its page on `/torneos/` or `/eventos/`.
- [ ] Publish the champions post.
