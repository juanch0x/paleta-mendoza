import type {
  ArchiveRecord,
  EventoRecord,
} from "../../data/repositories/types";
import { tournamentDataOf } from "../../data/tournament-data";
import { publicCacheControl } from "./cache";
import { resolveTournamentData, type TournamentSources } from "./tournaments";

const json = (body: unknown, status: number, cacheControl: string) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
    },
  });

/**
 * The answer of `/api/torneos/<slug>.json`: the pairs and matches of a
 * finished tournament or of the one in progress, with the public cache
 * policy (the shorter, live one while in progress); also of
 * `/api/eventos/<slug>.json` (issue 34), whose body adds the evento's
 * categories; a 404 for an unknown slug or a draft; an uncached 500 with no detail when D1
 * fails.
 */
export async function tournamentDataResponse(
  sources: TournamentSources<ArchiveRecord | EventoRecord>,
  slug: string | undefined
): Promise<Response> {
  const data = await resolveTournamentData(sources, slug);
  if (data.kind === "not-found")
    return json({ error: "not-found" }, 404, "no-store");
  if (data.kind === "unavailable")
    return json({ error: "unavailable" }, 500, "no-store");
  return json(
    tournamentDataOf(data.tournament),
    200,
    publicCacheControl(data.tournament.inProgress)
  );
}
