// Writes the player import SQL from the JSON registry (src/data/jugadores) to
// .wrangler/seed/players.sql, for `wrangler d1 execute --file`. See the
// `db:players:*` package scripts. Fails when a category has no row in
// `categories` or when an archived pair references a player missing from the
// registry.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { readPlayerFiles } from "../src/data/player-files.js";
import { listStaticCategories } from "../src/data/repositories/static.js";
import {
  assertArchivedPlayersInRegistry,
  buildPlayerSeedSql,
  type ArchivedPairs,
} from "../src/db/seed.js";

const outputPath = ".wrangler/seed/players.sql";
const archivesDirectory = "src/data/torneos/archivos";

function readArchive(slug: string): ArchivedPairs {
  const candidates = [
    `${archivesDirectory}/${slug}/torneo.json`,
    `${archivesDirectory}/${slug}.json`,
  ];
  const file = candidates.find(candidate => existsSync(candidate));
  if (!file) throw new Error(`No archive file for ${slug}.`);
  return JSON.parse(readFileSync(file, "utf8")) as ArchivedPairs;
}

const players = readPlayerFiles();
const registry = JSON.parse(
  readFileSync("src/data/torneos/registro.json", "utf8")
) as { slug: string }[];
assertArchivedPlayersInRegistry(
  players,
  registry.map(entry => readArchive(entry.slug))
);

const sql = buildPlayerSeedSql(players, listStaticCategories());

// Aliases only served the Sheets name matching, which is being retired; the
// D1 schema has no alias column (owner decision, 2026-12-04).
for (const player of players) {
  if (player.alias?.length) {
    process.stdout.write(
      `Not imported: aliases of ${player.id}: ${player.alias.map(alias => `"${alias}"`).join(", ")}\n`
    );
  }
}

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, sql);
process.stdout.write(
  `Wrote ${outputPath}: ${players.length} players, ` +
    `${players.reduce((n, p) => n + (p.categorias?.length ?? 0), 0)} category rows, ` +
    `${players.reduce((n, p) => n + (p.posiciones?.length ?? 0), 0)} position rows.\n`
);
