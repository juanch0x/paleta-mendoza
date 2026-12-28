// Writes the clubs seed SQL from src/data/clubs.ts to .wrangler/seed/clubs.sql,
// for `wrangler d1 execute --file`. See the `db:seed:*` package scripts.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { listStaticClubs } from "../src/data/repositories/static.js";
import { buildClubSeedSql } from "../src/db/seed.js";

const outputPath = ".wrangler/seed/clubs.sql";

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, buildClubSeedSql(listStaticClubs()));
process.stdout.write(`Wrote ${outputPath}\n`);
