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

- [x] With no session, `/admin` and every admin page redirect to `/ingresar`, and `/api/admin/*` answers a JSON 401
- [x] The admin signs in at `/ingresar` with the right email and password and lands on `/admin`; a wrong password and an unknown email get the same message
- [x] A signed-in user without the `admin` role gets 403 on admin pages and on `/api/admin/*`
- [x] `POST /api/auth/sign-up/email` fails: nobody can create an account by themselves
- [x] A password shorter than 8 characters is refused on `/crear-contrasena`; one of 8 characters with no digits or symbols is accepted
- [x] A set-password link works once: a second use of the same link shows "Este enlace ya no sirve" (tested against D1, which has no interactive transactions)
- [x] A set-password link older than 72 hours is refused (tested with a moved clock or an expired row)
- [x] Setting a password through a link revokes the user's other sessions
- [x] "Cerrar sesión" ends the session: the old cookie no longer opens `/admin`
- [x] A session used within 30 days keeps working and its expiry moves forward; one unused for more than 30 days sends the user to `/ingresar`
- [x] The sixth login attempt from one IP within a minute is refused with the "muchos intentos" message, across isolates (stored in D1), while another IP can still sign in
- [x] A cross-site `POST` to `/api/admin/*` with a valid session cookie is refused with 403 before any handler runs
- [x] `BETTER_AUTH_SECRET` unset or too short: every admin route answers 503
- [x] Hashes are PBKDF2, not scrypt; a hash verifies with the right password, fails with a wrong one, and keeps verifying after the iteration count changes
- [x] `pnpm auth:admin -- --target local --email …` creates the admin and prints a link that sets the password; running it again for the same email replaces the password, signs out the old sessions and prints a new link
- [x] No file, script, test or comment mentions `ADMIN_PASSWORD`, `IdentityResolver`, Basic Auth, `ADMIN_DEV_BYPASS_EMAIL` or the `admins` table, except old migrations and resolved issues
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

- 2026-12-10 (agent, branch `feat/d1-better-auth-login`): implemented; open items are the Preview CPU measurement and the Preview hand check (both need the migration and `BETTER_AUTH_SECRET` on the preview database, which only the orchestrator/owner apply).
  - **Better Auth 1.7.30**, `drizzleAdapter` from `better-auth/adapters/drizzle` with `provider: "sqlite"` set only in `src/server/auth/create-auth.ts`; `drizzle(D1)` only in `src/server/auth/d1.ts`. `createAuth({ database, secret, origin })` returns `{ auth, issueSetPasswordToken(email) }`: `sendResetPassword` stores the token in a per-instance map instead of sending anything, and the caller builds `<origin>/crear-contrasena?token=…` with `setPasswordLink` (`src/server/auth/set-password-link.ts`). `baseURL` is the request's origin (the script's target origin), so Better Auth's origin check trusts exactly that origin on workers.dev, Preview URLs and the custom domain, and nothing else.
  - **Reusable for issue 19** (`src/server/auth/accounts.ts`): `replacePassword` (random unknown password, creating the credential account if missing), `revokeSessions`, `revokeSetPasswordLinks` (deletes the user's `reset-password:*` verification rows through Better Auth's adapter, no raw SQL) and `randomUnknownPassword`. Roles live in `src/server/auth/roles.ts` (`admin` = admin, `user` = operator).
  - **Schema:** generated with the Better Auth CLI (`pnpm auth:schema`, config `scripts/better-auth-schema.config.ts`) and pasted into `src/db/schema.ts` with two hand edits: foreign keys `restrict` instead of `cascade` (the schema rule; users are never deleted) and no Drizzle `relations`. Migration `drizzle/0008_better_auth.sql` creates the five tables and drops `admins`. drizzle-kit asks interactively whether a new table is `admins` renamed, so it was generated in two steps (add tables, then drop `admins`) and folded into one migration and one snapshot by hand; `pnpm db:generate` reports no further changes. Applied locally only.
  - **Login form:** `/ingresar` posts to itself; the page calls `auth.handler` with an internal `POST /api/auth/sign-in/email` (JSON, `cf-connecting-ip` and `User-Agent` forwarded, `Origin` = own origin), so the database rate limit applies exactly as on the public endpoint. Tested in `src/server/auth/pages.test.ts` (sixth attempt from one IP gets "Hiciste muchos intentos", another IP still signs in). Better Auth only accepts JSON bodies, so a no-JavaScript form could not post to the handler directly.
  - **Rate limit:** `customRules["/sign-in/email"] = { window: 60, max: 5 }` overrides Better Auth's built-in sign-in rule (3 per 10 s). The test asserts the count is a `rate_limit` row in D1 (with `storage: "memory"` the cross-instance test alone still passed, because the memory store is module-global in one process).
  - **Extra hardening:** `disabledPaths: ["/request-password-reset"]`, so links are issued only on the server (the HTTP route answers 404; server calls are unaffected). Better Auth's logger is replaced by one that logs the message and only the type of any error (a D1 error message reached the logs otherwise).
  - **Sessions:** 30 days, default `updateAge` (1 day), no cookie cache. The middleware reads the session with `returnHeaders: true` and copies any `Set-Cookie` onto the response, so the browser cookie slides with the session row. A session read is 2 indexed D1 statements; a successful sign-in is 6 (rate-limit read and write, user, account, user, session insert), a failed one 4.
  - **Logout:** `POST /cerrar-sesion` (GET answers 405), a form button in `AdminLayout` and on `/admin`.
  - **`/crear-contrasena` GET** checks the token first (one verification lookup), so a used or expired link says "Este enlace ya no sirve" before the user types anything. A short password answers 422 and leaves the link usable.
  - **Middleware:** login routes (`/ingresar`, `/crear-contrasena`, `/cerrar-sesion`, `/api/auth/*`) get `ADMIN_HEADERS`, the same-origin write check and the prerender check, and are excluded from the sitemap (filter and build test updated). No session: pages 303 to `/ingresar?volver=<path>` (only same-origin `/admin` pages are honored), API JSON 401; non-admin: 403; secret unset or < 32 chars: 503; session lookup throws: 503 with only the error type logged. `Astro.locals.admin` is `{ id, name, email, role }`.
  - **Admin script:** `pnpm auth:admin -- --target local|preview|production --email … [--name …] [--origin …]`. It reaches D1 with Wrangler's `getPlatformProxy`: local uses `.wrangler/state/v3`; preview and production write a throwaway config with `remote: true` under `.wrangler/tmp/` and ask the owner to type the target name. `--origin` is required for preview (all Previews share one database). It uses a random throwaway secret (it never signs a cookie). Run by hand on local D1: created, then recovered; the link set the password and signed in.
  - **PBKDF2:** 60,000 iterations (`PBKDF2_ITERATIONS`). Local timings on an Apple M4 Max: Node `hashPassword`/`verifyPassword` p50 4.7 ms at 60k (4.0 ms at 50k, 7.8 ms at 100k); inside local workerd (`wrangler` `unstable_dev`), one `deriveBits` request p50 5.1 ms wall at 60k against 1.8 ms for an empty request, so about 3.3 ms of PBKDF2 (about 2.8 ms at 50k, 5.9 ms at 100k). Node CPU for a whole sign-in is not meaningful locally: each D1 round trip through the Miniflare proxy costs about 1.6 ms of Node CPU that a Worker does not pay. The 100,000 cap is **not verified**: local workerd accepted 100,001 and 200,000 iterations, so if the cap exists it is enforced only on Cloudflare's edge; the code stays well below it.
  - **Hand check on `astro dev` (local D1):** no session → 303 to `/ingresar?volver=%2Fadmin%2Fclubes`; `/api/admin/*` → JSON 401; link page 200 with `no-store`, `noindex`, `no-referrer`; 7-character password 422; `abcdefgh` → 303 to `/ingresar?listo=1` with the "Listo" message; same link again 410 "Este enlace ya no sirve"; wrong password 401 with the right message; cross-site login POST 403; right password → 303 to `/admin/clubes`; `/admin` 200 with the name and "Cerrar sesión"; sign-up 400; `request-password-reset` 404; cross-site logout 403; GET logout 405; logout → `/ingresar`, and the old cookie redirects to `/ingresar`; rate limit 429 with "Hiciste muchos intentos" once five attempts from the IP were spent. The "Mostrar contraseña" toggle was not clicked in a real browser.
  - **Preview steps for the orchestrator** (not done by the agent): back up and apply `0008_better_auth.sql` to `paleta-mendoza-preview` (`pnpm db:migrate:preview`); the owner sets `BETTER_AUTH_SECRET` on the PR's Preview (`npx wrangler preview secret put BETTER_AUTH_SECRET --name <preview-name>`) and runs `pnpm auth:admin -- --target preview --email <owner> --origin <Preview URL>`; then measure within 40 requests (see the PR).
- 2026-12-10 (agent, review follow-up approved by the owner):
  - **`/api/auth/*` allow-list:** only `POST /api/auth/sign-in/email` reaches Better Auth (`src/server/auth/http-api.ts`); every other path, the admin plugin's included, is a 404 before Better Auth runs. The browser never calls Better Auth directly (the login pages call it on the server), so sign-in is kept only as the endpoint `/ingresar` itself uses, sharing its per-IP bucket.
  - **Rate limit writes only for sign-in:** `customRules` is `{ "/sign-in/email": 5/60 s, "/**": false }`. In 1.7.30 `resolveRateLimitConfig` takes the first matching key, and `false` skips the limiter (no row). This also covers server-side calls to `auth.handler`.
  - **Hashed set-password tokens:** `verification.storeIdentifier: { hash }` (1.7.30 also accepts `"hashed"`, but that hashes the whole identifier and loses the `reset-password:` prefix that `revokeSetPasswordLinks` deletes by). Rows are `reset-password:<SHA-256 base64url>`; Better Auth hashes on create, find and consume, so the link check on `/crear-contrasena` works unchanged. Links issued before this change stop working (none exist outside local D1).
  - **Fail closed:** the middleware now answers every login route with 503 while `BETTER_AUTH_SECRET` is unset, before the route runs.
  - **Cookies:** `advanced.useSecureCookies` is set from the origin (https → `__Secure-`, `Secure`, `HttpOnly`, `SameSite=Lax`).
  - Mutation checks: dropping `ipAddressHeaders`, the `"/**": false` rule, the hashing or the allow-list each fails at least one test.
  - Accepted risks (PBKDF2 at 60k, token in the URL reaching Workers Logs) recorded in the ADR.
- 2026-12-10 (agent, edge CPU follow-up, owner-approved):
  - **PBKDF2 at 10,000 iterations** (the NIST SP 800-63B floor; owner's decision). A Preview probe measured 60,000 iterations at 10.5–11.7 ms on the edge, against 3.3 ms locally, which is about 0.18 ms per 1,000 iterations. Hashes made at 60,000 still verify (tested). The ADR's accepted-risk line is updated.
  - **Better Auth loads lazily.** The middleware imports `src/server/auth/worker.ts` only in the admin and login branches, and `worker.ts` imports `d1.ts` only when it builds an instance. The path helpers moved to `src/server/auth/paths.ts`, so `LogoutButton` and the middleware no longer pull in `pages.ts`. `create-auth.ts` imports `better-auth/minimal`, which exists in 1.7.30, has no Kysely, works with the Drizzle adapter and the admin plugin, and still runs `pnpm auth:schema`.
  - **Upload size** (`wrangler deploy --dry-run`): 3422.72 KiB before, 2884.60 KiB after (gzip 768.67 → 673.65 KiB). The create-auth chunk went from 1.67 MB to 1.13 MB. In the built graph, the entry, the middleware and every public route are free of it; `src/tests/auth-chunk-build.test.ts` checks this in CI.
  - **Preview re-measure** (version `019c3b40`, 16 requests, CPU from `workersInvocationsAdaptive`, one row per request). "Cold" means a new isolate (`startupCpuTimeUs` > 0); "request" is `cpuTimeUs` minus startup.

    | Step | Cold: startup p50 / max | Cold: request p50 / max | Warm: p50 / max |
    | --- | --- | --- | --- |
    | `GET /torneos/` (6) | 51.1 / 62.7 ms (n=5) | 12.3 / 13.8 ms | 8.1 ms (n=1) |
    | `GET /ingresar` (5) | 34.4 / 58.6 ms (n=4) | 40.7 / 81.3 ms | 3.0 ms (n=1) |
    | `POST /ingresar`, unknown email (5) | 32.4 / 57.1 ms (n=2) | 69.5 / 127.9 ms | 23.3 / 138.1 ms (n=3: 18.3, 23.3, 138.1) |

    - Nearly every request landed on a new isolate.
    - The 138 ms warm POST is most likely the first auth request on an isolate that had only served public pages, so it paid the lazy load.
    - The earlier version's rows on this Preview show startup at 31–69 ms, the same range, so `startupCpuTimeUs` here is mostly noise from the Preview machines, not Better Auth: Better Auth is no longer in the static graph.
    - A warm sign-in at 18–23 ms is down from 35–74 ms, but it is still above 10 ms. Open: find what besides PBKDF2 (about 2 ms at 10k) costs CPU in a sign-in.
    - Not signed in as the owner; no users created.
- 2026-12-10 (agent, local CPU profile, owner-approved fix):
  - **Method.** Node 22 with `--experimental-async-context-frame` and CPU profiles taken through the inspector (20 µs sampling). D1 was an in-process node:sqlite shim that counts statements, because Miniflare's proxy adds about 1.6 ms of Node CPU per round trip. Each process was new and was seeded with raw SQL, so no Better Auth code had run before. Each request built a new instance, as in the Worker. Figures are the median of 30 processes, from ablations that switched off one feature at a time. Nothing was sent to Cloudflare. The edge estimate is local ×3, plus 0.5 ms per D1 statement (issue 16).
  - **Finding: no single hot spot.** Once V8 has optimized the code (300 calls), a sign-in costs 1.4 ms and a session read 0.23 ms. In a new process, calls 2–5 cost 3.6 ms and 1.3–2.0 ms, and call 1 costs 22 ms and 15 ms. An isolate on the edge serves only a few auth requests, so V8 never optimizes this code. A "warm" edge request runs all of Better Auth, Drizzle and zod unoptimized.

    | Step (sign-in, right password, calls 2–5) | Local ms | Edge estimate |
    | --- | --- | --- |
    | Building the instance (`createAuth`) | 0.47 | 1.4 |
    | Router path: Request/Response objects, JSON body, routing (handler against `api.signInEmail`) | 0.85 | 2.5 |
    | Origin check | < 0.05 | < 0.15 |
    | Rate limit (logic; its 2 statements are counted under D1) | 0.32 | 1.0 |
    | Admin plugin's banned check when a session is created | 0.38 | 1.1 |
    | PBKDF2 at 10k, with importKey | 1.06 | about 2 (measured on the edge) |
    | Zod (profile self-time, part of the rows above) | about 0.5 | about 1.5 |
    | Rest of the endpoint (adapter, Drizzle, session creation, HMAC cookie) | about 0.5 | 1.5 |
    | D1: 6 statements | — | 3 |
    | GC (profile) | about 0.6 | about 1.8 |
    | Astro, middleware and page render | not measured | about 2 (from warm `GET /ingresar`) |
    | **Total sign-in** | 3.6 | **about 16–20** (measured 18–23) |
    | Session read, Better Auth (2 statements) | 1.3–2.0 | about 5–7 (measured 6–12) |
    | Session read, quick path (1 statement) | 0.38 | about 1.6 |

  - **Statements.** A sign-in with the right password makes 6: the rate-limit read and write, the user by email, the credential account, the user by id (the admin plugin's banned check) and the session insert. A wrong password makes 4 and an unknown email 3. A session read through Better Auth makes 2: without a Drizzle relational schema, the adapter's join falls back to two queries.
  - **Fix shipped: the session read skips Better Auth** (`src/server/auth/session-store.ts`, `d1-session.ts`, `worker.ts`). `lookupSession` checks the cookie's HMAC with WebCrypto and reads the session joined with its user in one Drizzle query. It answers signed-in or anonymous only when Better Auth would give the same answer and write nothing. Everything else goes to Better Auth: a session due to slide forward, an expired or missing row, a session_data or dont_remember cookie. Admin pages no longer load the Better Auth chunk, except once a day for the slide; `auth-chunk-build.test.ts` checks the worker chunk. Raw SQL instead of Drizzle would save another 0.2 ms locally; we keep Drizzle for portability.
  - **Not done.** Each was ranked by CPU saved against its risk.
    - Calling `auth.api.signInEmail` directly with our own UPSERT rate limit: about 2.5–3 ms on the edge, net of our limiter. Better Auth's limiter runs only in the router, so the limit would have to be reimplemented.
    - Dropping the admin plugin: about 1.6 ms on the edge. Issue 19 needs the plugin.
    - Our own sign-in: about 5–7 ms on the edge in total, but it reimplements authentication.
    - Skipping Better Auth on `GET /ingresar`: this would only move the cold load to the POST, which is the request that already exceeds 10 ms.
  - The sign-in's CPU overrun is recorded in the ADR as an accepted risk.
