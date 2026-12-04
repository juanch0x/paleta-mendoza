import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";

import { handleTournamentDiagnostics } from "@/server/torneo-diagnostico";

// Rendered on demand by the Worker: it reads secrets and the live sheet.
export const prerender = false;

export const GET: APIRoute = ({ request }) =>
  handleTournamentDiagnostics({ env, request });
