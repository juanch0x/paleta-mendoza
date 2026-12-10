import {
  createD1ArchivedTournamentRepository,
  createD1CategoryRepository,
  createD1PlayerRepository,
  createD1PublicReads,
} from "../../data/repositories/d1";
import type { PublicSources } from "./pages";

/**
 * The Worker's `DB` binding. Imported lazily, as in src/middleware.ts:
 * prerendering runs in Node, where `cloudflare:workers` does not exist.
 */
async function database(): Promise<D1Database> {
  const { env } = await import("cloudflare:workers");
  return (env as { DB: D1Database }).DB;
}

/**
 * Players, categories and the finished tournaments from D1 (`DB` binding),
 * read on every request: no per-isolate memo, since a correction in D1 must
 * show without a deploy.
 */
export async function publicSources(): Promise<PublicSources> {
  const db = await database();
  return {
    players: createD1PlayerRepository(db),
    categories: createD1CategoryRepository(db),
    archives: createD1ArchivedTournamentRepository(db),
    pages: createD1PublicReads(db),
  };
}
