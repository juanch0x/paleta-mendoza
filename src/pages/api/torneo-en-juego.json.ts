import type { APIRoute } from "astro";

import { liveTournamentResponse } from "@/server/public/live-tournament-api";
import { tournamentSources } from "@/server/public/tournament-sources";

// Whether a federation tournament is in progress, and which: the header's
// live dot fetches this once per page (issue 28), so starting or finishing
// a tournament needs no redeploy and static pages stay static.
export const prerender = false;

export const GET: APIRoute = async () =>
  liveTournamentResponse(await tournamentSources());
