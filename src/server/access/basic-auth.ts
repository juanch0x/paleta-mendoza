import { normalizeEmail } from "../../db/email";

// Interim admin login: HTTP Basic Auth with the admin's email as the user
// name and one shared password, the Worker secret `ADMIN_PASSWORD`. It
// replaces Cloudflare Access until a proper login lands (Access needs Zero
// Trust, which asks for a payment card even on the Free plan). The guard only
// sees an {@link IdentityResolver}, so a Google or Access resolver can replace
// this one without touching the admins lookup.

/** The realm the browser shows in its login prompt. */
export const BASIC_AUTH_REALM = "Paleta Mendoza admin";

/** Shorter secrets are treated as unset, so a placeholder never opens the admin. */
export const MIN_ADMIN_PASSWORD_LENGTH = 16;

/** The Worker bindings this resolver reads. */
export type BasicAuthEnv = {
  /** Worker secret (`wrangler secret put ADMIN_PASSWORD`), never a `var`. */
  ADMIN_PASSWORD?: unknown;
};

/**
 * Who a request claims to be, after checking its credentials:
 * - `identified`: the credentials are valid; the email is normalized. The
 *   caller still has to check it against `admins`.
 * - `anonymous`: no credentials, or wrong ones.
 * - `misconfigured`: the resolver cannot check anything, so nobody gets in.
 */
export type Identity =
  | { status: "identified"; email: string }
  | { status: "anonymous" }
  | { status: "misconfigured" };

/** Turns a request into an identity. Must not throw for bad input. */
export type IdentityResolver<Env> = (
  request: Request,
  env: Env
) => Promise<Identity>;

/** `ADMIN_PASSWORD`, or `undefined` when it is missing or too short. */
export function readAdminPassword(env: BasicAuthEnv): string | undefined {
  const password = env.ADMIN_PASSWORD;
  if (typeof password !== "string") return undefined;
  return password.length >= MIN_ADMIN_PASSWORD_LENGTH ? password : undefined;
}

export type BasicCredentials = { user: string; password: string };

/**
 * Reads `Authorization: Basic base64(user:password)`. The scheme is
 * case-insensitive and the decoded bytes are UTF-8 (RFC 7617, which is why
 * the challenge sends `charset="UTF-8"`). Returns `undefined` for anything
 * else, including bad base64 or a missing colon.
 */
export function readBasicCredentials(
  request: Request
): BasicCredentials | undefined {
  const header = request.headers.get("Authorization");
  const match = header
    ? /^Basic[ ]+([A-Za-z0-9+/=]+)[ ]*$/i.exec(header)
    : null;
  if (!match) return undefined;

  let decoded: string;
  try {
    const binary = atob(match[1]);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }

  const colon = decoded.indexOf(":");
  if (colon < 0) return undefined;
  return { user: decoded.slice(0, colon), password: decoded.slice(colon + 1) };
}

async function sha256(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value)
  );
  return new Uint8Array(digest);
}

/**
 * Compares two strings in time that does not depend on where they differ.
 * Both are hashed first, so the loop always runs over 32 bytes and the
 * length of the secret does not leak either. (workerd also offers
 * `crypto.subtle.timingSafeEqual`, but Node, where the tests run, does not.)
 */
export async function constantTimeEqual(
  a: string,
  b: string
): Promise<boolean> {
  const [left, right] = await Promise.all([sha256(a), sha256(b)]);
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

/** The Basic Auth {@link IdentityResolver}. */
export const resolveBasicAuthIdentity: IdentityResolver<BasicAuthEnv> = async (
  request,
  env
) => {
  const expected = readAdminPassword(env);
  if (!expected) return { status: "misconfigured" };

  const credentials = readBasicCredentials(request);
  if (!credentials) return { status: "anonymous" };

  // Always compare the password, so a malformed email does not answer faster.
  const passwordMatches = await constantTimeEqual(
    credentials.password,
    expected
  );
  const email = normalizeEmail(credentials.user);
  if (!passwordMatches || !email) return { status: "anonymous" };

  return { status: "identified", email };
};
