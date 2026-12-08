import { loadRegisteredArchives } from "../archives.js";
import type { ArchivedTournamentRepository, ArchiveRecord } from "./types.js";

/**
 * Archived tournaments listed in `torneos/registro.json`, in registry order,
 * each one checked by the player-free archive rules.
 */
export const jsonArchivedTournamentRepository: ArchivedTournamentRepository = {
  async list() {
    return loadRegisteredArchives() as unknown as ArchiveRecord[];
  },
};
