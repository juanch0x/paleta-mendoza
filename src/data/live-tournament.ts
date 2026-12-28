// The federation tournament being played now, as the header's live dot reads
// it from `/api/torneo-en-juego.json` (issue 28), in place of the
// `PUBLIC_TOURNAMENT_ACTIVE` env var and its redeploy.
//
// The endpoint answers 200 with `{"tournament": {"slug", "nombre"}}`, or
// `{"tournament": null}` when none is in progress, and an uncached 500
// `{"error":"unavailable"}` when the database fails. Shared by the Worker
// and the browser: no server import here.

import { withTimeout } from "./fetch-timeout";

/** The endpoint path of the tournament in progress. */
export const LIVE_TOURNAMENT_PATH = "/api/torneo-en-juego.json";

/** The tournament in progress: what the live dot links to. */
export type LiveTournament = {
  slug: string;
  nombre: string;
};

/** The endpoint body. */
export type LiveTournamentPayload = { tournament: LiveTournament | null };

/** The public page of a tournament. */
export function tournamentPagePath(slug: string): string {
  return `/torneos/${encodeURIComponent(slug)}/`;
}

const isLiveTournament = (value: unknown): value is LiveTournament =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Record<string, unknown>).slug === "string" &&
  typeof (value as Record<string, unknown>).nombre === "string";

/**
 * The tournament in an endpoint body, `null` when none is in progress, or
 * `undefined` when the body is not one the endpoint sends.
 */
export function liveTournamentOf(
  body: unknown
): LiveTournament | null | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const { tournament } = body as Record<string, unknown>;
  if (tournament === null) return null;
  return isLiveTournament(tournament)
    ? { slug: tournament.slug, nombre: tournament.nombre }
    : undefined;
}

/** What a request to the endpoint gives the header. */
export type LiveTournamentResult =
  | { kind: "ok"; tournament: LiveTournament | null }
  /** The network, the server or the body failed: keep the last answer. */
  | { kind: "failed" };

/**
 * Asks the endpoint for the tournament in progress. Never throws: a failed
 * request, one that takes over `FETCH_TIMEOUT_MS`, or an unexpected body is
 * `failed`, told apart from "none in
 * progress", so the header can keep its last answer.
 */
export async function fetchLiveTournament(
  fetcher: (url: string, init?: RequestInit) => Promise<Response> = fetch
): Promise<LiveTournamentResult> {
  try {
    const body = await withTimeout(async signal => {
      const response = await fetcher(LIVE_TOURNAMENT_PATH, { signal });
      return response.ok ? ((await response.json()) as unknown) : undefined;
    });
    const tournament = liveTournamentOf(body);
    return tournament === undefined
      ? { kind: "failed" }
      : { kind: "ok", tournament };
  } catch {
    return { kind: "failed" };
  }
}
