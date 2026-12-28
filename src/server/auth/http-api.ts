// Which of Better Auth's HTTP endpoints (/api/auth/*) answer at all. The
// browser never calls Better Auth directly: the login pages call it on the
// server (./pages.ts). Only email sign-in stays open, as the same endpoint
// /ingresar uses (and the same rate limit bucket per IP). Every other path,
// the admin plugin's included, answers 404 before Better Auth runs, so it
// never touches the database, not even the rate limit table.

const OPEN_ENDPOINTS: ReadonlyArray<{ method: string; path: string }> = [
  { method: "POST", path: "/sign-in/email" },
];

/** `path` is relative to the auth base path, for example `/sign-in/email`. */
export function isOpenAuthEndpoint(method: string, path: string): boolean {
  return OPEN_ENDPOINTS.some(
    endpoint => endpoint.method === method && endpoint.path === path
  );
}
