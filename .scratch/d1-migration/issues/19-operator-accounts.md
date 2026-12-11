# 19: Operator accounts in the admin panel

**What to build:** The admin creates and manages club operators at `/admin/operadores`, and an operator can sign in and reach their own page. There is no email: every link is copied by the admin and sent by WhatsApp. Decisions: ADR "Accounts and roles" (owner, 2026-12-10). Builds on the auth factory, the set-password page and the middleware of issue 18.

- **List** (`/admin/operadores`): every operator (role `user`) with name, email and state ("Activo" or "Desactivado"), active ones first. The admin account is not listed. A link to it from `/admin`.
- **Create** (`/admin/operadores/nuevo`): fields "Nombre" and "Correo". On save:
  1. create the user through the admin plugin's `createUser` **with a random unknown password** (32 random bytes, never shown or logged). Without a password the plugin creates no credential account, and the reset in step 2 would have nothing to reset;
  2. request a password reset for that email; `sendResetPassword` captures the token instead of sending an email;
  3. show the link `<origin>/crear-contrasena?token=…` once, with a "Copiar enlace" button and the copy: "Mandale este enlace por WhatsApp. Sirve una sola vez y vence en 3 días."
  - The email is normalized like the rest of the app (`normalizeEmail`: trimmed, lowercase). An email that already has an account is refused with "Ya existe una cuenta con ese correo." An empty name or an invalid email is refused next to its field, keeping what was typed.
- **Regenerate the link** ("Generar enlace nuevo", on an active operator's row or edit page): for an operator who never used the link, lost it, or forgot their password. In this order:
  1. set a new random password at once (`setUserPassword`), so the old password stops working without waiting for the link to be used;
  2. revoke all of that user's sessions (`revokeUserSessions`);
  3. issue and show a new link as on create.
  - Links issued before stop working: delete that user's pending reset tokens before issuing the new one, so only the newest link is valid.
  - A confirmation step first: "Esto cierra la sesión de <nombre> y su contraseña deja de funcionar. ¿Seguimos?"
- **Deactivate and reactivate** ("Desactivar" / "Reactivar"): `banUser` (no reason shown, no expiry) and `unbanUser`. Banning revokes all the user's sessions; a deactivated operator cannot sign in and sees "Tu cuenta está desactivada. Hablá con el administrador." (only after a correct password, so the message does not reveal which emails exist). Reactivating does not issue a link: the old password works again, or the admin regenerates one. There is no delete: operators are never deleted, so the authorship of what they loaded (phase 4a) survives.
- **Operator landing page** (`/operador`, on demand): shows the operator's name, the copy "Todavía no tenés torneos asignados" and "Cerrar sesión". Phase 4a fills it with their tournaments.
  - After signing in, an operator lands on `/operador`, and the admin on `/admin`.
  - An operator who opens `/admin/*` is sent to `/operador`; on `/api/admin/*` they get a JSON 403. Without a session, `/operador` redirects to `/ingresar`. The admin who opens `/operador` is sent to `/admin`.
  - `/operador` gets the admin response headers (`no-store`, `noindex`, frame headers), the same-origin write check, and is not in any sitemap.
- All writes are `POST` forms posted to the page itself, working without JavaScript, like the clubs and players admin. The "Copiar enlace" button and the "Mostrar contraseña" toggle are the only JavaScript, and the link stays visible and selectable without it.
- The admin actions call Better Auth's server API (`auth.api.*`) with the admin's request headers, through a small module in `src/server/admin/` tested with Better Auth over a local SQLite or D1 test database. The admin plugin checks the `admin` role on every call, on top of the middleware.

**Who:** an agent. No migration (issue 18 creates every table). No production step.

**Blocked by:** 18

**Status:** resolved

- [x] The admin creates an operator with name and email and gets a link once; opening it, setting an 8-character password and signing in lands the operator on `/operador`
- [x] The operator's page says "Todavía no tenés torneos asignados"
- [x] Creating an operator with an email that already has an account (in any letter case) is refused and creates nothing
- [x] Right after creating, the operator cannot sign in with any password until they use the link
- [x] Regenerating the link: the old password fails at once, the operator's open sessions end, the previous link no longer works and the new one does
- [x] Deactivating: the operator's open sessions end, and signing in fails with the "cuenta desactivada" message; reactivating lets them sign in again with their password
- [x] An operator gets sent to `/operador` from any `/admin` page, and a JSON 403 from `/api/admin/*`, including the operator management actions
- [x] An operator cannot call the admin plugin endpoints (`/api/auth/admin/*`) to create, ban or change users
- [x] The admin account does not appear in the list and cannot be deactivated from the panel
- [x] There is no way to delete an operator, in the UI or the API
- [x] The link shown is on the current origin (Preview URL on a Preview, workers.dev on the `feat/d1` Worker)
- [x] Checked by hand on `astro dev` against local D1 and on the PR's Preview against the preview database, on a phone-sized screen

**Out of scope:**

- **Assigning operators to tournaments: phase 4a, not this issue.** It will be many-to-many (the same operator works sequential tournaments), with the UI assigning operators from the tournament side only. Until then every operator sees "Todavía no tenés torneos asignados" and can do nothing else.
- Anything an operator does inside a tournament (results, live score, delay, notice): phase 4.
- Email of any kind, and an operator resetting their own password: the admin regenerates the link.
- Editing an operator's email, and creating more admins (only the admin script of issue 18 does that).
- Unofficial-tournament operators (phase 5).

**Notes and constraints:**

- **Production database.** Agents never run remote commands against `paleta-mendoza`. Test on local D1 and on the preview database. Operators for production are created by the admin in the panel after cutover or for the March rehearsal.
- **Secrets.** No new secret. `BETTER_AUTH_SECRET` (issue 18) is set only by the owner in their own terminal. A link printed in a test, log or PR is a live credential for the preview database: never paste a real one anywhere.
- **CPU.** Create and regenerate hash a random password once (PBKDF2, issue 18), and the set-password submit hashes once more. If the issue 18 count is near 10 ms, check these two requests on the Preview too, within a budget of 10 requests, and record them here.
- **Reads.** The list reads one row per operator (a handful). No other read growth; nothing here should be load-tested.
- **Portability.** Admin actions go through Better Auth's API, never raw SQL on its tables, except deleting pending reset tokens if Better Auth has no API for it; keep that in the auth adapter in `src/server/auth/`, written so it ports to Postgres.

## Comments

- 2026-12-11 (agent, branch `feat/d1-operator-accounts`): implemented; open items are the Preview hand check and a real phone-sized browser check (the last box).
  - **Screens:** `/admin/operadores` (list; rows post `accion=desactivar|reactivar` to the page itself, then POST-redirect-GET), `/admin/operadores/nuevo` (create), `/admin/operadores/<id>/enlace-nuevo` (GET asks "Esto cierra la sesión de <nombre> y su contraseña deja de funcionar. ¿Seguimos?", POST regenerates). A link is shown only in the answer to the POST that issued it (201 on create, 200 on regenerate), never in a URL. "Copiar enlace" is hidden until its script runs; the link is plain selectable text. `/admin` links to "Operadores". `/operador` shows the name, "Todavía no tenés torneos asignados." and "Cerrar sesión".
  - **Code:** `src/server/admin/operator-accounts.ts` calls `auth.api.listUsers` (filter `role = user`), `getUser`, `createUser` (random unknown password), `setUserPassword`, `revokeUserSessions`, `banUser`, `unbanUser` with the admin's request headers; pending links are deleted with the existing `revokeSetPasswordLinks` (adapter, no SQL). Page handlers in `src/server/admin/operators.ts`. `get` returns only operators, so the admin's id is a 404 for every action (and the plugin also refuses banning yourself). No delete exists; any other `accion` is a 400. The pages load Better Auth only through `operatorAccountsFor` (lazy `import()` of `worker.ts`); the middleware keeps the fast session read.
  - **Middleware:** `adminAccess` now has an `operator` outcome (`isOperatorRole` in `roles.ts`). Operator on `/admin/*` → 303 `/operador` (also for POSTs: the handler never runs); on `/api/admin/*` → JSON 403. `/operador` (`isOperatorRoute`): no session → 303 `/ingresar`; admin → 303 `/admin`; unknown role → 403; gets `ADMIN_HEADERS`, the same-origin write check, the prerender check, the 503 when the secret is unset, and is filtered from the sitemap. `Astro.locals.operator` holds the operator.
  - **Login:** after a successful sign-in the role from Better Auth's JSON body decides the landing: admin → the asked page or `/admin`, anyone else → `/operador`. The admin plugin refuses a banned user's session with 403 `BANNED_USER` only after the password check, which `/ingresar` shows as "Tu cuenta está desactivada. Hablá con el administrador."; a wrong password still gets the generic message.
  - **Decisions the issue did not settle:** (1) no operator edit page (editing the email is out of scope and the name was not asked for), so "Generar enlace nuevo" lives on the row and leads to its confirmation page; (2) regenerating is refused for a deactivated operator (409, "reactivalo primero"); (3) deactivating has no confirmation step (it is reversible); (4) the regenerate flow uses `auth.api.setUserPassword` / `revokeUserSessions` as the issue says, not issue 18's `replacePassword` / `revokeSessions`, so the admin plugin checks the role; (5) the name is trimmed, invisible characters stripped, at most 100 characters; the email must look like `x@y.z` and is then normalized by `normalizeEmail`.
  - **Hand check on `astro dev` (local D1, curl):** create → 201 with the link on `http://localhost:4321`; same email in upper case → 422 "Ya existe una cuenta con ese correo."; empty name and `nada` → 422 keeping what was typed; sign-in before the link → 401; 8-character password → `/ingresar?listo=1`; sign-in asking `/admin/clubes` → `/operador`, 200 with the copy and the admin headers; operator on `/admin` and on a POST to `/admin/operadores/nuevo` → 303 `/operador` (nothing created); `/api/admin/*` → 403 JSON; `/api/auth/admin/ban-user` → 404; admin on `/operador` → `/admin`; anonymous → `/ingresar`; confirmation page shows the copy; regenerate → old session sent to `/ingresar`, old password 401, old link 410, new link 200 and works; deactivate → session ends, list says "Desactivado", the right password gets 403 with "Tu cuenta está desactivada", a wrong one 401 with the generic message; reactivate → the same password signs in to `/operador`; cross-site POST → 403; `accion=borrar` → 400; the admin is not listed. Locally every sign-in shares one rate-limit bucket (Miniflare sets `cf-connecting-ip`), so the check pauses a minute between groups. Not checked in a real browser (no browser available to the agent): the copy button and the phone layout.
  - **Preview steps for the orchestrator:** no migration and no new secret. On the PR's Preview, signed in as the owner: create a test operator with an `example.com` address, open the link on a phone, set a password, sign in (lands on `/operador`), regenerate, deactivate and reactivate, and try "Copiar enlace". Check the CPU of the create and regenerate POSTs (one PBKDF2 hash each plus Better Auth's session read) and the set-password submit within 10 requests, and record them here. Never paste a Preview link anywhere.
- 2026-12-11 (agent, review follow-up approved by the owner):
  - **Deactivating revokes pending links** (`revokeSetPasswordLinks`, then `banUser`), so an unused link cannot set a password while the account is deactivated, and does not work after "Reactivar" either. As a second guard, `/crear-contrasena` refuses a link whose user has a ban in force, on GET and on POST (one extra indexed user lookup; the page already loads Better Auth).
  - **Regenerating fails closed:** sessions end and old links are revoked first, then the random password is set, then the new link is issued. A test makes `setUserPassword` fail and checks that the sessions and old links are already gone.
  - Tests added for an operator's cross-site POST to `/operador` and `/cerrar-sesion`.
- 2026-12-11 (orchestrator, Preview check):
  - The owner checked the whole flow on a phone against the PR's Preview (`feat-d1-operator-accounts`, deployment `a76afd1e`): create, set password, land on `/operador`, regenerate, deactivate, reactivate, "Copiar enlace". All good.
  - **CPU** from `workersInvocationsAdaptive` for that deployment, 17 rows (the owner's own requests, none added; the dataset has no path, so they are grouped by isolate state). "Request" is `cpuTimeUs`; startup is `startupCpuTimeUs`, reported apart.
    - New isolate (3): request 76, 79 and 147 ms, startup 26–60 ms.
    - First auth request on a reused isolate (1): 42 ms.
    - Warm (13): p50 4 ms, mostly 1–9 ms, with peaks of 19 and 28 ms.
  - Same profile as issue 18's re-measure; no regression from this issue. Cold auth requests stay far above the 10 ms Free limit, the accepted risk in the ADR (exit: Workers Paid if error 1102 appears).
