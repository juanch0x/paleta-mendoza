import type { PlayerRepository } from "../data/repositories/types";
import {
  diagnoseTournamentSheets,
  fetchTournamentSheetGrids,
  type GoogleSheetsFetch,
} from "../data/tournament-diagnostics";
import { FEDERATION_SCORING_RULE } from "../domain/parse-sets";
import type { Player } from "../domain/player";

/** The subset of the Worker environment this endpoint reads. */
export type TournamentDiagnosticsEnv = {
  GOOGLE_SHEETS_API_KEY?: string;
  GOOGLE_SHEETS_SPREADSHEET_ID?: string;
  TOURNAMENT_DIAGNOSTICS_TOKEN?: string;
};

type Context = {
  env: TournamentDiagnosticsEnv;
  request: Request;
  /** The whole player registry (D1 in the Worker) for the name checks. */
  players: PlayerRepository;
  /** Google Sheets client; tests pass a fake one. */
  fetcher?: GoogleSheetsFetch;
};

/**
 * Name checks are non-blocking warnings, so a registry that fails to load
 * only skips them.
 */
const loadPlayerRegistry = async (
  players: PlayerRepository
): Promise<Player[] | undefined> => {
  try {
    return await players.list();
  } catch {
    return undefined;
  }
};

export const handleTournamentDiagnostics = async ({
  env,
  request,
  players,
  fetcher,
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
    const [grids, registry] = await Promise.all([
      fetchTournamentSheetGrids(spreadsheetId, apiKey, fetcher),
      loadPlayerRegistry(players),
    ]);
    return Response.json(
      diagnoseTournamentSheets(grids, FEDERATION_SCORING_RULE, undefined, {
        players: registry,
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
