import {
  findArchivePlayerProblems,
  type ArchivePlayerContext,
  type ArchiveToValidate,
} from "../../data/archive-validation";
import type { PublicSources } from "./pages";

/** The player-rule problems of one archived tournament. */
export type ArchivePlayerProblems = {
  slug: string;
  nombre: string;
  problems: string[];
};

/**
 * Runs the archive player rules (known players, official category histories,
 * not below the official category) on every archive. The build cannot run
 * them: prerendered pages have no D1. Lists only the tournaments with
 * problems, in archive order.
 */
export function findArchivesPlayerProblems(
  archives: readonly ArchiveToValidate[],
  context: ArchivePlayerContext
): ArchivePlayerProblems[] {
  return archives.flatMap(tournament => {
    const problems = findArchivePlayerProblems(tournament, context);
    return problems.length === 0
      ? []
      : [{ slug: tournament.slug, nombre: tournament.nombre, problems }];
  });
}

/**
 * `findArchivesPlayerProblems` over the players, archives and categories the
 * sources read (D1 on the Worker, in-memory repositories in tests).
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
