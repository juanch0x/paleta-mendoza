import { defineMiddleware } from "astro:middleware";

import {
  adminAccess,
  adminRouteKind,
  isLoginRoute,
  isOperatorRoute,
  panelRouteAccess,
  type AdminAccess,
} from "@/server/access/admin-guard";
import { isSameOriginWrite } from "@/server/access/csrf";
import { ADMIN_HEADERS, refuseAdminRequest } from "@/server/access/responses";
import { ADMIN_HOME_PATH, signInPathFor } from "@/server/auth/paths";

// Better Auth is loaded only inside the admin and login branches: a public
// page never evaluates it (a cold isolate would pay ~20 ms of CPU for it).
const loadWorkerAuth = () => import("@/server/auth/worker");

// Guards /admin/* and /api/admin/*, the one panel for the admin and the
// operators (issue 20): a same-origin request (for writes) with a Better
// Auth session whose user is the admin or an operator gets through to the
// sections their role may open (src/server/access/permissions.ts); an
// operator gets a 403 (HTML or JSON) on the admin-only ones, and everything
// else is refused here, before any admin page or endpoint runs. /operador,
// the operator's old page, sends anyone signed in to /admin. The login
// routes (/ingresar, /crear-contrasena, /cerrar-sesion, /api/auth/*) are
// open. All of them get the same write check and response headers. See
// src/server/access/ and src/server/auth/.

/** A 303 to another page, as the guard answers it. */
const seeOther = (location: string) =>
  new Response(null, { status: 303, headers: { Location: location } });

/** Copies the admin headers (and any extra `Set-Cookie`) onto a response. */
function withAdminHeaders(response: Response, extra?: Headers): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(ADMIN_HEADERS)) {
    headers.set(name, value);
  }
  for (const cookie of extra?.getSetCookie() ?? []) {
    headers.append("Set-Cookie", cookie);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export const onRequest = defineMiddleware(async (context, next) => {
  // The matched route decides first, so any URL spelling that Astro routes
  // to an admin page is guarded; the raw path is a second net (it also
  // guards unknown admin paths, which Astro routes to the 404 page).
  const routeKind = adminRouteKind(context.routePattern);
  const kind = routeKind ?? adminRouteKind(context.url.pathname);
  const operatorPage =
    !kind &&
    (isOperatorRoute(context.routePattern) ||
      isOperatorRoute(context.url.pathname));
  const login =
    !kind &&
    !operatorPage &&
    (isLoginRoute(context.routePattern) || isLoginRoute(context.url.pathname));
  if (!kind && !operatorPage && !login) return next();

  if (
    context.isPrerendered &&
    (routeKind ||
      isOperatorRoute(context.routePattern) ||
      isLoginRoute(context.routePattern))
  ) {
    // A prerendered admin, operator or login page would be served as a
    // static asset and never reach this guard. Fail the build instead.
    throw new Error(
      `Route ${context.routePattern} must set \`export const prerender = false\`.`
    );
  }

  const isApi = kind === "api" || context.url.pathname.startsWith("/api/");

  // CSRF: refuse cross-site writes before anything else, so a forged request
  // never reaches a handler (the browser sends the session cookie itself).
  if (!isSameOriginWrite(context.request, context.url.origin)) {
    return refuseAdminRequest({ status: "cross-site" }, isApi);
  }

  if (login) {
    // Without BETTER_AUTH_SECRET no login route works: refuse them all here
    // (each route also checks, as a second net).
    const { isAuthConfigured } = await loadWorkerAuth();
    if (!(await isAuthConfigured())) {
      return refuseAdminRequest({ status: "misconfigured" }, isApi);
    }
    return withAdminHeaders(await next());
  }

  let access: AdminAccess;
  let sessionHeaders: Headers | undefined;
  try {
    const { lookupSession } = await loadWorkerAuth();
    const lookup = await lookupSession(context.request);
    if (lookup.status !== "misconfigured") sessionHeaders = lookup.headers;
    access = adminAccess(lookup);
  } catch (error) {
    // Fail closed. Log only the error's type: the request (and its cookie)
    // and the error message stay out of the logs and out of the response.
    // eslint-disable-next-line no-console -- server log, read in Workers Logs
    console.error(
      `Admin access check failed (${error instanceof Error ? error.name : "unknown error"}); refusing with 503.`
    );
    return refuseAdminRequest({ status: "error" }, isApi);
  }

  if (access.status === "unauthenticated" && !isApi) {
    const target = `${context.url.pathname}${context.url.search}`;
    return withAdminHeaders(seeOther(signInPathFor(target)), sessionHeaders);
  }

  if (operatorPage) {
    // The operator's old page: anyone signed in goes to the one panel, which
    // decides what their role may open.
    if (access.status === "misconfigured") {
      return withAdminHeaders(
        refuseAdminRequest(access, false),
        sessionHeaders
      );
    }
    return withAdminHeaders(seeOther(ADMIN_HOME_PATH), sessionHeaders);
  }

  if (access.status !== "admin" && access.status !== "operator") {
    return withAdminHeaders(refuseAdminRequest(access, isApi), sessionHeaders);
  }

  // Every spelling of the route the guard sees must be in a section the
  // role may open; an operator gets a 403 on the admin-only ones, before the
  // page or endpoint runs (each handler checks again).
  const routePaths = [
    ...(routeKind ? [context.routePattern] : []),
    ...(adminRouteKind(context.url.pathname) ? [context.url.pathname] : []),
  ];
  if (!panelRouteAccess(access.user, routePaths).allowed) {
    return withAdminHeaders(
      refuseAdminRequest({ status: "admin-only" }, isApi),
      sessionHeaders
    );
  }

  context.locals.panel = { user: access.user, role: access.status };
  if (access.status === "admin") context.locals.admin = access.user;
  return withAdminHeaders(await next(), sessionHeaders);
});
