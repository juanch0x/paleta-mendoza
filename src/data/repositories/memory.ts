import { annualTableEntries } from "../../domain/annual-table.js";
import { tournamentDate } from "../../domain/archived-tournament.js";
import { categorySlug } from "../../domain/categories.js";
import { buildPeriodViews } from "../../domain/period-filters.js";
import type { Player } from "../../domain/player.js";
import { playerPairRecords } from "../../domain/player-record.js";
import { publicPlayersAmong } from "../../domain/public-profile.js";
import type {
  ArchiveRecord,
  Category,
  PublicPageReads,
  TournamentOutline,
} from "./types.js";

/** The outline of `record`: its name, edition and first match date. */
const outlineOf = (record: ArchiveRecord): TournamentOutline => {
  const fecha = tournamentDate(record);
  return {
    slug: record.slug,
    nombre: record.nombre,
    edition: record.edition,
    partidos: fecha ? [{ fecha }] : [],
  };
};

/** The tournaments with these slugs, in the order given. */
const recordsWith = (
  records: readonly ArchiveRecord[],
  slugs: readonly string[]
) => slugs.flatMap(slug => records.filter(r => r.slug === slug));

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
  const outlines = () => records.map(outlineOf);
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
        played: records
          .filter(record =>
            record.parejas.some(pareja => pareja.jugadores.includes(playerSlug))
          )
          .map(outlineOf),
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
