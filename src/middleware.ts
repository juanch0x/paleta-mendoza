import { defineMiddleware } from "astro:middleware";

import { createD1AdminRepository } from "@/data/repositories/d1";
import {
  adminRouteKind,
  resolveAdminAccess,
  type AdminAccess,
  type AdminGuardEnv,
} from "@/server/access/admin-guard";
import { isSameOriginWrite } from "@/server/access/csrf";
import { ADMIN_HEADERS, refuseAdminRequest } from "@/server/access/responses";

// Guards /admin/* and /api/admin/*: a same-origin request (for writes) whose
// credentials check out (HTTP Basic Auth for now) and whose email is in the
// D1 `admins` table gets through; everything else is refused here, before
// any admin page or endpoint runs. See src/server/access/.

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

  const isApi = kind === "api";

  // CSRF: refuse cross-site writes before checking credentials, so a forged
  // request never reaches a handler (the browser sends Basic Auth itself).
  if (!isSameOriginWrite(context.request, context.url.origin)) {
    return refuseAdminRequest({ status: "cross-site" }, isApi);
  }

  let access: AdminAccess;
  try {
    // Imported lazily: prerendering runs in Node, where this module is absent.
    const { env } = await import("cloudflare:workers");
    const workerEnv = env as AdminGuardEnv & { DB: D1Database };

    access = await resolveAdminAccess({
      request: context.request,
      env: workerEnv,
      isDev: import.meta.env.DEV,
      admins: createD1AdminRepository(workerEnv.DB),
    });
  } catch (error) {
    // Fail closed. Log only the error's type: the request (and its
    // Authorization header) and the error message stay out of the logs and
    // out of the response.
    // eslint-disable-next-line no-console -- server log, read in Workers Logs
    console.error(
      `Admin access check failed (${error instanceof Error ? error.name : "unknown error"}); refusing with 503.`
    );
    return refuseAdminRequest({ status: "error" }, isApi);
  }

  if (access.status !== "admin") {
    return refuseAdminRequest(access, isApi);
  }

  context.locals.admin = { email: access.email };
  const response = await next();
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(ADMIN_HEADERS)) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});
