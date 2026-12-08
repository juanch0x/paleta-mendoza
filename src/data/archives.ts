import { validateArchive } from "./archive-validation.js";
import { listStaticCategories } from "./repositories/static.js";
import type { FrozenTournament } from "./freeze.js";
import registry from "./torneos/registro.json";
import { FEDERATION_SCORING_RULE } from "../domain/parse-sets.js";

const archiveFiles = import.meta.glob<FrozenTournament>(
  ["./torneos/archivos/*.json", "./torneos/archivos/*/torneo.json"],
  { eager: true, import: "default" }
);

/**
 * Loads every tournament in the archive registry and runs the player-free
 * archive rules on each, so the build fails on an incomplete archive. The
 * player rules need D1, so `/torneo/diagnostico` runs them instead.
 */
export function loadRegisteredArchives(): FrozenTournament[] {
  const categories = listStaticCategories();
  return registry.map(entry => {
    const tournament =
      archiveFiles[`./torneos/archivos/${entry.slug}/torneo.json`] ??
      archiveFiles[`./torneos/archivos/${entry.slug}.json`];
    if (!tournament)
      throw new Error(`No se encontró el histórico ${entry.slug}.`);
    validateArchive(tournament, { categories }, FEDERATION_SCORING_RULE);
    return tournament;
  });
}
