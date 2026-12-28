import type { LiveTournamentPayload } from "../../data/live-tournament";
import type { LiveTournamentRepository } from "../../data/repositories/types";
import { publicCacheControl } from "./cache";

/** What the live-dot endpoint reads. */
export type LiveTournamentSources = {
  tournaments: LiveTournamentRepository;
};

const json = (body: unknown, status: number, cacheControl: string) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
    },
  });

/**
 * The answer of `/api/torneo-en-juego.json`: the federation tournament in
 * progress (its slug and name) or `null`, with the live cache policy, the
 * same as the tournament's own JSON (no shared cache, issue 28). An
 * uncached 500 with no detail when the database fails; only the error's
 * type is logged, since its message can carry SQL or binding details.
 */
export async function liveTournamentResponse(
  sources: LiveTournamentSources
): Promise<Response> {
  let payload: LiveTournamentPayload;
  try {
    payload = { tournament: (await sources.tournaments.inProgress()) ?? null };
  } catch (error) {
    // eslint-disable-next-line no-console -- server log, read in Workers Logs
    console.error(
      `Live tournament failed to load (${error instanceof Error ? error.name : "unknown error"}).`
    );
    return json({ error: "unavailable" }, 500, "no-store");
  }
  return json(payload, 200, publicCacheControl(true));
}
