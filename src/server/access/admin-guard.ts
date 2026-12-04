import type { JWTVerifyGetKey } from "jose";

import type { AdminRepository } from "../../data/repositories/types";
import {
  accessKeySet,
  readAccessConfig,
  readAccessToken,
  verifyAccessToken,
  type AccessEnv,
} from "./jwt";

// Admin routes: authentication comes from Cloudflare Access, authorization
// from the D1 `admins` table (docs/adr/0001-replace-sheets-with-d1.md).
// This guard runs for every admin request on every hostname, so a hostname
// that Access does not cover (workers.dev, a Preview URL, a Version URL)
// still gets a 403 without a valid Access token.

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

/** Environment the guard reads: Access settings plus the dev-only bypass. */
export type AdminGuardEnv = AccessEnv & {
  /**
   * Local development only (`.dev.vars`): the email to sign in as, since
   * `astro dev` has no Access in front of it. Ignored unless {@link devBypassEmail}
   * allows it.
   */
  ACCESS_DEV_BYPASS_EMAIL?: unknown;
};

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The email to sign in as without Access, or `undefined`. All three must
 * hold: the code runs in the Vite dev server (`import.meta.env.DEV`, which
 * `astro build` replaces with `false`, so a deployed Worker never gets here),
 * the request is for a loopback hostname, and `.dev.vars` sets
 * `ACCESS_DEV_BYPASS_EMAIL`.
 */
export function devBypassEmail(options: {
  isDev: boolean;
  env: AdminGuardEnv;
  url: URL;
}): string | undefined {
  const { isDev, env, url } = options;
  if (isDev !== true) return undefined;
  if (!LOCAL_HOSTNAMES.has(url.hostname)) return undefined;
  const email =
    typeof env.ACCESS_DEV_BYPASS_EMAIL === "string"
      ? env.ACCESS_DEV_BYPASS_EMAIL.trim().toLowerCase()
      : "";
  return email || undefined;
}

export type AdminAccess =
  | { status: "admin"; email: string }
  | { status: "not-admin"; email: string }
  | { status: "unauthenticated" }
  | { status: "keys-unavailable" }
  | { status: "misconfigured" };

/**
 * Decides who is asking for an admin route. Never throws for a bad token:
 * anything short of a verified Access email is refused, as
 * `unauthenticated`, or as `keys-unavailable` when the Access signing keys
 * could not be fetched (the token was not checked, so it is not accepted).
 */
export async function resolveAdminAccess(options: {
  request: Request;
  env: AdminGuardEnv;
  isDev: boolean;
  admins: AdminRepository;
  /** Overrides the team's remote key set (tests use local keys). */
  keys?: JWTVerifyGetKey;
}): Promise<AdminAccess> {
  const { request, env, isDev, admins } = options;

  let email = devBypassEmail({ isDev, env, url: new URL(request.url) });

  if (!email) {
    const config = readAccessConfig(env);
    if (!config) return { status: "misconfigured" };

    const result = await verifyAccessToken(
      readAccessToken(request),
      config,
      options.keys ?? accessKeySet(config)
    );
    if (!result.ok) {
      return result.reason === "keys-unavailable"
        ? { status: "keys-unavailable" }
        : { status: "unauthenticated" };
    }
    email = result.identity.email;
  }

  return (await admins.isAdmin(email))
    ? { status: "admin", email }
    : { status: "not-admin", email };
}
