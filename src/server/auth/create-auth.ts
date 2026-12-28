// The minimal entry leaves out Kysely (about 600 KiB): the Drizzle adapter
// does not need it, and migrations go through drizzle-kit.
import { betterAuth } from "better-auth/minimal";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin } from "better-auth/plugins/admin";

import {
  account,
  rateLimit,
  session,
  user,
  verification,
} from "../../db/schema";
import { normalizeEmail } from "../../db/email";
import { hashPassword, verifyPassword } from "./password";
import { ROLES } from "./roles";
import { SESSION_SECONDS, SESSION_UPDATE_AGE_SECONDS } from "./session-store";
import { hashVerificationIdentifier } from "./verification-identifier";

// The one Better Auth instance factory (docs/adr/0001-replace-sheets-with-d1.md,
// "Auth"). It is built per request, because the D1 binding only exists inside
// a request. Pages, the middleware and scripts get an instance from here (or
// from ./d1.ts, which adds the D1 binding) and never touch the adapter.

/** Sessions last 30 days and slide with use (defined with the session read). */
export { SESSION_SECONDS };

/** A set-password link works once, for 72 hours. */
export const SET_PASSWORD_TOKEN_SECONDS = 72 * 60 * 60;

export const MIN_PASSWORD_LENGTH = 8;

/** Login attempts allowed per IP per window, stored in the database. */
export const SIGN_IN_RATE_LIMIT = { window: 60, max: 5 } as const;

/** Where Better Auth's handler is mounted (src/pages/api/auth/[...all].ts). */
export const AUTH_BASE_PATH = "/api/auth";

/**
 * A Drizzle database for the auth tables. Which driver is behind it (D1
 * today) is the caller's business; the provider is set below, once.
 */
export type AuthDatabase = Parameters<typeof drizzleAdapter>[0];

/**
 * Better Auth's log lines, without the values passed along with them: an
 * error's message can carry SQL, emails or other request data, so only its
 * type is logged (as the admin guard does).
 */
function logWithoutDetails(
  level: "debug" | "info" | "warn" | "error",
  message: string,
  ...args: unknown[]
) {
  const types = args
    .map(arg => (arg instanceof Error ? arg.name : typeof arg))
    .join(", ");
  const line = `Better Auth ${level}: ${message}${types ? ` (${types})` : ""}`;
  // eslint-disable-next-line no-console -- server log, read in Workers Logs
  (level === "error" ? console.error : console.warn)(line);
}

export type CreateAuthOptions = {
  database: AuthDatabase;
  /** `BETTER_AUTH_SECRET`, already checked (./secret.ts). */
  secret: string;
  /**
   * The public origin this instance answers on: the request's origin in the
   * Worker (workers.dev, a Preview URL or the custom domain), or the target's
   * origin in the admin script. Better Auth trusts only this origin.
   */
  origin: string;
};

function buildAuth(
  { database, secret, origin }: CreateAuthOptions,
  captureResetToken: (email: string, token: string) => void
) {
  return betterAuth({
    appName: "Paleta Mendoza",
    baseURL: origin,
    basePath: AUTH_BASE_PATH,
    secret,
    logger: { level: "warn", log: logWithoutDetails },
    // The only place that names the SQL dialect: a move to Postgres changes
    // this line and the schema, nothing else.
    database: drizzleAdapter(database, {
      provider: "sqlite",
      schema: { user, session, account, verification, rateLimit },
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      resetPasswordTokenExpiresIn: SET_PASSWORD_TOKEN_SECONDS,
      revokeSessionsOnPasswordReset: true,
      // There is no email provider: the token is handed back to whoever asked
      // for it (`issueSetPasswordToken`), which builds the link on its origin.
      sendResetPassword: async ({ user, token }) => {
        captureResetToken(user.email, token);
      },
      password: {
        hash: password => hashPassword(password),
        verify: verifyPassword,
      },
    },
    // No cookie cache: every request reads the session row, so a revoked
    // session stops working at once (banning a user with `banUser` deletes
    // their sessions). The admin middleware reads the session without Better
    // Auth (./session-store.ts), with these values, and also refuses a user
    // whose ban is still in force if a session of theirs somehow survived.
    session: {
      expiresIn: SESSION_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS,
    },
    rateLimit: {
      // Better Auth turns rate limiting off outside production by default.
      enabled: true,
      // Worker memory is not shared across isolates.
      storage: "database",
      // Only sign-in is limited, so only sign-in writes rate limit rows. The
      // first matching key wins: sign-in comes before the catch-all.
      customRules: {
        "/sign-in/email": { ...SIGN_IN_RATE_LIMIT },
        "/**": false,
      },
    },
    // Set-password links are issued only on the server (the admin script and,
    // in issue 19, the operators screen), never over HTTP.
    disabledPaths: ["/request-password-reset"],
    // Set-password tokens are stored hashed (./verification-identifier.ts).
    verification: { storeIdentifier: { hash: hashVerificationIdentifier } },
    advanced: {
      // `__Secure-` cookies (Secure, HttpOnly, SameSite=Lax) on https; plain
      // ones only on http://localhost in development.
      useSecureCookies: origin.startsWith("https://"),
      // A Worker request carries no X-Forwarded-For; Cloudflare sets this
      // header (and overwrites any value the client sent).
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    plugins: [
      admin({ defaultRole: ROLES.operator, adminRoles: [ROLES.admin] }),
    ],
    telemetry: { enabled: false },
  });
}

/** A Better Auth instance plus the set-password token helper. */
export type AuthService = ReturnType<typeof createAuth>;
export type Auth = AuthService["auth"];

/** Builds the auth instance for one request (or one script run). */
export function createAuth(options: CreateAuthOptions) {
  const tokens = new Map<string, string>();
  const auth = buildAuth(options, (email, token) =>
    tokens.set(email.toLowerCase(), token)
  );

  return {
    auth,
    /**
     * Issues a one-time set-password token (72 hours) for an existing account
     * and returns it, or `undefined` when no account has that email. Nothing
     * is sent: the caller builds the link (./set-password-link.ts).
     */
    async issueSetPasswordToken(email: string): Promise<string | undefined> {
      const normalized = normalizeEmail(email);
      if (!normalized) return undefined;
      tokens.delete(normalized);
      await auth.api.requestPasswordReset({ body: { email: normalized } });
      const token = tokens.get(normalized);
      tokens.delete(normalized);
      return token;
    },
  };
}
