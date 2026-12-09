import { validateArchive } from "./archive-validation.js";
import type { FrozenTournament } from "./freeze.js";
import { listStaticCategories } from "./repositories/static.js";
import { FEDERATION_SCORING_RULE } from "../domain/parse-sets.js";

/**
 * Loads every tournament of an archive registry, in registry order, and runs
 * the player-free archive rules on each, so an incomplete archive fails.
 * `readArchive` returns `undefined` when a slug has no archive file.
 *
 * Kept apart from `archives.ts`, whose `import.meta.glob` only works inside
 * Vite, so scripts run with tsx (the tournament import) can use it.
 */
export function loadArchivesOf(
  entries: readonly { slug: string }[],
  readArchive: (slug: string) => FrozenTournament | undefined
): FrozenTournament[] {
  const categories = listStaticCategories();
  return entries.map(entry => {
    const tournament = readArchive(entry.slug);
    if (!tournament)
      throw new Error(`No se encontró el histórico ${entry.slug}.`);
    validateArchive(tournament, { categories }, FEDERATION_SCORING_RULE);
    return tournament;
  });
}
