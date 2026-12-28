import type { APIRoute } from "astro";

import { refuseAdminRequest } from "@/server/access/responses";
import { AUTH_BASE_PATH } from "@/server/auth/create-auth";
import { isOpenAuthEndpoint } from "@/server/auth/http-api";
import { authForRequest } from "@/server/auth/worker";

// Better Auth's HTTP API (/api/auth/*), built per request on its own origin.
// src/middleware.ts adds the admin response headers and refuses cross-site
// writes first. Only the endpoints in src/server/auth/http-api.ts answer;
// every other path is a 404 that never reaches Better Auth or the database.
export const prerender = false;

const notFound = () =>
  new Response("Not found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });

export const ALL: APIRoute = async ({ request, url }) => {
  const path = url.pathname.slice(AUTH_BASE_PATH.length);
  if (!isOpenAuthEndpoint(request.method, path)) return notFound();
  const service = await authForRequest(url);
  if (!service) return refuseAdminRequest({ status: "misconfigured" }, true);
  return service.auth.handler(request);
};
