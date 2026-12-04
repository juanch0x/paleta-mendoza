import {
  diagnoseTournamentSheets,
  fetchTournamentSheetGrids,
} from "../data/tournament-diagnostics";
import { FEDERATION_SCORING_RULE } from "../domain/parse-sets";
import type { Player } from "../domain/player";

/** The subset of the Worker environment this endpoint reads. */
export type TournamentDiagnosticsEnv = {
  /** Cloudflare Workers static assets binding. */
  ASSETS?: { fetch: (input: URL) => Promise<Response> };
  GOOGLE_SHEETS_API_KEY?: string;
  GOOGLE_SHEETS_SPREADSHEET_ID?: string;
  TOURNAMENT_DIAGNOSTICS_TOKEN?: string;
};

type Context = {
  env: TournamentDiagnosticsEnv;
  request: Request;
};

/**
 * The registry is published at build time as a static asset. Name checks are
 * non-blocking warnings, so a missing registry only skips them.
 */
const loadPlayerRegistry = async (
  env: TournamentDiagnosticsEnv,
  request: Request
): Promise<Player[] | undefined> => {
  try {
    const response = await env.ASSETS?.fetch(
      new URL("/jugadores/registro.json", request.url)
    );
    return response?.ok ? ((await response.json()) as Player[]) : undefined;
  } catch {
    return undefined;
  }
};

export const handleTournamentDiagnostics = async ({
  env,
  request,
}: Context): Promise<Response> => {
  const token = env.TOURNAMENT_DIAGNOSTICS_TOKEN;
  const authorization = request.headers.get("Authorization");

  // Fail closed: production must explicitly configure an operator token.
  // The browser submits it in an Authorization header, never in the URL.
  if (!token || authorization !== `Bearer ${token}`) {
    return new Response("Not found", { status: 404 });
  }

  const spreadsheetId = env.GOOGLE_SHEETS_SPREADSHEET_ID;
  const apiKey = env.GOOGLE_SHEETS_API_KEY;

  // Do not fall back to an embedded spreadsheet id: deployment configuration is
  // the sole source of truth, and a missing value must fail safely.
  if (!spreadsheetId || !apiKey) {
    return Response.json(
      { error: "El diagnóstico del torneo no está configurado." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const [grids, players] = await Promise.all([
      fetchTournamentSheetGrids(spreadsheetId, apiKey),
      loadPlayerRegistry(env, request),
    ]);
    return Response.json(
      diagnoseTournamentSheets(grids, FEDERATION_SCORING_RULE, undefined, {
        players,
      }),
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return Response.json(
      { error: "No se pudo ejecutar el diagnóstico del torneo." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
};
