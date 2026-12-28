# 04: Cloudflare Access and admins

**What to build:** Admin routes require a login, and the database decides who is an admin. Cloudflare Access with email one-time codes authenticates; the new `admins` table (`email` PK) authorizes. Add middleware for admin and API write routes that validates the Access JWT (signature, issuer and audience) and rejects requests whose email is not in `admins`. Seed the maintainer as the first admin through a migration or seed script that reads the email from configuration, not from the repo.

Human step: the maintainer creates the Access application in the Cloudflare dashboard, covering the admin paths on both the `workers.dev` host and preview hosts (so Access cannot be bypassed through another hostname), and sets the session length. The target is about one week, so an operator logged in the day before stays logged in through a tournament; verify the maximum Access allows.

> **Update 2026-12-04:** Cloudflare Access is deferred to v2. Zero Trust asks for a payment card even on the Free plan, and the owner will not add one. The interim login is HTTP Basic Auth (admin email + shared Worker secret `ADMIN_PASSWORD`) feeding the same `admins` check; see the last comment. The Access steps below are kept for v2.

**Blocked by:** 03

**Status:** resolved

- [x] `admins` table with a generated, hand-reviewed migration
- [x] ~~Middleware validates the Access JWT (signature, issuer, audience) on admin and API write routes~~ Replaced by HTTP Basic Auth (interim); Access JWT validation deferred to v2
- [x] A valid login whose email is not in `admins` gets a clear "not authorized" page
- [x] A request without valid credentials is rejected, also when it reaches the Worker through another hostname
- [ ] The first admin is seeded without committing the email to the repo (script ready: `pnpm db:admin:*`; the owner runs it)
- [ ] ~~Access app configured by the maintainer; session length verified and recorded in this issue~~ Deferred to v2
- [ ] `ADMIN_PASSWORD` set by the owner for production and the Previews base config (commands in README, "Admin login")

## Comments

- 2026-12-04: Implemented in [PR #30](https://github.com/juanch0x/paleta-mendoza/pull/30), which targets `feat/d1`. Waiting for the owner's Access setup, the AUD values and human review.
  - `admins` (`email` TEXT PK, as in the ADR) with a CHECK that emails are stored trimmed and lowercase. `drizzle/0001_create_admins.sql` was applied to local D1 and to `paleta-mendoza-preview` (verified: table exists, 0 rows). It was not applied to production.
  - `src/middleware.ts` validates `Cf-Access-Jwt-Assertion` with `jose` (RS256 against `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`, `iss`, `aud`, `exp`, `nbf`) on `/admin/*` and `/api/admin/*` on every hostname, then looks the email up in `admins`. No or bad token: 403. Not an admin: a 403 page that shows the email used. Empty `ACCESS_TEAM_DOMAIN`/`ACCESS_AUD`: 503. `ctx.access` is not used because Workers with Static Assets do not receive it.
  - Dev bypass: `ACCESS_DEV_BYPASS_EMAIL` in `.dev.vars` works only when `import.meta.env.DEV` (false after `astro build`) AND the hostname is loopback. Checked by hand: the built Worker under `wrangler dev` with the variable set still answers 403.
  - Session length: Cloudflare allows application sessions from immediate to 1 month (default 24 hours) and global sessions from 15 minutes to 1 month. Recommended: 1 week for the application and at least 1 week for the global session. Record the value actually set here once it is configured.
  - First admin: `ADMIN_EMAIL=... pnpm db:admin:sql|local|preview`. The email never enters the repo.
  - Next: the owner sends the team domain and both AUD tags; a follow-up PR fills `vars` and `previews.vars` in `wrangler.jsonc`.

  **Owner steps (dashboard)**
  Checked against Cloudflare docs on 2026-12-04. Steps marked "unverified" may look different in the dashboard.

  **A. Turn on Zero Trust (once)**
  1. Open the Cloudflare dashboard and select **Zero Trust** in the sidebar.
  2. On the onboarding screen, choose a **team name** (for example `paleta-mendoza`). Your team domain will be `<team name>.cloudflareaccess.com`.
  3. Choose the **Zero Trust Free** plan. The docs say this step still asks for payment details, but the Free plan is not charged.
  4. Finish onboarding. You can see the team name later at **Zero Trust** > **Settings**.

  **B. Add one-time PIN login**
  1. **Zero Trust** > **Integrations** > **Identity providers**.
  2. **Add new identity provider** > **One-time PIN**. Save. New organizations only have the "Cloudflare" login by default; PIN is not added automatically.

  **C. Global session (so the app session is not cut short)**
  1. **Zero Trust** > **Access controls** > **Access settings**.
  2. Under **Set your global session duration**, select **Edit**, pick **1 week** (or the closest option of at least 1 week), and **Save**. The allowed range is 15 minutes to 1 month.

  **D. Protect the admin on the production workers.dev hostname**
  1. **Zero Trust** > **Access controls** > **Applications** > **Create new application** > **Self-hosted and private**.
  2. Name it `Paleta Mendoza admin`.
  3. **Add public hostname**: hostname `paleta-mendoza.thejuasz.workers.dev`, path `admin`. Add a second public hostname: the same hostname with path `api/admin`. A path covers its sub-paths (`/admin/clubes`).
     - Unverified: the self-hosted guide says the Domain dropdown lists only zones in your account, while the Workers Access docs say a `workers.dev` hostname can be protected this way. If `workers.dev` is not offered, try **Switch to custom input**. If that also fails, stop and tell me; the fallback is in "Unverified" below.
  4. **Access policies** > create a policy: name `Admins`, action **Allow**, include **Emails** = your email (add more admin emails later).
  5. **Login methods**: select only **One-time PIN**. Turn off the Cloudflare login, and turn on **Apply instant authentication** if offered.
  6. **Session Duration**: **1 week** (allowed range: immediate to 1 month, default 24 hours). 1 week means an operator who logs in the day before stays logged in through the tournament. If the dropdown has no 1 week option, pick the next value above it.
  7. **Create**. Open the application again (**Edit**) > **Additional settings** and copy the **Application Audience (AUD) Tag**. That is the production `ACCESS_AUD`.

  **E. Protect every Preview URL**
  1. **Workers & Pages** > select `paleta-mendoza` > **Access** tab > **Protect this Worker behind Access**.
  2. Choose **Previews only**. The production URL stays public; every Preview and Deployment URL needs a login.
  3. Under **Authentication policy**, pick **Cloudflare account**. The dialog only offers Cloudflare account or Email domain; you will narrow it in step 5.
  4. Review the session duration (1 week) and select **Apply Access**.
  5. Go to **Zero Trust** > **Access controls** > **Applications**, open the application this created, and set the same things as in D: policy include **Emails** = your email, login method **One-time PIN** only, session 1 week. Copy its **AUD Tag**. That is the Previews `ACCESS_AUD`. Unverified: the exact name of the generated application.

  **F. Send me the two AUD tags and the team domain** (they are not secrets; they appear in every token). I will open a small PR that fills:
  ```jsonc
  "vars":          { "ACCESS_TEAM_DOMAIN": "<team>.cloudflareaccess.com", "ACCESS_AUD": "<AUD from D>" },
  "previews.vars": { "ACCESS_TEAM_DOMAIN": "<team>.cloudflareaccess.com", "ACCESS_AUD": "<AUD from E>" }
  ```
  Until then `/admin` answers 503 everywhere (fail closed).

  **G. At cutover** (custom domain moves to the Worker): open `Paleta Mendoza admin` and add public hostnames `paletamendoza.com.ar` with path `admin` and with path `api/admin`. The AUD does not change.

  **H. Check it worked**: open `https://paleta-mendoza.thejuasz.workers.dev/admin` in a private window. You should get the Access login, then a PIN email from `noreply@notify.cloudflare.com` (it expires in 10 minutes), then the admin page with your email and "Administrador: Sí". Open `https://paleta-mendoza.thejuasz.workers.dev/` as well: it must load without a login.

  **Commands for the owner (production)**
  I did not run these. They run against production `paleta-mendoza`. Run them after this PR is merged into `feat/d1`.
  ```sh
  nvm use
  mkdir -p .wrangler/backups && npx wrangler d1 export paleta-mendoza --remote --output .wrangler/backups/backup-paleta-mendoza-$(date +%Y%m%d).sql
  npx wrangler d1 migrations list paleta-mendoza --remote      # expect: 0001_create_admins.sql
  npx wrangler d1 migrations apply paleta-mendoza --remote
  ADMIN_EMAIL='<your email>' pnpm db:admin:sql                 # writes .wrangler/seed/admin.sql (gitignored)
  npx wrangler d1 execute paleta-mendoza --remote --file .wrangler/seed/admin.sql
  npx wrangler d1 execute paleta-mendoza --remote --command "SELECT count(*) AS admins FROM admins"
  ```
  Preview database (already migrated by me; only your admin row is missing):
  ```sh
  ADMIN_EMAIL='<your email>' pnpm db:admin:preview
  ```

- 2026-12-04: Access deferred to v2; interim HTTP Basic Auth on branch `feat/admin-basic-auth` (PR into `feat/d1`).
  - Why: Zero Trust onboarding asks for a payment card even on the Free plan, and the owner will not add one. Building our own Google OAuth is a larger change; it is a v2 option next to Access.
  - `src/server/access/basic-auth.ts` reads `Authorization: Basic base64(email:password)`, normalizes the email like `admins` stores it, and compares the password with the Worker secret `ADMIN_PASSWORD` in constant time (SHA-256 digests of both, XOR-compared). The guard takes it as an `IdentityResolver`, so Access or Google can replace it without touching the `admins` lookup.
  - Missing or wrong credentials, and a right password with an email not in `admins`: the same 401 with `WWW-Authenticate: Basic realm="Paleta Mendoza admin", charset="UTF-8"`. `ADMIN_PASSWORD` unset or shorter than 24 characters: 503 (raised from 16 in review). All admin responses are `Cache-Control: no-store`.
  - Dev bypass renamed to `ADMIN_DEV_BYPASS_EMAIL`, same rules (Vite dev server + loopback only). The `jose` dependency, the JWT code and the `ACCESS_*` vars are removed; version history keeps them for v2.
  - Previews do not inherit production secrets. Checked against https://developers.cloudflare.com/workers/previews/configuration/#secrets on 2026-12-04: `wrangler preview base-config secret put` seeds new Previews only; existing Previews need `wrangler preview secret put --name <preview>`. A Preview without it answers 503.

  **Owner steps**
  ```sh
  nvm use
  npx wrangler secret put ADMIN_PASSWORD                      # production
  npx wrangler preview base-config secret put ADMIN_PASSWORD  # new Previews
  npx wrangler preview secret put ADMIN_PASSWORD --name <preview-name>  # each existing Preview
  ```

- 2026-12-04: PR #31 merged. Production `paleta-mendoza` got migration `0001_create_admins.sql` (backup taken first) and the owner was seeded as admin in production and preview. The owner set `ADMIN_PASSWORD` on the Worker and logged in to `/admin` on workers.dev successfully. Access/Zero Trust and Better Auth (for operators) remain v2.
