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

**Status:** ready-for-agent

- [ ] The admin creates an operator with name and email and gets a link once; opening it, setting an 8-character password and signing in lands the operator on `/operador`
- [ ] The operator's page says "Todavía no tenés torneos asignados"
- [ ] Creating an operator with an email that already has an account (in any letter case) is refused and creates nothing
- [ ] Right after creating, the operator cannot sign in with any password until they use the link
- [ ] Regenerating the link: the old password fails at once, the operator's open sessions end, the previous link no longer works and the new one does
- [ ] Deactivating: the operator's open sessions end, and signing in fails with the "cuenta desactivada" message; reactivating lets them sign in again with their password
- [ ] An operator gets sent to `/operador` from any `/admin` page, and a JSON 403 from `/api/admin/*`, including the operator management actions
- [ ] An operator cannot call the admin plugin endpoints (`/api/auth/admin/*`) to create, ban or change users
- [ ] The admin account does not appear in the list and cannot be deactivated from the panel
- [ ] There is no way to delete an operator, in the UI or the API
- [ ] The link shown is on the current origin (Preview URL on a Preview, workers.dev on the `feat/d1` Worker)
- [ ] Checked by hand on `astro dev` against local D1 and on the PR's Preview against the preview database, on a phone-sized screen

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
