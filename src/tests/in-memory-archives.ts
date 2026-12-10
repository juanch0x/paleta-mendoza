import type {
  ArchivedTournamentRepository,
  ArchiveRecord,
  PublicTournamentRepository,
} from "../data/repositories/types";

/**
 * Finished tournaments held in memory, newest first, as the public sources'
 * `archives`: the tests' stand-in for the D1 repository.
 */
export function inMemoryArchives(
  records: readonly ArchiveRecord[]
): ArchivedTournamentRepository & PublicTournamentRepository {
  return {
    async list() {
      return [...records];
    },
    async playerSlugs() {
      return [
        ...new Set(
          records.flatMap(record =>
            record.parejas.flatMap(pareja => pareja.jugadores)
          )
        ),
      ];
    },
  };
}
