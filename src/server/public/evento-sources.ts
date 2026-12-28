import { createD1EventoRepository } from "../../data/repositories/d1-eventos";
import type {
  EventoRecord,
  EventoSummary,
} from "../../data/repositories/types";
import type { TournamentSources } from "./tournaments";

/**
 * The public eventos (finished or in progress) from D1 (`DB` binding), read
 * on every request, as `tournamentSources` does for the federation
 * tournaments; the evento pages and `/api/eventos/<slug>.json` read them
 * through the same resolvers (issue 34). `cloudflare:workers` is imported
 * lazily: prerendering runs in Node, where it does not exist.
 */
export async function eventoSources(): Promise<
  TournamentSources<EventoRecord, EventoSummary>
> {
  const { env } = await import("cloudflare:workers");
  return {
    tournaments: createD1EventoRepository((env as { DB: D1Database }).DB),
  };
}
