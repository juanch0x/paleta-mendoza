import type { APIRoute } from "astro";

// Catch-all for /api/admin and unknown /api/admin/* paths. Without a matching
// route the adapter would serve the static 404 page and skip the middleware;
// with it, src/middleware.ts guards every path under /api/admin, and only a
// verified admin learns that the path does not exist.
export const prerender = false;

export const ALL: APIRoute = () =>
  Response.json({ error: "Not found" }, { status: 404 });
