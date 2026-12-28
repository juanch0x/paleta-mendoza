import { createD1ArchivedTournamentRepository } from "../../data/repositories/d1";
import type { LiveTournamentSources } from "./live-tournament-api";
import type { TournamentSources } from "./tournaments";

/**
 * The public tournaments (finished or in progress) and the one in progress
 * for the live dot, from D1 (`DB` binding), read on every request: no
 * per-isolate memo, since a correction in D1 must show without a deploy.
 * `cloudflare:workers` is imported lazily, as in `./sources`: prerendering
 * runs in Node, where it does not exist.
 */
export async function tournamentSources(): Promise<
  TournamentSources & LiveTournamentSources
> {
  const { env } = await import("cloudflare:workers");
  return {
    tournaments: createD1ArchivedTournamentRepository(
      (env as { DB: D1Database }).DB
    ),
  };
}
