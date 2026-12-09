import type { ActiveTournament } from "./active-tournament.js";
import type { ArchiveRecord } from "./repositories/types.js";

// The tournament data the `ActiveTournament` island renders, served by
// `/api/torneos/<slug>.json` and fetched by the browser. A finished
// tournament today; the live tournament (phase 4) can poll the same shape.

/** The endpoint path of a tournament's data. */
export function tournamentDataPath(slug: string): string {
  return `/api/torneos/${encodeURIComponent(slug)}.json`;
}

/** The endpoint body of a tournament: its pairs and resolved matches. */
export function tournamentDataOf(
  tournament: Pick<ArchiveRecord, "parejas" | "partidos">
): ActiveTournament {
  return {
    parejas: [...tournament.parejas],
    partidos: [...tournament.partidos],
  };
}

type Fetcher = (url: string) => Promise<Response>;

/**
 * Fetches a tournament's data. Throws when the answer is not a 200 with
 * `parejas` and `partidos` arrays, so the caller can offer a retry.
 */
export async function fetchTournamentData(
  url: string,
  fetcher: Fetcher = fetch
): Promise<ActiveTournament> {
  const response = await fetcher(url);
  if (!response.ok)
    throw new Error(`Tournament data answered ${response.status}.`);
  const body: unknown = await response.json();
  if (
    typeof body !== "object" ||
    body === null ||
    !Array.isArray((body as ActiveTournament).parejas) ||
    !Array.isArray((body as ActiveTournament).partidos)
  )
    throw new Error("Tournament data has an unexpected shape.");
  return body as ActiveTournament;
}
