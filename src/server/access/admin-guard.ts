import type { SessionLookup, SignedInUser } from "../auth/session";
import { isAdminRole, isOperatorRole } from "../auth/roles";
import {
  can,
  PERMISSION_REASONS,
  type PanelSection,
  type PanelUser,
  type Permission,
} from "./permissions";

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
 * The operator's old page (issue 19). Since issue 20 it only redirects to
 * /admin; it stays because operators may have it saved. The only place that
 * knows this path.
 */
export const LEGACY_OPERATOR_PATH = "/operador";

/**
 * Whether a path is the operator's old page. It sends a signed-in user to
 * /admin and anyone else to the login, and gets the admin response headers
 * and the same-origin check for writes.
 */
export function isOperatorRoute(pathname: string): boolean {
  return isUnder(normalizePath(pathname), LEGACY_OPERATOR_PATH);
}

/**
 * The panel section of each first path segment under /admin (pages) and
 * /api/admin (endpoints). A segment not listed here, such as the catch-all
 * route `[...path]`, is in no section, and only the admin may open it.
 */
const SECTION_SEGMENTS: Readonly<Record<string, PanelSection>> = {
  torneos: "tournaments",
  clubes: "clubs",
  jugadores: "players",
  operadores: "operators",
  eventos: "eventos",
  mas: "more",
};

/**
 * The panel section a path (or a route pattern) belongs to: `home` for
 * /admin itself, the section of its first segment otherwise, or `undefined`
 * when it is in no known section or not in the panel at all. A path with a
 * `.` or `..` segment once decoded (`/admin/torneos/x%2F..%2Fclubes`) is in
 * no section: whatever resolves it could land in another section.
 */
export function panelSectionOf(pathname: string): PanelSection | undefined {
  const kind = adminRouteKind(pathname);
  if (!kind) return undefined;
  const prefix = kind === "api" ? "/api/admin" : "/admin";
  const parts = normalizePath(pathname).slice(prefix.length).split("/");
  if (parts.some(part => part === "." || part === "..")) return undefined;
  const segment = parts.find(part => part !== "");
  if (segment === undefined) return kind === "page" ? "home" : undefined;
  return Object.hasOwn(SECTION_SEGMENTS, segment)
    ? SECTION_SEGMENTS[segment]
    : undefined;
}

const ADMIN_ONLY: Permission = {
  allowed: false,
  kind: "never",
  reason: PERMISSION_REASONS.adminOnly,
};

/**
 * Whether a signed-in user may open a panel route, given every spelling of it
 * the guard sees (the matched route pattern and the raw path). Every spelling
 * must be in a section the user may open (`can`); a spelling in no section is
 * admin only. Fails closed: no spelling at all is a refusal.
 */
export function panelRouteAccess(
  user: PanelUser,
  paths: readonly string[]
): Permission {
  if (paths.length === 0) {
    return {
      allowed: false,
      kind: "never",
      reason: PERMISSION_REASONS.noPanel,
    };
  }
  for (const path of paths) {
    const section = panelSectionOf(path);
    let permission: Permission;
    if (section) permission = can(user, { type: "open-section", section });
    else permission = isAdminRole(user.role) ? { allowed: true } : ADMIN_ONLY;
    if (!permission.allowed) return permission;
  }
  return { allowed: true };
}

/**
 * The guard's decision. `operator`: a club operator, who may open only some
 * panel sections (`panelRouteAccess`). `unauthenticated`: nobody is signed in
 * (pages go to the login). `forbidden`: someone is signed in with a role
 * that is neither.
 */
export type AdminAccess =
  | { status: "admin"; user: SignedInUser }
  | { status: "operator"; user: SignedInUser }
  | { status: "unauthenticated" }
  | { status: "forbidden" }
  | { status: "misconfigured" };

/** Decides an admin request from its session. */
export function adminAccess(lookup: SessionLookup): AdminAccess {
  if (lookup.status === "misconfigured") return { status: "misconfigured" };
  if (lookup.status === "anonymous") return { status: "unauthenticated" };
  if (isAdminRole(lookup.user.role)) {
    return { status: "admin", user: lookup.user };
  }
  if (isOperatorRole(lookup.user.role)) {
    return { status: "operator", user: lookup.user };
  }
  return { status: "forbidden" };
}
