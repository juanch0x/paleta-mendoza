/**
 * Cache policy of the public pages rendered on demand from D1 (issue 09).
 *
 * `max-age=60` lets browsers reuse a page for a minute, so an admin edit
 * shows up within a minute without a deploy. A `Cache-Control` header alone
 * does not make Cloudflare's CDN cache a Worker's own response: every request
 * still runs the Worker. The header is what Workers Cache (`"cache":
 * { "enabled": true }` in wrangler.jsonc) would honor if it is turned on; see
 * the issue 09 notes for why it is not turned on yet.
 *
 * Errors are never cached, and neither are admin responses (`ADMIN_HEADERS`
 * sets `no-store`).
 */
export const PUBLIC_CACHE_CONTROL = "public, max-age=60";

/** Sets the public cache policy on an on-demand response's headers. */
export function setPublicCache(headers: Headers): void {
  headers.set("Cache-Control", PUBLIC_CACHE_CONTROL);
}

/** Marks a response as never cached, such as an error. */
export function setNoStore(headers: Headers): void {
  headers.set("Cache-Control", "no-store");
}
