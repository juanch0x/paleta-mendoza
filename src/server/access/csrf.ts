// Cross-site request forgery guard for admin and login routes. The session
// cookie is sent by the browser automatically, so another site could make a
// signed-in admin's browser submit a form to /api/admin. Writes must come
// from our own pages; reads (GET, HEAD, OPTIONS) must never change anything,
// so they are not checked.

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Whether a request may change state from where it came from. Safe methods
 * always may. Anything else needs `Sec-Fetch-Site: same-origin` (sent by
 * every current browser) or, when that header is absent, an `Origin` equal
 * to this site's origin. A request with neither is refused.
 */
export function isSameOriginWrite(request: Request, origin: string): boolean {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return true;

  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite !== null) return fetchSite === "same-origin";

  return request.headers.get("Origin") === origin;
}
