import type { APIRoute } from "astro";

import { ADMIN_HOME_PATH } from "@/server/auth/paths";

// The operator's old page (issue 19). Since issue 20 operators use /admin;
// this URL stays because operators may have it saved. src/middleware.ts
// answers it first (a signed-in user goes to /admin, anyone else to the
// login); this route only makes sure the URL is matched, so the middleware
// runs, and sends anyone who reaches it to /admin, which is guarded.
export const prerender = false;

export const ALL: APIRoute = () =>
  new Response(null, { status: 303, headers: { Location: ADMIN_HOME_PATH } });
