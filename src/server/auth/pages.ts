import {
  AUTH_BASE_PATH,
  MIN_PASSWORD_LENGTH,
  type AuthService,
} from "./create-auth";
import {
  OPERATOR_HOME_PATH,
  PASSWORD_SET_PARAM,
  RETURN_PARAM,
  safeReturnPath,
  SIGN_IN_PATH,
} from "./paths";
import { isAdminRole } from "./roles";
import { isBanInForce } from "./session-store";

// Request handling for the login pages (src/pages/ingresar.astro,
// src/pages/crear-contrasena.astro, src/pages/cerrar-sesion.ts). Each handler
// takes the request and returns what the page must do, so the rules are
// tested here against Better Auth on a local D1. Forms post to the page
// itself and work without JavaScript. This module loads Better Auth: only the
// login routes import it (the paths live in ./paths.ts).

export {
  ADMIN_HOME_PATH,
  OPERATOR_HOME_PATH,
  PASSWORD_SET_PARAM,
  RETURN_PARAM,
  safeReturnPath,
  SIGN_IN_PATH,
  SIGN_OUT_PATH,
  signInPathFor,
} from "./paths";

export const MAX_PASSWORD_LENGTH = 128;

export const AUTH_MESSAGES = {
  wrongCredentials: "El correo o la contraseña no son correctos.",
  accountDeactivated: "Tu cuenta está desactivada. Hablá con el administrador.",
  tooManyAttempts:
    "Hiciste muchos intentos. Esperá un minuto y probá de nuevo.",
  signInFailed:
    "No pudimos iniciar sesión. Revisá tu conexión y probá de nuevo en unos minutos.",
  passwordSet: "Listo. Ya podés ingresar con tu nueva contraseña.",
  linkInvalid: "Este enlace ya no sirve. Pedile uno nuevo al administrador.",
  passwordTooShort: `La contraseña tiene que tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`,
  passwordTooLong: `La contraseña puede tener hasta ${MAX_PASSWORD_LENGTH} caracteres.`,
  setPasswordFailed:
    "No pudimos guardar la contraseña. Revisá tu conexión y volvé a tocar el botón.",
} as const;

export type AuthPageResult<View> =
  | { kind: "render"; status: number; view: View }
  | { kind: "redirect"; location: string; headers: Headers }
  | { kind: "method-not-allowed" };

type Logger = (message: string) => void;
// eslint-disable-next-line no-console -- server log, read in Workers Logs
const defaultLog: Logger = message => console.error(message);

/** Logs a failure without its message, which may hold data or internals. */
function logFailure(log: Logger, action: string, error: unknown) {
  log(
    `Login: ${action} failed (${error instanceof Error ? error.name : "unknown error"}).`
  );
}

async function readForm(request: Request): Promise<FormData | undefined> {
  try {
    return await request.formData();
  } catch {
    return undefined;
  }
}

const field = (form: FormData | undefined, name: string): string => {
  const value = form?.get(name);
  return typeof value === "string" ? value : "";
};

/** The role in a successful sign-in's JSON body, if it can be read. */
async function signedInRole(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.json()) as { user?: { role?: unknown } };
    return typeof body.user?.role === "string" ? body.user.role : undefined;
  } catch {
    return undefined;
  }
}

/** The error code in a refused Better Auth response's JSON body. */
async function responseCode(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.json()) as { code?: unknown };
    return typeof body.code === "string" ? body.code : undefined;
  } catch {
    return undefined;
  }
}

export type SignInView = {
  email: string;
  returnPath: string;
  error?: string;
  notice?: string;
};

/**
 * /ingresar. GET shows the form. POST signs in through Better Auth's handler,
 * so the database-backed rate limit applies exactly as on
 * /api/auth/sign-in/email, and on success redirects with the session cookie.
 */
export async function signInPage(options: {
  request: Request;
  service: AuthService;
  log?: Logger;
}): Promise<AuthPageResult<SignInView>> {
  const { request, service, log = defaultLog } = options;
  const url = new URL(request.url);

  if (request.method !== "POST") {
    return {
      kind: "render",
      status: 200,
      view: {
        email: "",
        returnPath: safeReturnPath(url.searchParams.get(RETURN_PARAM)),
        notice: url.searchParams.has(PASSWORD_SET_PARAM)
          ? AUTH_MESSAGES.passwordSet
          : undefined,
      },
    };
  }

  const form = await readForm(request);
  const email = field(form, "email").trim();
  const password = field(form, "password");
  const returnPath = safeReturnPath(field(form, RETURN_PARAM));
  const render = (status: number, error: string) => ({
    kind: "render" as const,
    status,
    view: { email, returnPath, error },
  });

  const headers = new Headers({
    "Content-Type": "application/json",
    Origin: url.origin,
  });
  // The client IP Cloudflare set; Better Auth's rate limit is per IP.
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) headers.set("cf-connecting-ip", ip);
  const userAgent = request.headers.get("User-Agent");
  if (userAgent) headers.set("User-Agent", userAgent);

  let response: Response;
  try {
    response = await service.auth.handler(
      new Request(new URL(`${AUTH_BASE_PATH}/sign-in/email`, url.origin), {
        method: "POST",
        headers,
        body: JSON.stringify({ email, password }),
      })
    );
  } catch (error) {
    logFailure(log, "sign-in", error);
    return render(503, AUTH_MESSAGES.signInFailed);
  }

  if (response.ok) {
    const cookies = new Headers();
    for (const cookie of response.headers.getSetCookie()) {
      cookies.append("Set-Cookie", cookie);
    }
    // The admin goes where they asked; anyone else to their own page (the
    // middleware would send them there from /admin anyway).
    const role = await signedInRole(response);
    const location = isAdminRole(role) ? returnPath : OPERATOR_HOME_PATH;
    return { kind: "redirect", location, headers: cookies };
  }
  if (response.status === 429)
    return render(429, AUTH_MESSAGES.tooManyAttempts);
  // The admin plugin refuses to create a session for a banned user, which
  // only happens after the password was checked: a wrong password still gets
  // the generic message, so this says nothing about which emails exist.
  if (
    response.status === 403 &&
    (await responseCode(response)) === "BANNED_USER"
  ) {
    return render(403, AUTH_MESSAGES.accountDeactivated);
  }
  // A wrong password, an unknown email, an empty or malformed field: the
  // same answer, which never says which part was wrong.
  if (response.status >= 400 && response.status < 500) {
    return render(401, AUTH_MESSAGES.wrongCredentials);
  }
  log(`Login: sign-in answered ${response.status}.`);
  return render(503, AUTH_MESSAGES.signInFailed);
}

export type SetPasswordView =
  | { state: "form"; token: string; error?: string }
  | { state: "invalid-link" };

const RESET_PREFIX = "reset-password:";

/**
 * Whether a set-password token exists, has not expired and belongs to an
 * account that is not deactivated. Deactivating revokes the user's links
 * (src/server/admin/operator-accounts.ts); the ban check here is a second
 * net, so a link that somehow survived cannot set a password while the
 * account is deactivated (it would work again after "Reactivar").
 */
async function isUsableToken(service: AuthService, token: string) {
  const context = await service.auth.$context;
  const verification = await context.internalAdapter.findVerificationValue(
    `${RESET_PREFIX}${token}`
  );
  if (!verification || verification.expiresAt <= new Date()) return false;
  const user = await context.internalAdapter.findUserById(verification.value);
  if (!user) return false;
  const { banned, banExpires } = user as {
    banned?: boolean | null;
    banExpires?: Date | null;
  };
  return !isBanInForce({ banned, expiresAt: banExpires });
}

const errorCode = (error: unknown): string | undefined => {
  if (typeof error !== "object" || error === null || !("body" in error)) {
    return undefined;
  }
  const body = (error as { body?: { code?: unknown } }).body;
  return typeof body?.code === "string" ? body.code : undefined;
};

/**
 * /crear-contrasena?token=…. GET shows the form, or says the link no longer
 * works. POST sets the password (Better Auth's `resetPassword`, which uses
 * the token once and ends the user's other sessions) and goes to /ingresar.
 */
export async function setPasswordPage(options: {
  request: Request;
  service: AuthService;
  log?: Logger;
}): Promise<AuthPageResult<SetPasswordView>> {
  const { request, service, log = defaultLog } = options;
  const invalid = {
    kind: "render" as const,
    status: 410,
    view: { state: "invalid-link" as const },
  };

  if (request.method !== "POST") {
    const token = new URL(request.url).searchParams.get("token") ?? "";
    if (!token) return invalid;
    try {
      if (!(await isUsableToken(service, token))) return invalid;
    } catch (error) {
      logFailure(log, "set-password link check", error);
      return {
        kind: "render",
        status: 503,
        view: { state: "form", token, error: AUTH_MESSAGES.setPasswordFailed },
      };
    }
    return { kind: "render", status: 200, view: { state: "form", token } };
  }

  const form = await readForm(request);
  const token = field(form, "token");
  const password = field(form, "password");
  if (!token) return invalid;
  const formError = (status: number, error: string) => ({
    kind: "render" as const,
    status,
    view: { state: "form" as const, token, error },
  });

  if (password.length < MIN_PASSWORD_LENGTH) {
    return formError(422, AUTH_MESSAGES.passwordTooShort);
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return formError(422, AUTH_MESSAGES.passwordTooLong);
  }

  try {
    if (!(await isUsableToken(service, token))) return invalid;
  } catch (error) {
    logFailure(log, "set-password link check", error);
    return formError(503, AUTH_MESSAGES.setPasswordFailed);
  }

  try {
    await service.auth.api.resetPassword({
      body: { token, newPassword: password },
    });
  } catch (error) {
    const code = errorCode(error);
    if (code === "INVALID_TOKEN" || code === "USER_NOT_FOUND") return invalid;
    if (code === "PASSWORD_TOO_SHORT") {
      return formError(422, AUTH_MESSAGES.passwordTooShort);
    }
    if (code === "PASSWORD_TOO_LONG") {
      return formError(422, AUTH_MESSAGES.passwordTooLong);
    }
    logFailure(log, "set-password", error);
    return formError(503, AUTH_MESSAGES.setPasswordFailed);
  }

  return {
    kind: "redirect",
    location: `${SIGN_IN_PATH}?${PASSWORD_SET_PARAM}=1`,
    headers: new Headers(),
  };
}

/**
 * /cerrar-sesion, POST only (a form button, never a link): ends the session
 * in the database, clears the cookie and goes to /ingresar. Without a
 * session it just goes to /ingresar.
 */
export async function signOut(options: {
  request: Request;
  service: AuthService;
  log?: Logger;
}): Promise<Exclude<AuthPageResult<never>, { kind: "render" }>> {
  const { request, service, log = defaultLog } = options;
  if (request.method !== "POST") return { kind: "method-not-allowed" };

  const headers = new Headers();
  try {
    const result = await service.auth.api.signOut({
      headers: request.headers,
      returnHeaders: true,
    });
    for (const cookie of result.headers.getSetCookie()) {
      headers.append("Set-Cookie", cookie);
    }
  } catch (error) {
    // No session (or it already ended): nothing to end.
    if (errorCode(error) !== "FAILED_TO_GET_SESSION") {
      logFailure(log, "sign-out", error);
    }
  }
  return { kind: "redirect", location: SIGN_IN_PATH, headers };
}
