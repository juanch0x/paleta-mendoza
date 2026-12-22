import type { ClubId } from "../clubs.js";
import { annualTableEntries } from "../../domain/annual-table.js";
import {
  editionOf,
  tournamentDate,
  tournamentDisplayDate,
  tournamentScope,
  type ArchivedPareja,
} from "../../domain/archived-tournament.js";
import { categorySlug } from "../../domain/categories.js";
import { buildPeriodViews } from "../../domain/period-filters.js";
import type { Player } from "../../domain/player.js";
import { playerPairRecords } from "../../domain/player-record.js";
import { publicPlayersAmong } from "../../domain/public-profile.js";
import { NO_LIVE_STATUS, type LiveStatus } from "../../domain/live-status.js";
import { isListedEvento, isPublicEvento } from "../../domain/evento-listing.js";
import { resultUnderScoring } from "../../domain/resolver.js";
import type { TournamentStatus } from "../../domain/tournament-admin.js";
import {
  scoringRuleOf,
  type TournamentScoring,
} from "../../domain/tournament-scoring.js";
import type { PartidoResuelto } from "../../domain/types.js";
import type {
  ArchiveRecord,
  Category,
  EventoRecord,
  EventoSummary,
  PublicPageReads,
  PublishedEventoRepository,
  TournamentOutline,
  TournamentSummary,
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

/**
 * An evento as stored, in memory: its club, status, categories in display
 * order with their scoring, pairs, and matches with their stored results.
 */
export type StoredEvento = {
  slug: string;
  nombre: string;
  club: { id: ClubId; name: string; logoPath: string };
  status: TournamentStatus;
  /**
   * Whether `/eventos` lists it (issue 44); absent means listed, as the
   * column's default for the rows that predate it.
   */
  listed?: boolean;
  liveStatus?: LiveStatus;
  categorias: readonly { nombre: string; scoring: TournamentScoring }[];
  parejas: readonly ArchivedPareja[];
  partidos: readonly PartidoResuelto[];
};

/**
 * The public eventos over data held in memory: the reference the D1 adapter
 * is tested against (contract tests). Drafts are never returned; each
 * match's stored result is read under its category's scoring.
 */
export function createInMemoryEventoRepository(
  eventos: readonly StoredEvento[]
): PublishedEventoRepository {
  // The same rule as the D1 adapter: never a draft; listed for the list.
  const listedOf = (evento: StoredEvento) => evento.listed ?? true;
  const published = () => eventos.filter(isPublicEvento);
  const listed = () =>
    eventos.filter(evento =>
      isListedEvento({ status: evento.status, listed: listedOf(evento) })
    );
  const summaryOf = (evento: StoredEvento): TournamentSummary => ({
    slug: evento.slug,
    nombre: evento.nombre,
    fecha: tournamentDisplayDate(evento),
    edition: editionOf(evento.nombre),
    hostClubName: evento.club.name,
    clubId: evento.club.id,
    clubLogo: evento.club.logoPath,
    inProgress: evento.status === "in_progress",
  });
  const recordOf = (evento: StoredEvento): EventoRecord => {
    const ruleOf = new Map(
      evento.categorias.map(c => [c.nombre, scoringRuleOf(c.scoring)])
    );
    const partidos = evento.partidos.map(partido => {
      const rule = ruleOf.get(partido.categoria);
      if (!rule) return { ...partido };
      const { sets, resultadoInvalido } = resultUnderScoring(
        partido.sets,
        rule,
        { partialIsPending: evento.status === "in_progress" }
      );
      return {
        ...partido,
        sets,
        ...(resultadoInvalido && { resultadoInvalido }),
      };
    });
    return {
      slug: evento.slug,
      nombre: evento.nombre,
      fecha: tournamentDisplayDate({ partidos }),
      edition: editionOf(evento.nombre),
      hostClubName: evento.club.name,
      clubId: evento.club.id,
      clubLogo: evento.club.logoPath,
      alcance: tournamentScope({ partidos }),
      parejas: evento.parejas.map(pareja => ({ ...pareja })),
      partidos,
      categorias: evento.categorias.map(c => ({
        nombre: c.nombre,
        puntuacion: scoringRuleOf(c.scoring),
      })),
      listed: listedOf(evento),
      ...(evento.status === "in_progress" && {
        inProgress: true,
        liveStatus: evento.liveStatus ?? { ...NO_LIVE_STATUS },
      }),
    };
  };

  return {
    async summaries() {
      return listed()
        .map(evento => ({
          summary: summaryOf(evento),
          date: tournamentDate(evento),
        }))
        .sort(
          (a, b) =>
            Number(b.summary.inProgress) - Number(a.summary.inProgress) ||
            (b.date ?? "").localeCompare(a.date ?? "") ||
            a.summary.slug.localeCompare(b.summary.slug)
        )
        .map(({ summary }) => summary);
    },
    async summary(slug): Promise<EventoSummary | undefined> {
      const evento = published().find(e => e.slug === slug);
      return evento && { ...summaryOf(evento), listed: listedOf(evento) };
    },
    async get(slug) {
      const evento = published().find(e => e.slug === slug);
      return evento && recordOf(evento);
    },
  };
}
