import { findArchivePlayerProblems } from "../../data/archive-validation";
import type { PublicSources } from "./pages";

/** The player-rule problems of one archived tournament. */
export type ArchivePlayerProblems = {
  slug: string;
  nombre: string;
  problems: string[];
};

/**
 * Runs the archive player rules (known players, official category histories,
 * not below the official category) against the registry players, for
 * `/torneo/diagnostico`. The build cannot run them: prerendered pages have no
 * D1. Lists only the tournaments with problems, in archive order.
 */
export async function listArchivePlayerProblems(
  sources: PublicSources
): Promise<ArchivePlayerProblems[]> {
  const [players, archives, categories] = await Promise.all([
    sources.players.list(),
    sources.archives.list(),
    sources.categories.list(),
  ]);
  return archives.flatMap(tournament => {
    const problems = findArchivePlayerProblems(tournament, {
      players,
      categories,
    });
    return problems.length === 0
      ? []
      : [{ slug: tournament.slug, nombre: tournament.nombre, problems }];
  });
}
