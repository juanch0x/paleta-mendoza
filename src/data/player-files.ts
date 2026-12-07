import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Player } from "../domain/player.js";
import { playerSchema } from "./player-schema.js";

/** Where the per-player JSON registry lives, relative to the repo root. */
export const PLAYERS_DIRECTORY = "src/data/jugadores";

/** The registry file of a player id, such as `src/data/jugadores/ana.json`. */
export function playerFile(id: string): string {
  return `${PLAYERS_DIRECTORY}/${id}.json`;
}

/**
 * Reads every player JSON file with Node's `fs`, for scripts and tests that
 * run outside Astro (the site reads the same files through the `jugadores`
 * content collection). Each file must pass `playerSchema` and be named after
 * its id; an error names the file. Returned in file name order.
 */
export function readPlayerFiles(directory = PLAYERS_DIRECTORY): Player[] {
  return readdirSync(directory)
    .filter(file => file.endsWith(".json"))
    .sort()
    .map(file => {
      const relative = `${directory}/${file}`;
      const parsed = playerSchema.safeParse(
        JSON.parse(readFileSync(path.resolve(directory, file), "utf8"))
      );
      if (!parsed.success) {
        throw new Error(`${relative}: ${parsed.error.message}`);
      }
      if (`${parsed.data.id}.json` !== file) {
        throw new Error(
          `${relative}: the file name does not match its id "${parsed.data.id}".`
        );
      }
      return parsed.data;
    });
}
