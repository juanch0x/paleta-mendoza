import { eq } from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";

import { session, user } from "../../db/schema";
import type { SessionLookup, SignedInUser } from "./session";

// The session read on every admin request, without Better Auth. Building a
// Better Auth instance and running `getSession` costs several ms of CPU on
// the edge, because an isolate serves too few requests for V8 to optimize
// that code (measured 2026-12-10). This reads the same signed cookie and
// the same `session` row with one query, and hands every case it does not
// fully handle back to Better Auth (`needs-better-auth`): a session to slide
// forward, an expired or missing row, a cookie cache or a "don't remember
// me" cookie. Better Auth stays the only writer of sessions and cookies.
//
// This module must not import Better Auth (./create-auth.ts): the admin
// middleware loads it on every admin request.

/** Sessions last 30 days and slide with use. */
export const SESSION_SECONDS = 30 * 24 * 60 * 60;

/** A session slides forward when it was last renewed this long ago (Better Auth's default). */
export const SESSION_UPDATE_AGE_SECONDS = 24 * 60 * 60;

/** Better Auth's cookie names (default `better-auth` prefix). */
const COOKIE_PREFIX = "better-auth";
const SECURE_PREFIX = "__Secure-";

/** The cookie names Better Auth uses on an origin. */
export function sessionCookieNames(secureCookies: boolean) {
  const name = (cookie: string) =>
    `${secureCookies ? SECURE_PREFIX : ""}${COOKIE_PREFIX}.${cookie}`;
  return {
    sessionToken: name("session_token"),
    sessionData: name("session_data"),
    dontRemember: name("dont_remember"),
  };
}

/** A session row joined with its user, and the user's ban (the admin plugin's columns). */
export type StoredSession = {
  expiresAt: Date;
  user: SignedInUser;
  ban: { banned: boolean; expiresAt: Date | null };
};

/**
 * Whether a user's ban (the admin plugin's `banned` and `banExpires`) is in
 * force: banned with no end date, or an end date still ahead. Both session
 * reads (this one and Better Auth's, ./session.ts) refuse such a user.
 */
export function isBanInForce(
  ban: { banned?: boolean | null; expiresAt?: Date | null },
  now = Date.now()
): boolean {
  if (ban.banned !== true) return false;
  return !ban.expiresAt || new Date(ban.expiresAt).getTime() > now;
}

/** Where sessions are read from. Only the lookup by token is needed. */
export interface SessionStore {
  findByToken(token: string): Promise<StoredSession | undefined>;
}

/** A Drizzle SQLite database (D1 today, see ./d1-session.ts). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any driver
export type SessionDatabase = BaseSQLiteDatabase<"async", any>;

/** The session store on the auth tables: one indexed query, session joined with user. */
export function createSessionStore(db: SessionDatabase): SessionStore {
  return {
    async findByToken(token) {
      const [row] = await db
        .select({
          expiresAt: session.expiresAt,
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          banned: user.banned,
          banExpires: user.banExpires,
        })
        .from(session)
        .innerJoin(user, eq(user.id, session.userId))
        .where(eq(session.token, token))
        .limit(1);
      if (!row) return undefined;
      const { expiresAt, id, name, email, role, banned, banExpires } = row;
      return {
        expiresAt,
        user: { id, name, email, role: role ?? null },
        ban: { banned: banned === true, expiresAt: banExpires ?? null },
      };
    },
  };
}

/** Cookies by name; the first value of a repeated name wins (as in Better Auth). */
function parseCookies(header: string | null): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!header) return cookies;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (cookies.has(name)) continue;
    let value = part.slice(eq + 1).trim();
    // As better-call does: a leading quote drops the first and last characters.
    if (value.startsWith('"')) value = value.slice(1, -1);
    if (value.includes("%")) {
      try {
        value = decodeURIComponent(value);
      } catch {
        // Not encoded after all: keep it as sent.
      }
    }
    cookies.set(name, value);
  }
  return cookies;
}

/**
 * The token of a cookie signed as Better Auth signs it (`<token>.<HMAC-SHA-256
 * in base64>`), or `undefined` when the signature is missing or wrong.
 */
async function verifySignedToken(
  value: string,
  secret: string
): Promise<string | undefined> {
  const dot = value.lastIndexOf(".");
  if (dot < 1) return undefined;
  const token = value.slice(0, dot);
  const signature = value.slice(dot + 1);
  if (signature.length !== 44 || !signature.endsWith("=")) return undefined;
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(signature), char => char.charCodeAt(0));
  } catch {
    return undefined;
  }
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    bytes,
    encoder.encode(token)
  );
  return valid ? token : undefined;
}

export type QuickSessionLookup =
  | Exclude<SessionLookup, { status: "misconfigured" }>
  | { status: "needs-better-auth" };

/**
 * Reads the session of a request without Better Auth. Answers `signed-in` or
 * `anonymous` only when Better Auth would give the same answer and write
 * nothing (no cookie to set or clear, no row to update or delete); in every
 * other case answers `needs-better-auth`, and the caller asks Better Auth.
 * One deliberate difference: a user whose ban is still in force is
 * `anonymous`, where Better Auth would accept the session.
 */
export async function readSessionQuickly(
  store: SessionStore,
  options: { secret: string; secureCookies: boolean; now?: Date },
  requestHeaders: Headers
): Promise<QuickSessionLookup> {
  const names = sessionCookieNames(options.secureCookies);
  const cookies = parseCookies(requestHeaders.get("Cookie"));

  // Better Auth clears a leftover cookie cache, and handles "don't remember me".
  for (const name of cookies.keys()) {
    if (name.startsWith(names.sessionData))
      return { status: "needs-better-auth" };
  }
  if (cookies.has(names.dontRemember)) return { status: "needs-better-auth" };

  const value = cookies.get(names.sessionToken);
  // No cookie, or a forged one: Better Auth answers "no session" and writes nothing.
  if (!value) return { status: "anonymous", headers: new Headers() };
  const token = await verifySignedToken(value, options.secret);
  if (!token) return { status: "anonymous", headers: new Headers() };

  const found = await store.findByToken(token);
  // A missing or expired session: Better Auth clears the cookie (and deletes the row).
  if (!found) return { status: "needs-better-auth" };
  const now = (options.now ?? new Date()).getTime();
  // Defence in depth: banning (`banUser`) deletes the user's sessions, but a
  // session that somehow survived a ban still in force is refused here.
  // Not handed to Better Auth: its `getSession` does not check bans.
  if (isBanInForce(found.ban, now)) {
    return { status: "anonymous", headers: new Headers() };
  }
  const expiresAt = found.expiresAt.getTime();
  if (expiresAt < now) return { status: "needs-better-auth" };
  // Due to slide forward: Better Auth updates the row and renews the cookie.
  const renewedAt = expiresAt - SESSION_SECONDS * 1000;
  if (renewedAt + SESSION_UPDATE_AGE_SECONDS * 1000 <= now) {
    return { status: "needs-better-auth" };
  }

  return { status: "signed-in", user: found.user, headers: new Headers() };
}
