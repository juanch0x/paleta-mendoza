import type { PlatformProxy } from "wrangler";

import { createOrRecoverAdmin } from "../server/auth/accounts";
import { createD1Auth } from "../server/auth/d1";
import { createMigratedLocalD1 } from "./local-d1";

// Better Auth over a migrated in-memory local D1 (Miniflare), for tests. Every
// instance made by `make` shares the same database, as separate Worker
// isolates do in production.

export const ORIGIN = "https://paleta-mendoza.example.workers.dev";
/** Test-only, never a real secret. */
export const TEST_SECRET = "test-only-secret-0123456789abcdefghijklmnop";

export type TestAuth = Awaited<ReturnType<typeof createTestAuth>>;

export async function createTestAuth() {
  const proxy: PlatformProxy<{ DB: D1Database }> =
    await createMigratedLocalD1();
  const db = proxy.env.DB;
  const make = (origin = ORIGIN) =>
    createD1Auth(db, { secret: TEST_SECRET, origin });

  return {
    db,
    make,
    dispose: () => proxy.dispose(),
  };
}

/** `name=value` pairs from a response's `Set-Cookie`, for a `Cookie` header. */
export function cookiesFrom(response: Response): string {
  return response.headers
    .getSetCookie()
    .map(cookie => cookie.split(";")[0])
    .filter(pair => !pair.endsWith("="))
    .join("; ");
}

/** A JSON POST to Better Auth's handler, as a same-origin browser sends it. */
export function authRequest(
  path: string,
  body: unknown,
  options: { ip?: string; cookie?: string; origin?: string } = {}
): Request {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Origin: options.origin ?? ORIGIN,
    "cf-connecting-ip": options.ip ?? "203.0.113.10",
  };
  if (options.cookie) headers.Cookie = options.cookie;
  return new Request(`${ORIGIN}/api/auth${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

/**
 * Creates an account with the admin script's function and sets its password
 * through the link, as the owner would. Returns the user id.
 */
export async function createAccountWithPassword(
  testAuth: TestAuth,
  options: { email: string; password: string; role?: string }
): Promise<string> {
  const service = testAuth.make();
  const { token } = await createOrRecoverAdmin(service, {
    email: options.email,
  });
  await service.auth.api.resetPassword({
    body: { token, newPassword: options.password },
  });
  const context = await service.auth.$context;
  const found = await context.internalAdapter.findUserByEmail(options.email);
  if (!found) throw new Error("account not created");
  if (options.role) {
    await context.internalAdapter.updateUser(found.user.id, {
      role: options.role,
    });
  }
  return found.user.id;
}
