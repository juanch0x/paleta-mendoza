import type { APIRoute } from "astro";

import { refuseAdminRequest } from "@/server/access/responses";
import { authForRequest } from "@/server/auth/worker";

// Better Auth's HTTP API (/api/auth/*), built per request on its own origin.
// src/middleware.ts adds the admin response headers and refuses cross-site
// writes first. Sign-up is disabled and set-password links are never issued
// over HTTP (src/server/auth/create-auth.ts).
export const prerender = false;

export const ALL: APIRoute = async ({ request, url }) => {
  const service = await authForRequest(url);
  if (!service) return refuseAdminRequest({ status: "misconfigured" }, true);
  return service.auth.handler(request);
};
