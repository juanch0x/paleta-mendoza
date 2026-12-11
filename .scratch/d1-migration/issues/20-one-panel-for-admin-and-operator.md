# 20: One panel for admin and operator

**What to build:** Operators work in the same `/admin` panel as the admin, with a menu by role, instead of a separate operator page. This reverses the issue 19 routing: today `src/middleware.ts` sends an operator on `/admin/*` to `/operador`. This issue also adds the server-side permission helper that issues 21 to 30 reuse. Decisions: spec "Decisions for the live federation tournament", "One panel" and "Button rule" (owner, 2026-12-11).

- **Middleware** (`src/middleware.ts`, `src/server/access/admin-guard.ts`): a signed-in operator (active, role from `src/server/auth/roles.ts`) gets into `/admin` and the `/admin` pages and `/api/admin/*` endpoints allowed for operators. Everything else under `/admin` and `/api/admin/*` stays admin only: an operator gets 403 there (pages and JSON), before any handler runs. Keep the rest of the guard as it is: route classification, the prerender check, the same-origin write check, `ADMIN_HEADERS`, fail-closed 503.
- **`/operador` redirects to `/admin`** (303) for any signed-in user; without a session it still goes to `/ingresar`. After signing in, an operator lands on `/admin`. `src/pages/operador.astro` becomes the redirect (or is removed in favor of a middleware redirect; keep the URL working, operators may have it saved).
- **Menu by role** (`src/components/admin/AdminLayout.astro`, `src/pages/admin/index.astro`): the admin sees Clubes, Jugadores, Operadores and Torneos (Torneos arrives in 21). An operator sees only "Torneos". Until issue 26 an operator's Torneos list is empty, with the copy "Todavía no tenés torneos asignados."
- **Permission helper** (in `src/server/access/` or `src/server/admin/`): one pure function the pages and endpoints call, for example `can(user, action, context)`, where `context` carries what the decision needs (tournament status, whether the user is assigned, whether the match has a result). It returns allowed, or not allowed with a reason. In this issue it knows only the panel sections (clubs, players, operators: admin only; tournaments: admin and operator). Issues 21 to 26 add their actions to it. Unit tests per role and action.
- **Button rule**, used by every later screen: an action the role can never do is not rendered; an action the role can do but that does not apply now is rendered disabled with its reason next to it ("Ya tiene resultado"). Admin-only actions go in a separate block "Acciones del torneo", so hiding it leaves no hole. Hiding is never the check: the handler calls the helper again.

**Who:** an agent. No migration. No production step.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] A signed-in operator opens `/admin` and sees only "Torneos" in the menu, and the copy "Todavía no tenés torneos asignados."
- [x] An operator gets 403 on `/admin/clubes`, `/admin/jugadores`, `/admin/operadores` and every page under them, on GET and POST, and a JSON 403 on the matching `/api/admin/*` endpoints; nothing is written
- [x] `/operador` sends a signed-in operator and the admin to `/admin`, and an anonymous visitor to `/ingresar`
- [x] After signing in, an operator lands on `/admin`, also when they first asked for an admin-only page
- [x] A deactivated operator still cannot sign in, and their open sessions stay revoked
- [x] The admin sees and uses every section as before
- [x] The permission helper has unit tests for both roles and every section
- [x] The issue 19 tests that expect operators on `/operador` are rewritten for the new routing, not deleted
- [x] Checked by hand on `astro dev` against local D1 as admin and as operator, on a phone-sized screen

**Out of scope:**

- The Torneos section itself (21) and an operator's tournaments (26).
- Any per-tournament permission; the helper only gets the shape for it here.

**Notes and constraints:**

- **Production database.** Agents never run remote commands against the D1 databases. Test on local D1 and the preview database.
- **Security.** The menu is convenience. The middleware and each handler decide; a test posts to every admin-only endpoint as an operator.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.

## Comments

- 2026-12-11 (agent, branch `feat/d1-one-panel`): implemented; the open item is a phone-sized browser check (the last box).
  - **Permission helper:** `src/server/access/permissions.ts`. `can(user, action, context)` returns `{ allowed: true }` or `{ allowed: false, kind, reason }`, where `kind` is `never` (the button is not rendered) or `not-now` (rendered disabled with `reason`); `buttonState` turns that into the button rule. Its only action today is `open-section` (home and tournaments: both roles; clubs, players, operators: admin). `PermissionContext` is an empty shape for issues 21 to 26.
  - **Middleware:** `panelSectionOf` (in `admin-guard.ts`) maps the first segment under `/admin` and `/api/admin` (`torneos`, `clubes`, `jugadores`, `operadores`) to a section; anything else, including the catch-all routes, is admin only. `panelRouteAccess` requires every spelling the guard sees (route pattern and raw path) to be allowed, so `/admin/[...path]` or `/ADMIN/%63lubes` cannot let an operator through. An operator on an admin-only route gets a 403 ("No tenés acceso a esta sección", with a link back to `/admin`; JSON on `/api/admin/*`) before the handler runs. `Astro.locals.panel` holds `{ user, role }` for both roles; `Astro.locals.admin` is still set only for the admin, and the admin-only pages keep checking it as their second net. `Astro.locals.operator` is gone.
  - **`/operador`:** `src/pages/operador.astro` is now `src/pages/operador.ts`, a 303 to `/admin` (a route must match for the middleware to run). The middleware answers first: anyone signed in (also an unknown role, which `/admin` then refuses) → 303 `/admin`; no session → `/ingresar`; the secret unset → 503.
  - **Login:** `landingPathFor` (`src/server/auth/paths.ts`) sends a user to the page they asked for when their role may open it, and to `/admin` otherwise.
  - **Decisions the issue did not settle:** (1) Torneos is not a menu link yet, since its screen is issue 21: `/admin` shows an operator a "Torneos" block with "Todavía no tenés torneos asignados.", and the admin's menu stays Clubes, Jugadores, Operadores until 21 adds the Torneos entry (for both roles) to `src/server/admin/menu.ts`. (2) The menu lives on `/admin` only; `AdminLayout.astro` is unchanged, since every page using it is admin only for now. (3) Tournament endpoints are expected under `/api/admin/torneos` (Spanish segment, like the pages and the public `/api/torneos`); `/api/admin/tournaments` would be admin only. (4) `/admin` shows "Tu rol: Administrador / Operador" instead of "Administrador: Sí".
  - **Hand check on `astro dev` (local D1, curl):** admin signs in → `/admin` with Clubes, Jugadores, Operadores, every section 200, `/operador` → `/admin`; created an operator (`example.com`), set the password, signed in asking `/admin/clubes` → `/admin`, which shows only the Torneos block and the copy, with the admin headers; GET and POST on `/admin/clubes`, `/admin/clubes/nuevo`, `/admin/jugadores`, `/admin/jugadores/nuevo`, `/admin/operadores`, `/admin/operadores/nuevo` and an unknown path → 403, and the POSTed operator was not created; `/api/admin/*` GET and POST → JSON 403; `/operador` → `/admin`, anonymous → `/ingresar`; cross-site POST to `/admin` → 403; deactivating → the operator's session goes to `/ingresar` and signing in gets 403 "Tu cuenta está desactivada". Not checked in a real browser on a phone-sized screen (no browser used by the agent).

- 2026-12-11 (orchestrator, Preview check): the owner checked on a phone against the PR's Preview (`feat-d1-one-panel`, deployment `3d68d2f7`) with the owner admin and the issue 19 test operator: the operator sees only "Tu rol: Operador", the Torneos block with the empty copy and "Cerrar sesión"; `/admin/clubes` is refused; logout works. The admin sees Clubes, Jugadores, Operadores. Two fresh reviews (risk, reliability) found nothing blocking; their follow-ups landed in the PR. Layout and design polish is deferred. Merged as PR #51 (80fb3d7).
