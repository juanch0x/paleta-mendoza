import type { APIRoute } from "astro";

import { eventoSources } from "@/server/public/evento-sources";
import { tournamentDataResponse } from "@/server/public/tournament-api";

// A public evento's (finished or in progress) pairs, matches and categories,
// read from D1 on demand (issue 34), with the same body and cache policy as
// /api/torneos/<slug>.json. A draft or an unknown slug is a 404.
export const prerender = false;

export const GET: APIRoute = async ({ params }) =>
  tournamentDataResponse(await eventoSources(), params.slug);
