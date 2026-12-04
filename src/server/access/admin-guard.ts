import type { AdminRepository } from "../../data/repositories/types";
import { normalizeEmail } from "../../db/email";
import {
  resolveBasicAuthIdentity,
  type BasicAuthEnv,
  type IdentityResolver,
} from "./basic-auth";

// Admin routes: an identity resolver says who is asking (today HTTP Basic
// Auth, see basic-auth.ts), and the D1 `admins` table decides whether that
// email is an admin (docs/adr/0001-replace-sheets-with-d1.md). This guard
// runs for every admin request on every hostname (workers.dev, Preview URLs,
// Version URLs, the custom domain).

/** Whether a path is an admin page, an admin API route, or neither. */
export type AdminRouteKind = "page" | "api" | undefined;

/**
 * Classifies a path. Matching is case-insensitive, decodes escapes and
 * ignores repeated slashes, so `/Admin`, `/%61dmin` or `//admin/` cannot slip
 * past.
 */
export function adminRouteKind(pathname: string): AdminRouteKind {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // Malformed escapes: match on the raw path.
  }
  const normalized = path.replace(/\/{2,}/g, "/").toLowerCase();
  const under = (prefix: string) =>
    normalized === prefix || normalized.startsWith(`${prefix}/`);

  if (under("/api/admin")) return "api";
  if (under("/admin")) return "page";
  return undefined;
}

/** Environment the guard reads: login settings plus the dev-only bypass. */
export type AdminGuardEnv = BasicAuthEnv & {
  /**
   * Local development only (`.dev.vars`): the email to sign in as without a
   * password. Ignored unless {@link devBypassEmail} allows it.
   */
  ADMIN_DEV_BYPASS_EMAIL?: unknown;
};

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The email to sign in as without credentials, or `undefined`. All three
 * must hold: the code runs in the Vite dev server (`import.meta.env.DEV`,
 * which `astro build` replaces with `false`, so a deployed Worker never gets
 * here), the request is for a loopback hostname, and `.dev.vars` sets
 * `ADMIN_DEV_BYPASS_EMAIL`.
 */
export function devBypassEmail(options: {
  isDev: boolean;
  env: AdminGuardEnv;
  url: URL;
}): string | undefined {
  const { isDev, env, url } = options;
  if (isDev !== true) return undefined;
  if (!LOCAL_HOSTNAMES.has(url.hostname)) return undefined;
  return typeof env.ADMIN_DEV_BYPASS_EMAIL === "string"
    ? normalizeEmail(env.ADMIN_DEV_BYPASS_EMAIL)
    : undefined;
}

/**
 * The guard's decision. Wrong credentials and a valid login whose email is
 * not an admin are both `unauthenticated`, so a refusal never says which
 * part was wrong.
 */
export type AdminAccess =
  | { status: "admin"; email: string }
  | { status: "unauthenticated" }
  | { status: "misconfigured" };

/** Decides who is asking for an admin route. Never throws for bad input. */
export async function resolveAdminAccess<Env extends AdminGuardEnv>(options: {
  request: Request;
  env: Env;
  isDev: boolean;
  admins: AdminRepository;
  /** Who is asking. Defaults to HTTP Basic Auth. */
  resolveIdentity?: IdentityResolver<Env>;
}): Promise<AdminAccess> {
  const { request, env, isDev, admins } = options;
  const resolveIdentity = options.resolveIdentity ?? resolveBasicAuthIdentity;

  let email = devBypassEmail({ isDev, env, url: new URL(request.url) });

  if (!email) {
    const identity = await resolveIdentity(request, env);
    if (identity.status === "misconfigured") return { status: "misconfigured" };
    if (identity.status === "anonymous") return { status: "unauthenticated" };
    email = identity.email;
  }

  return (await admins.isAdmin(email))
    ? { status: "admin", email }
    : { status: "unauthenticated" };
}
