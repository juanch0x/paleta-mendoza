import { adminRouteKind, panelRouteAccess } from "../access/admin-guard";

// The login's paths and return-URL rules. Kept apart from ./pages.ts (which
// loads Better Auth) so the middleware and the admin layout can use them
// without pulling Better Auth into every request.

export const SIGN_IN_PATH = "/ingresar";
export const SIGN_OUT_PATH = "/cerrar-sesion";
export const ADMIN_HOME_PATH = "/admin";
/**
 * The operator's old page (issue 19). Since issue 20 operators use /admin and
 * this URL only redirects there; the guard's prefix is in admin-guard.
 */
export const LEGACY_OPERATOR_PATH = "/operador";
/** The query parameter that carries the admin page asked for before login. */
export const RETURN_PARAM = "volver";
/** Set on /ingresar after a password was set. */
export const PASSWORD_SET_PARAM = "listo";

/**
 * Where to go after signing in: the admin page asked for before the login,
 * when it is a path on this site under /admin; `/admin` otherwise. A full
 * URL, a protocol-relative `//host` or `/\host`, or any other path is
 * ignored, so the login cannot send anyone to another site.
 */
export function safeReturnPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return ADMIN_HOME_PATH;
  }
  if (value.includes("\\")) return ADMIN_HOME_PATH;
  const base = "https://paleta.invalid";
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return ADMIN_HOME_PATH;
  }
  if (url.origin !== base || adminRouteKind(url.pathname) !== "page") {
    return ADMIN_HOME_PATH;
  }
  return `${url.pathname}${url.search}`;
}

/**
 * Where a user lands after signing in: the page they asked for
 * (`returnPath`, already checked by `safeReturnPath`) when their role may
 * open it, `/admin` otherwise. An operator who asked for an admin-only page
 * lands on `/admin` instead of a refusal.
 */
export function landingPathFor(
  role: string | null | undefined,
  returnPath: string
): string {
  const { pathname } = new URL(returnPath, "https://paleta.invalid");
  return panelRouteAccess({ role: role ?? null }, [pathname]).allowed
    ? returnPath
    : ADMIN_HOME_PATH;
}

/** The login URL that comes back to `path` (an admin page) afterwards. */
export function signInPathFor(path: string): string {
  const target = safeReturnPath(path);
  if (target === ADMIN_HOME_PATH) return SIGN_IN_PATH;
  return `${SIGN_IN_PATH}?${new URLSearchParams({ [RETURN_PARAM]: target })}`;
}
