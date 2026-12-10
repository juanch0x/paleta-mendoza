import type { Auth } from "./create-auth";

/** The signed-in user as the admin pages see it (`Astro.locals.admin`). */
export type SignedInUser = {
  id: string;
  name: string;
  email: string;
  /** The admin plugin's role (./roles.ts), or `null` when none is set. */
  role: string | null;
};

/**
 * Who a request belongs to. `headers` carries any `Set-Cookie` Better Auth
 * wants sent back, such as the renewed cookie when a session slides forward;
 * the caller copies it onto the response.
 */
export type SessionLookup =
  | { status: "signed-in"; user: SignedInUser; headers: Headers }
  | { status: "anonymous"; headers: Headers }
  | { status: "misconfigured" };

/**
 * Reads the session of a request from its cookie, through Better Auth. Every
 * read looks up the session row (no cookie cache), so a revoked session
 * stops working at once; banning a user (`banUser`) deletes their sessions.
 * Better Auth's read does not check bans itself: the admin middleware's
 * quick read (./session-store.ts) also refuses a still-banned user.
 */
export async function readSession(
  auth: Auth,
  requestHeaders: Headers
): Promise<SessionLookup> {
  const { headers, response } = await auth.api.getSession({
    headers: requestHeaders,
    returnHeaders: true,
  });
  if (!response) return { status: "anonymous", headers };

  const { id, name, email, role } = response.user;
  return {
    status: "signed-in",
    user: { id, name, email, role: role ?? null },
    headers,
  };
}
