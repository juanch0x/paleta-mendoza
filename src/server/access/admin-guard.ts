import type { SessionLookup, SignedInUser } from "../auth/session";
import { isAdminRole } from "../auth/roles";

// Admin routes: the Better Auth session says who is asking (src/server/auth/),
// and the admin plugin's `role` decides whether they are the admin
// (docs/adr/0001-replace-sheets-with-d1.md, "Accounts and roles"). This guard
// runs for every admin request on every hostname (workers.dev, Preview URLs,
// Version URLs, the custom domain).

/** Whether a path is an admin page, an admin API route, or neither. */
export type AdminRouteKind = "page" | "api" | undefined;

/**
 * Lowercases, decodes escapes and collapses repeated slashes, so `/Admin`,
 * `/%61dmin` or `//admin/` cannot slip past a prefix check.
 */
function normalizePath(pathname: string): string {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // Malformed escapes: match on the raw path.
  }
  return path.replace(/\/{2,}/g, "/").toLowerCase();
}

const isUnder = (path: string, prefix: string) =>
  path === prefix || path.startsWith(`${prefix}/`);

/** Classifies a path as an admin page, an admin API route, or neither. */
export function adminRouteKind(pathname: string): AdminRouteKind {
  const normalized = normalizePath(pathname);
  if (isUnder(normalized, "/api/admin")) return "api";
  if (isUnder(normalized, "/admin")) return "page";
  return undefined;
}

/** The login pages and Better Auth's API (src/pages/api/auth/[...all].ts). */
const LOGIN_PREFIXES = [
  "/ingresar",
  "/crear-contrasena",
  "/cerrar-sesion",
  "/api/auth",
];

/**
 * Whether a path is a login route. These are open to everyone, but get the
 * admin response headers (never cached, indexed or framed) and the
 * same-origin check for writes.
 */
export function isLoginRoute(pathname: string): boolean {
  const normalized = normalizePath(pathname);
  return LOGIN_PREFIXES.some(prefix => isUnder(normalized, prefix));
}

/**
 * The guard's decision. `unauthenticated`: nobody is signed in (pages go to
 * the login). `forbidden`: someone is signed in but is not the admin.
 */
export type AdminAccess =
  | { status: "admin"; user: SignedInUser }
  | { status: "unauthenticated" }
  | { status: "forbidden" }
  | { status: "misconfigured" };

/** Decides an admin request from its session. */
export function adminAccess(lookup: SessionLookup): AdminAccess {
  if (lookup.status === "misconfigured") return { status: "misconfigured" };
  if (lookup.status === "anonymous") return { status: "unauthenticated" };
  return isAdminRole(lookup.user.role)
    ? { status: "admin", user: lookup.user }
    : { status: "forbidden" };
}
