# 18: Better Auth login for the admin, replacing Basic Auth

**What to build:** The admin signs in with email and password through Better Auth, and HTTP Basic Auth is deleted. This issue lays the foundation that issue 19 (operator accounts) builds on: the auth tables, password hashing, the login, logout and set-password pages, the session middleware, login rate limiting and the script that creates the admin. Decisions: ADR "Auth" and "Accounts and roles" (owner, 2026-12-10).

- **Tables:** generate Better Auth's Drizzle schema (`user`, `account`, `session`, `verification`, `rateLimit`, plus the admin plugin's `role`, `banned`, `banReason`, `banExpires` on `user`) into `src/db/schema.ts` with the Better Auth CLI `generate`, then `pnpm db:generate` a versioned migration. The same migration drops `admins` (the admin plugin's `role` replaces it). Never use the Better Auth CLI `migrate` or `drizzle-kit push`: migrations reach D1 only through `wrangler d1 migrations apply`, as for every other table.
- **Auth instance:** one factory in `src/server/auth/` (for example `createAuth(env)`), built per request from the D1 binding, because the binding only exists inside the request. `drizzleAdapter(db, { provider: "sqlite" })` is set there and nowhere else, so a move to Postgres changes one line. Pages and the middleware use the factory, never the adapter.
  - `emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 8, resetPasswordTokenExpiresIn: 259200, revokeSessionsOnPasswordReset: true, sendResetPassword }`. `sendResetPassword({ user, url, token })` sends nothing: it hands the token back to the caller, which builds the link on the current origin (see the script below; issue 19 reuses it).
  - `session: { expiresIn: 2592000 }` (30 days) with the default sliding refresh (`updateAge`), so the session renews with use. No cookie cache: it would let a revoked or banned session keep working until the cache expired.
  - `password: { hash, verify }`: a custom PBKDF2-SHA-256 hasher on WebCrypto (`crypto.subtle`), in place of the default scrypt. Store the algorithm, iteration count and salt with the hash (for example `pbkdf2-sha256$<iterations>$<salt>$<hash>`), so the count can change later without breaking old hashes. Compare in constant time. Workers' WebCrypto refuses PBKDF2 above 100,000 iterations; pick the count from the CPU measurement below.
  - The admin plugin, with its default roles: `admin` is the admin; `user` is an operator (issue 19). Keep that mapping in one place.
  - `secret` from the Worker secret `BETTER_AUTH_SECRET`. Unset or shorter than 32 characters: every protected route answers 503 (fail closed, as today).
  - Rate limiting (see below), and `advanced.ipAddress.ipAddressHeaders: ["cf-connecting-ip"]`: a Worker request carries no `X-Forwarded-For`, so without it every visitor would share one bucket.
- **Routes:** Better Auth's handler at `src/pages/api/auth/[...all].ts` (`prerender = false`). Pages, all on demand, mobile first, large plain text:
  - `/ingresar`: "Ingresar", fields "Correo" and "Contraseña", a "Mostrar contraseña" toggle and an "Ingresar" button. A wrong email or password shows "El correo o la contraseña no son correctos." and never says which. After signing in, the admin lands on `/admin` (or on the admin page they first asked for, same-origin paths only).
  - `/crear-contrasena?token=…`: "Elegí tu contraseña" (at least 8 characters, "Mostrar contraseña" toggle, button "Guardar contraseña"). It calls `resetPassword`. A used, expired or unknown link shows "Este enlace ya no sirve. Pedile uno nuevo al administrador." On success it goes to `/ingresar` with "Listo. Ya podés ingresar con tu nueva contraseña."
  - Logout: a "Cerrar sesión" button (a `POST` form, never a link) on every admin page, which ends the session and goes to `/ingresar`.
- **Middleware** (`src/middleware.ts`): the admin guard reads the Better Auth session instead of Basic Auth. Keep what is there: route classification by matched route and raw path (`adminRouteKind`), the prerender check, the same-origin write check (`csrf.ts`; session cookies are sent automatically too), `ADMIN_HEADERS` on every admin response, and fail-closed 503 with only the error's type logged.
  - No session: admin pages redirect to `/ingresar`; `/api/admin/*` answers a JSON 401.
  - A session whose user is not `admin`: admin pages and `/api/admin/*` answer 403. (Issue 19 sends operators to their own page.)
  - `Astro.locals.admin` becomes the signed-in user (`id`, `name`, `email`, `role`); update the admin pages that read it.
  - `/ingresar`, `/crear-contrasena` and `/api/auth/*` answer `Cache-Control: no-store`, `X-Robots-Tag: noindex` and the frame headers, and are not in any sitemap.
- **Rate limit:** `rateLimit: { enabled: true, storage: "database", customRules: { "/sign-in/email": { window: 60, max: 5 } } }`, so 5 login attempts per minute per IP. Database storage, because Worker memory is not shared across isolates. `enabled: true` because Better Auth turns it off outside production by default. The limit only applies to requests that go through Better Auth's handler: if `/ingresar` posts to an Astro endpoint that calls `auth.api.signInEmail` directly, prove with a test that the limit still applies, or post to the handler. The sixth attempt within a minute shows "Hiciste muchos intentos. Esperá un minuto y probá de nuevo."
- **Admin script** (`scripts/auth-admin.ts`, `pnpm auth:admin -- --target local|preview|production --email <email>`): creates the admin account if the email is new (role `admin`, name from `--name` or the email, a random unknown password), or recovers it if it exists (sets a new random password and revokes its sessions). Either way it prints one link to `/crear-contrasena`, valid for 72 hours, on the target's public origin. The owner runs it in their own terminal with their own Wrangler login; it reaches D1 through Wrangler (for example `getPlatformProxy` with a remote binding, or a generated SQL file run with `wrangler d1 execute`; pick the one that reuses the same `createAuth` and PBKDF2 code, and document it).
  - The password never passes through a terminal argument, the repo, a log or the conversation. The random password is never printed. The link is printed once and not written to disk.
  - No admin is created anywhere else: not in a migration, not on deploy, not in the UI, and no default password on Previews.
- **Delete Basic Auth and the `admins` table:** `src/server/access/basic-auth.ts` and its test, `IdentityResolver`, `resolveAdminAccess` and `devBypassEmail` in `admin-guard.ts` (keep `adminRouteKind`), `WWW_AUTHENTICATE` and `BASIC_AUTH_REALM` in `responses.ts` (rewrite the 401 copy, which tells the user to reload), `AdminRepository` and `createD1AdminRepository` with `src/data/repositories/admins.test.ts`, the `admins` table in `schema.ts`, `buildAdminSeedSql` in `src/db/seed.ts` and its test, `scripts/build-admin-seed.ts` and the `db:admin:*` package scripts.
  - The dev bypass (`ADMIN_DEV_BYPASS_EMAIL`) goes too: locally, run the admin script with `--target local` and sign in for real. Delete `src/tests/admin-dev-bypass-build.test.ts` and its step in `.github/workflows/ci.yml` (keep the sitemap check in that step).
  - Rewrite `src/tests/admin-middleware.test.ts` and `src/server/access/admin-guard.test.ts` for sessions. In `src/tests/wrangler-d1-bindings.test.ts`, forbid `BETTER_AUTH_SECRET` as a `var` instead of `ADMIN_PASSWORD`.
  - Update the README "Admin login" section, the `wrangler.jsonc` comment above `d1_databases`, `src/env.d.ts` and the comments in `middleware.ts` and `csrf.ts`.
- **CPU measurement:** measure the CPU time of a login (`POST` sign-in) and of an admin page with a session on the PR's Preview, from Workers Logs or `wrangler tail`. **At most 40 requests in all** for this measurement, counted and recorded here. Record the PBKDF2 iteration count, p50 and the highest value. If a login is over 10 ms of CPU, lower the count and measure again inside the same 40-request budget; if no count above 50,000 fits, stop and report.

**Who:** an agent. The production migration and `BETTER_AUTH_SECRET` are set by the owner (or by Juan with the owner's OK) after a backup, never by the agent.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] With no session, `/admin` and every admin page redirect to `/ingresar`, and `/api/admin/*` answers a JSON 401
- [ ] The admin signs in at `/ingresar` with the right email and password and lands on `/admin`; a wrong password and an unknown email get the same message
- [ ] A signed-in user without the `admin` role gets 403 on admin pages and on `/api/admin/*`
- [ ] `POST /api/auth/sign-up/email` fails: nobody can create an account by themselves
- [ ] A password shorter than 8 characters is refused on `/crear-contrasena`; one of 8 characters with no digits or symbols is accepted
- [ ] A set-password link works once: a second use of the same link shows "Este enlace ya no sirve" (tested against D1, which has no interactive transactions)
- [ ] A set-password link older than 72 hours is refused (tested with a moved clock or an expired row)
- [ ] Setting a password through a link revokes the user's other sessions
- [ ] "Cerrar sesión" ends the session: the old cookie no longer opens `/admin`
- [ ] A session used within 30 days keeps working and its expiry moves forward; one unused for more than 30 days sends the user to `/ingresar`
- [ ] The sixth login attempt from one IP within a minute is refused with the "muchos intentos" message, across isolates (stored in D1), while another IP can still sign in
- [ ] A cross-site `POST` to `/api/admin/*` with a valid session cookie is refused with 403 before any handler runs
- [ ] `BETTER_AUTH_SECRET` unset or too short: every admin route answers 503
- [ ] Hashes are PBKDF2, not scrypt; a hash verifies with the right password, fails with a wrong one, and keeps verifying after the iteration count changes
- [ ] `pnpm auth:admin -- --target local --email …` creates the admin and prints a link that sets the password; running it again for the same email replaces the password, signs out the old sessions and prints a new link
- [ ] No file, script, test or comment mentions `ADMIN_PASSWORD`, `IdentityResolver`, Basic Auth, `ADMIN_DEV_BYPASS_EMAIL` or the `admins` table, except old migrations and resolved issues
- [ ] Login CPU and admin-page CPU on the Preview recorded here, with the iteration count, in 40 requests or fewer
- [ ] Checked by hand on `astro dev` against local D1 and on the PR's Preview against the preview database

**Out of scope:**

- Operator accounts, their panel screen and their landing page (issue 19).
- Assigning operators to tournaments, and what an operator can do in a tournament: phase 4a. Until then an operator has no tournaments.
- Email of any kind: there is no email provider. Links are copied and sent by WhatsApp.
- Two-factor login, social login, password complexity rules and creating admins in the UI.

**Notes and constraints:**

- **Production database.** Agents never run remote commands against `paleta-mendoza` (no `migrations apply --remote`, no `d1 execute --remote`, no admin script with `--target production`). The orchestrator applies the production migration only with the owner's OK and after `wrangler d1 export`. Do not merge before that, because the `feat/d1` Worker reads the production database. After the migration the owner runs the admin script against production in their own terminal; until then nobody can sign in to the `feat/d1` admin, which is expected.
- **Secrets.** `BETTER_AUTH_SECRET` is set only by the owner in their own terminal: `npx wrangler secret put BETTER_AUTH_SECRET` (production), `npx wrangler preview base-config secret put BETTER_AUTH_SECRET` (new Previews) and `npx wrangler preview secret put BETTER_AUTH_SECRET --name <preview-name>` (existing ones). Locally it goes in `.dev.vars`. Never in `vars`, the repo, a log or the conversation. The owner deletes `ADMIN_PASSWORD` from production and the Previews after this is merged.
- **CPU.** 10 ms per request on Workers Free. PBKDF2 is native but still counts. Only the login and the set-password submit hash; a normal admin request reads the session.
- **Reads.** The 5M rows per day are shared across the account (production, preview and every Preview). Each admin request now reads its session (one indexed lookup), and each login attempt reads and writes a rate-limit row. Keep the CPU measurement at 40 requests or fewer, and never load-test the login.
- **Origins.** The Worker answers on workers.dev, Preview URLs and, after cutover, the custom domain. Build the set-password link from the request's (or the script target's) origin, not a fixed `baseURL`, and check that Better Auth's origin check accepts each of them without accepting other sites.
- **Portability.** Nothing outside `src/server/auth/` knows Better Auth uses D1. No raw SQLite in auth code.

## Comments
