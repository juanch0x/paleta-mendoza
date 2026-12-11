import type { AuthService } from "./create-auth";
import { readAuthSecret, type AuthSecretEnv } from "./secret";
import { createD1SessionStore } from "./d1-session";
import { readSession, type SessionLookup } from "./session";
import { readSessionQuickly } from "./session-store";

// The login inside the Worker: builds the auth instance for one request from
// the `DB` binding and the `BETTER_AUTH_SECRET` secret. Used by the
// middleware, the login pages and the Better Auth handler.

type WorkerEnv = AuthSecretEnv & { DB: D1Database };

/**
 * The auth instance for a request on its own origin, or `undefined` while
 * `BETTER_AUTH_SECRET` is unset or too short (callers fail closed with 503).
 */
export async function authForRequest(
  url: URL
): Promise<AuthService | undefined> {
  // Imported lazily: prerendering runs in Node, where this module is absent.
  const { env } = await import("cloudflare:workers");
  const workerEnv = env as WorkerEnv;
  const secret = readAuthSecret(workerEnv);
  if (!secret) return undefined;
  // Better Auth (about 1 MB) loads only when a request needs it.
  const { createD1Auth } = await import("./d1");
  return createD1Auth(workerEnv.DB, { secret, origin: url.origin });
}

/** Whether `BETTER_AUTH_SECRET` is set (and long enough) in this Worker. */
export async function isAuthConfigured(): Promise<boolean> {
  const { env } = await import("cloudflare:workers");
  return readAuthSecret(env as WorkerEnv) !== undefined;
}

/**
 * The session of a request, or `misconfigured` when the login is not set up.
 * The usual case (a valid session, or none) is read with one query and
 * without loading Better Auth (./session-store.ts); the rest goes to Better
 * Auth, which may renew or clear the cookie.
 */
export async function lookupSession(request: Request): Promise<SessionLookup> {
  const { env } = await import("cloudflare:workers");
  const workerEnv = env as WorkerEnv;
  const secret = readAuthSecret(workerEnv);
  if (!secret) return { status: "misconfigured" };
  const url = new URL(request.url);

  const quick = await readSessionQuickly(
    createD1SessionStore(workerEnv.DB),
    // The same rule as Better Auth's `useSecureCookies` (./create-auth.ts).
    { secret, secureCookies: url.origin.startsWith("https://") },
    request.headers
  );
  if (quick.status !== "needs-better-auth") return quick;

  const service = await authForRequest(url);
  if (!service) return { status: "misconfigured" };
  return readSession(service.auth, request.headers);
}
