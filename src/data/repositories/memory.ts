import { annualTableEntries } from "../../domain/annual-table.js";
import { tournamentDate } from "../../domain/archived-tournament.js";
import { categorySlug } from "../../domain/categories.js";
import { buildPeriodViews } from "../../domain/period-filters.js";
import type { Player } from "../../domain/player.js";
import { playerPairRecords } from "../../domain/player-record.js";
import { publicPlayersAmong } from "../../domain/public-profile.js";
import type {
  ArchivedTournamentRepository,
  ArchiveRecord,
  Category,
  PublicPageReads,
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

/** The tournaments with these slugs, in the order given. */
const recordsWith = (
  records: readonly ArchiveRecord[],
  slugs: readonly string[]
) => slugs.flatMap(slug => records.filter(r => r.slug === slug));

/** The outlines of the tournaments `playerSlug` played, with their own pairs. */
const outlinesPlayedBy = (
  records: readonly ArchiveRecord[],
  playerSlug: string
) =>
  records.flatMap(record => {
    const own = record.parejas.filter(pareja =>
      pareja.jugadores.includes(playerSlug)
    );
    return own.length ? [outlineOf(record, own)] : [];
  });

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
      return outlinesPlayedBy(records, playerSlug);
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
      return recordsWith(records, slugs);
    },
  };
}

/**
 * The public page reads over data held in memory: the reference every
 * adapter is tested against (contract tests), computed with the domain.
 * `records` are the finished tournaments, newest first; `players` and
 * `categories` are in their repositories' order.
 */
export function createInMemoryPublicReads({
  records,
  players,
  categories,
}: {
  records: readonly ArchiveRecord[];
  players: readonly Player[];
  categories: readonly Category[];
}): PublicPageReads {
  const outlines = () => records.map(record => outlineOf(record, []));
  const annualFigures = (slugs: readonly string[], categoria: string) =>
    annualTableEntries(players, recordsWith(records, slugs)).filter(
      entry => entry.categoria === categoria
    );

  return {
    async statistics({ categoria: slug, periodo }) {
      // The reference resolves the request exactly as the page does.
      const categoria =
        slug === undefined
          ? categories[0]?.name
          : categories.find(c => categorySlug(c.name) === slug)?.name;
      const view = buildPeriodViews(outlines()).find(v => v.path === periodo);
      const slugs = view?.torneos.map(torneo => torneo.slug) ?? [];
      return {
        outlines: outlines(),
        categories: [...categories],
        guess: {
          categoria,
          slugs,
          filas: categoria === undefined ? [] : annualFigures(slugs, categoria),
        },
      };
    },
    async annualFigures(slugs, categoria) {
      return annualFigures(slugs, categoria);
    },
    async profile(playerSlug) {
      return {
        player: players.find(player => player.id === playerSlug),
        played: outlinesPlayedBy(records, playerSlug).map(outline => ({
          ...outline,
          parejas: [],
        })),
        categories: [...categories],
        records: playerPairRecords(playerSlug, records),
      };
    },
    async sitemap() {
      const played = records.flatMap(record =>
        [...new Set(record.parejas.flatMap(pareja => pareja.jugadores))].map(
          (player): [string, string] => [player, record.slug]
        )
      );
      return {
        players: publicPlayersAmong(
          players,
          new Set(played.map(([player]) => player))
        ).map(player => player.id),
        outlines: outlines(),
        played,
        categories: [...categories],
      };
    },
  };
}
