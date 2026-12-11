# 20: One panel for admin and operator

**What to build:** Operators work in the same `/admin` panel as the admin, with a menu by role, instead of a separate operator page. This reverses the issue 19 routing: today `src/middleware.ts` sends an operator on `/admin/*` to `/operador`. This issue also adds the server-side permission helper that issues 21 to 30 reuse. Decisions: spec "Decisions for the live federation tournament", "One panel" and "Button rule" (owner, 2026-12-11).

- **Middleware** (`src/middleware.ts`, `src/server/access/admin-guard.ts`): a signed-in operator (active, role from `src/server/auth/roles.ts`) gets into `/admin` and the `/admin` pages and `/api/admin/*` endpoints allowed for operators. Everything else under `/admin` and `/api/admin/*` stays admin only: an operator gets 403 there (pages and JSON), before any handler runs. Keep the rest of the guard as it is: route classification, the prerender check, the same-origin write check, `ADMIN_HEADERS`, fail-closed 503.
- **`/operador` redirects to `/admin`** (303) for any signed-in user; without a session it still goes to `/ingresar`. After signing in, an operator lands on `/admin`. `src/pages/operador.astro` becomes the redirect (or is removed in favor of a middleware redirect; keep the URL working, operators may have it saved).
- **Menu by role** (`src/components/admin/AdminLayout.astro`, `src/pages/admin/index.astro`): the admin sees Clubes, Jugadores, Operadores and Torneos (Torneos arrives in 21). An operator sees only "Torneos". Until issue 26 an operator's Torneos list is empty, with the copy "Todavía no tenés torneos asignados."
- **Permission helper** (in `src/server/access/` or `src/server/admin/`): one pure function the pages and endpoints call, for example `can(user, action, context)`, where `context` carries what the decision needs (tournament status, whether the user is assigned, whether the match has a result). It returns allowed, or not allowed with a reason. In this issue it knows only the panel sections (clubs, players, operators: admin only; tournaments: admin and operator). Issues 21 to 26 add their actions to it. Unit tests per role and action.
- **Button rule**, used by every later screen: an action the role can never do is not rendered; an action the role can do but that does not apply now is rendered disabled with its reason next to it ("Ya tiene resultado"). Admin-only actions go in a separate block "Acciones del torneo", so hiding it leaves no hole. Hiding is never the check: the handler calls the helper again.

**Who:** an agent. No migration. No production step.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] A signed-in operator opens `/admin` and sees only "Torneos" in the menu, and the copy "Todavía no tenés torneos asignados."
- [ ] An operator gets 403 on `/admin/clubes`, `/admin/jugadores`, `/admin/operadores` and every page under them, on GET and POST, and a JSON 403 on the matching `/api/admin/*` endpoints; nothing is written
- [ ] `/operador` sends a signed-in operator and the admin to `/admin`, and an anonymous visitor to `/ingresar`
- [ ] After signing in, an operator lands on `/admin`, also when they first asked for an admin-only page
- [ ] A deactivated operator still cannot sign in, and their open sessions stay revoked
- [ ] The admin sees and uses every section as before
- [ ] The permission helper has unit tests for both roles and every section
- [ ] The issue 19 tests that expect operators on `/operador` are rewritten for the new routing, not deleted
- [ ] Checked by hand on `astro dev` against local D1 as admin and as operator, on a phone-sized screen

**Out of scope:**

- The Torneos section itself (21) and an operator's tournaments (26).
- Any per-tournament permission; the helper only gets the shape for it here.

**Notes and constraints:**

- **Production database.** Agents never run remote commands against the D1 databases. Test on local D1 and the preview database.
- **Security.** The menu is convenience. The middleware and each handler decide; a test posts to every admin-only endpoint as an operator.
- **PRs** target `feat/d1`; the body starts with "## Why this way" then "## Scenarios covered". Vitest runs with `--exclude '.claude/**'`.
