import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";

import { createD1PlayerRepository } from "@/data/repositories/d1";
import {
  handleTournamentDiagnostics,
  type TournamentDiagnosticsEnv,
} from "@/server/torneo-diagnostico";

// Rendered on demand by the Worker: it reads secrets, the live sheet and the
// D1 player registry.
export const prerender = false;

// Secrets are not in the generated `Env`; the handler checks each one.
const workerEnv = env as typeof env & TournamentDiagnosticsEnv;

export const GET: APIRoute = ({ request }) =>
  handleTournamentDiagnostics({
    env: workerEnv,
    request,
    // Created on use: a refused request never touches the database.
    players: { list: () => createD1PlayerRepository(workerEnv.DB).list() },
  });
