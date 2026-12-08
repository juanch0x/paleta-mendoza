import {
  createD1CategoryRepository,
  createD1PlayerRepository,
} from "../../data/repositories/d1";
import { jsonArchivedTournamentRepository } from "../../data/repositories/json";
import type {
  ArchivedTournamentRepository,
  ArchiveRecord,
} from "../../data/repositories/types";
import type { PublicSources } from "./pages";

/**
 * The bundled archives never change while a Worker isolate lives, so they are
 * loaded (and validated) once per isolate instead of on every request.
 */
let archives: Promise<ArchiveRecord[]> | undefined;
const memoizedArchives: ArchivedTournamentRepository = {
  list() {
    archives ??= jsonArchivedTournamentRepository.list().catch(error => {
      archives = undefined;
      throw error;
    });
    return archives;
  },
};

/**
 * The Worker's `DB` binding. Imported lazily, as in src/middleware.ts:
 * prerendering runs in Node, where `cloudflare:workers` does not exist.
 */
async function database(): Promise<D1Database> {
  const { env } = await import("cloudflare:workers");
  return (env as { DB: D1Database }).DB;
}

/** Players and categories from D1 (`DB` binding), archives from the bundle. */
export async function publicSources(): Promise<PublicSources> {
  const db = await database();
  return {
    players: createD1PlayerRepository(db),
    categories: createD1CategoryRepository(db),
    archives: memoizedArchives,
  };
}
