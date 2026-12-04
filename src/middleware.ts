import { defineMiddleware } from "astro:middleware";

import { createD1AdminRepository } from "@/data/repositories/d1";
import {
  adminRouteKind,
  resolveAdminAccess,
  type AdminGuardEnv,
} from "@/server/access/admin-guard";
import { refuseAdminRequest } from "@/server/access/responses";

// Guards /admin/* and /api/admin/*: a request whose credentials check out
// (HTTP Basic Auth for now) and whose email is in the D1 `admins` table gets
// through; everything else is refused here, before any admin page or
// endpoint runs. See src/server/access/.

export const onRequest = defineMiddleware(async (context, next) => {
  // The matched route decides first, so any URL spelling that Astro routes
  // to an admin page is guarded; the raw path is a second net (it also
  // guards unknown admin paths, which Astro routes to the 404 page).
  const routeKind = adminRouteKind(context.routePattern);
  const kind = routeKind ?? adminRouteKind(context.url.pathname);
  if (!kind) return next();

  if (routeKind && context.isPrerendered) {
    // A prerendered admin page would be served as a static asset and never
    // reach this guard. Fail the build instead.
    throw new Error(
      `Admin route ${context.routePattern} must set \`export const prerender = false\`.`
    );
  }

  // Imported lazily: prerendering runs in Node, where this module is absent.
  const { env } = await import("cloudflare:workers");
  const workerEnv = env as AdminGuardEnv & { DB: D1Database };

  const access = await resolveAdminAccess({
    request: context.request,
    env: workerEnv,
    isDev: import.meta.env.DEV,
    admins: createD1AdminRepository(workerEnv.DB),
  });

  if (access.status !== "admin") {
    return refuseAdminRequest(access, kind === "api");
  }

  context.locals.admin = { email: access.email };
  const response = await next();
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});
