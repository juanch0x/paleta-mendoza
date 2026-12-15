import type { APIRoute } from "astro";

import { tournamentDataResponse } from "@/server/public/tournament-api";
import { tournamentSources } from "@/server/public/tournament-sources";

// A public tournament's (finished or in progress) pairs and matches, read from D1 on demand. The
// tournament page renders a light shell and its island fetches this, so the
// fixture is never rendered by the Worker (CPU, issue 15).
export const prerender = false;

export const GET: APIRoute = async ({ params }) =>
  tournamentDataResponse(await tournamentSources(), params.slug);
