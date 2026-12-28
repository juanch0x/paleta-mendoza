import type { APIRoute } from "astro";

import { refuseAdminRequest } from "@/server/access/responses";
import { signOut } from "@/server/auth/pages";
import { authForRequest } from "@/server/auth/worker";

// "Cerrar sesión": a POST form on every admin page (never a link), so a
// prefetch or another site cannot sign anyone out. src/middleware.ts refuses
// cross-site POSTs first.
export const prerender = false;

export const ALL: APIRoute = async ({ request, url }) => {
  const service = await authForRequest(url);
  if (!service) return refuseAdminRequest({ status: "misconfigured" }, false);

  const result = await signOut({ request, service });
  if (result.kind === "method-not-allowed") {
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  }
  result.headers.set("Location", result.location);
  return new Response(null, { status: 303, headers: result.headers });
};
