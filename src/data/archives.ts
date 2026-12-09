import { loadArchivesOf } from "./archive-loader.js";
import type { FrozenTournament } from "./freeze.js";
import registry from "./torneos/registro.json";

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
  return loadArchivesOf(
    registry,
    slug =>
      archiveFiles[`./torneos/archivos/${slug}/torneo.json`] ??
      archiveFiles[`./torneos/archivos/${slug}.json`]
  );
}
