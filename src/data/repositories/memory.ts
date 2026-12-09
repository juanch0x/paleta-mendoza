import { tournamentDate } from "../../domain/archived-tournament.js";
import type {
  ArchivedTournamentRepository,
  ArchiveRecord,
  PublicTournamentRepository,
  TournamentOutline,
} from "./types.js";

/** The outline of `record`, listing the given pairs' players. */
export function outlineOf(
  record: ArchiveRecord,
  parejas: readonly { jugadores: readonly string[] }[]
): TournamentOutline {
  const fecha = tournamentDate(record);
  return {
    slug: record.slug,
    nombre: record.nombre,
    edition: record.edition,
    partidos: fecha ? [{ fecha }] : [],
    parejas: parejas.map(({ jugadores: [a, b] }) => ({ jugadores: [a, b] })),
  };
}

/**
 * Finished tournaments held in memory, already newest first: the reference
 * the D1 repository is tested against, and the tests' stand-in for it.
 */
export function createInMemoryTournamentRepository(
  records: readonly ArchiveRecord[]
): ArchivedTournamentRepository & PublicTournamentRepository {
  return {
    async list() {
      return [...records];
    },
    async outlines({ withPlayers = false } = {}) {
      return records.map(record =>
        outlineOf(record, withPlayers ? record.parejas : [])
      );
    },
    async outlinesOf(playerSlug) {
      return records.flatMap(record => {
        const own = record.parejas.filter(pareja =>
          pareja.jugadores.includes(playerSlug)
        );
        return own.length ? [outlineOf(record, own)] : [];
      });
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
    async records(slugs) {
      return slugs.flatMap(slug => records.filter(r => r.slug === slug));
    },
  };
}
