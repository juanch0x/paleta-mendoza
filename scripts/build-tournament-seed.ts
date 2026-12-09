// Writes the archived tournaments import SQL to .wrangler/seed/tournaments.sql,
// for `wrangler d1 execute --file`:
//   tsx scripts/build-tournament-seed.ts --players <file>
// <file> is the `wrangler d1 execute --json` output of
// `SELECT slug FROM players` on the target database, so the import fails
// before it runs when an archived pair names a player that database lacks.
// See the `db:tournaments:*` package scripts and `scripts/import-tournaments.ts`.
// Fails, naming the tournament, on an unknown category, stage or player, a
// label side, or a tournament that fails the finish checks.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { loadArchivesOf } from "../src/data/archive-loader.js";
import type { FrozenTournament } from "../src/data/freeze.js";
import { listStaticCategories } from "../src/data/repositories/static.js";
import { buildTournamentSeedSql } from "../src/db/seed.js";

const outputPath = ".wrangler/seed/tournaments.sql";

const args = process.argv.slice(2);
const playersIndex = args.indexOf("--players");
const playersFile = playersIndex >= 0 ? args[playersIndex + 1] : undefined;
if (!playersFile || args.length !== 2) {
  throw new Error(
    "Usage: tsx scripts/build-tournament-seed.ts --players <wrangler --json output of SELECT slug FROM players>"
  );
}

const playerSlugs = (
  JSON.parse(readFileSync(playersFile, "utf8")) as {
    results: { slug: string }[];
  }[]
)[0].results.map(row => row.slug);

// The same registry, files and player-free archive rules as
// `loadRegisteredArchives`, read without Vite.
// Keep these paths in step with the `import.meta.glob` patterns in src/data/archives.ts (Vite needs literals there, so they cannot be shared).
const archivesDirectory = "src/data/torneos/archivos";
const registry = JSON.parse(
  readFileSync("src/data/torneos/registro.json", "utf8")
) as { slug: string }[];
const archives = loadArchivesOf(registry, slug => {
  const file = [
    `${archivesDirectory}/${slug}/torneo.json`,
    `${archivesDirectory}/${slug}.json`,
  ].find(candidate => existsSync(candidate));
  return file
    ? (JSON.parse(readFileSync(file, "utf8")) as FrozenTournament)
    : undefined;
});
const sql = buildTournamentSeedSql(
  archives,
  listStaticCategories(),
  playerSlugs
);

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, sql);
process.stdout.write(
  `Wrote ${outputPath}: ${archives.length} tournaments, ` +
    `${archives.reduce((n, t) => n + t.parejas.length, 0)} pairs, ` +
    `${archives.reduce((n, t) => n + t.partidos.length, 0)} matches.\n`
);
