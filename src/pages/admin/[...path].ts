import type { APIRoute } from "astro";

// Catch-all for unknown /admin/* paths (the more specific /admin page wins).
// Without a matching route the adapter would serve the static 404 page and
// skip the middleware; with it, src/middleware.ts guards every path under
// /admin, and only a verified admin learns that the path does not exist.
export const prerender = false;

export const ALL: APIRoute = () =>
  new Response("Página no encontrada", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
