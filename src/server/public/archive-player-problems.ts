import { tournamentDate } from "../../domain/archived-tournament";
import { isLowerCategory, type OrderedCategory } from "../../domain/categories";
import type { Player } from "../../domain/player";
import { categoryOn } from "../../domain/player-official";
import type { PublicSources } from "./pages";

/** The parts of a finished tournament the player diagnostic reads. */
export type TournamentToCheck = {
  slug: string;
  nombre: string;
  parejas: readonly {
    id: string;
    categoria: string;
    jugadores: readonly string[];
  }[];
  /** ISO match dates; the earliest one is the tournament date. */
  partidos: readonly { fecha?: string }[];
};

/** What the diagnostic checks the pairs against. */
export type PlayerCheckContext = {
  /** The official categories, which give the order of the categories. */
  categories: readonly OrderedCategory[];
  players: readonly Pick<Player, "id" | "categorias">[];
};

/** The player problems of one finished tournament. */
export type ArchivePlayerProblems = {
  slug: string;
  nombre: string;
  problems: string[];
};

/**
 * One problem per player who plays in a pair below their official category
 * on the tournament date (its first match date). A diagnostic, not a
 * constraint: the database cannot express it, because it depends on the
 * category history on that date. The other archive rules became constraints
 * (known players, official categories) or the finish checks
 * (`src/domain/tournament-finish.ts`).
 */
export function playersNotBelowOfficialCategory(
  tournament: TournamentToCheck,
  context: PlayerCheckContext
): string[] {
  const fecha = tournamentDate(tournament);
  if (!fecha) return [];
  const byId = new Map(context.players.map(player => [player.id, player]));
  return tournament.parejas.flatMap(pareja =>
    pareja.jugadores.flatMap(id => {
      const player = byId.get(id);
      const official = player && categoryOn(player, fecha)?.categoria;
      if (
        !official ||
        !isLowerCategory(pareja.categoria, official, context.categories)
      )
        return [];
      return [
        `la pareja ${pareja.id} tiene a ${id} jugando en ${pareja.categoria}, por debajo de su categoría oficial ${official} al ${fecha}.`,
      ];
    })
  );
}

/**
 * Runs `playersNotBelowOfficialCategory` on every finished tournament. Lists
 * only the tournaments with problems, in the order given.
 */
export function findArchivesPlayerProblems(
  tournaments: readonly TournamentToCheck[],
  context: PlayerCheckContext
): ArchivePlayerProblems[] {
  return tournaments.flatMap(tournament => {
    const problems = playersNotBelowOfficialCategory(tournament, context);
    return problems.length === 0
      ? []
      : [{ slug: tournament.slug, nombre: tournament.nombre, problems }];
  });
}

/**
 * `findArchivesPlayerProblems` over the players, finished tournaments and
 * categories the sources read (D1 on the Worker, in-memory repositories in
 * tests).
 */
export async function listArchivePlayerProblems(
  sources: PublicSources
): Promise<ArchivePlayerProblems[]> {
  const [players, archives, categories] = await Promise.all([
    sources.players.list(),
    sources.archives.list(),
    sources.categories.list(),
  ]);
  return findArchivesPlayerProblems(archives, { players, categories });
}
