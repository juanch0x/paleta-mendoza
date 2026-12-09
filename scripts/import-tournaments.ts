// One-time import of the archived tournaments into local D1 or the preview
// database:
//   tsx scripts/import-tournaments.ts <local|preview>
// See the `db:tournaments:local` and `db:tournaments:preview` package
// scripts. It refuses to run when `tournaments` already has rows (see
// `tournamentImportRefusal`), reads the target's player slugs so the SQL
// fails early on a missing player, and never targets the production
// database: the owner runs that import by hand (see
// .scratch/d1-migration/issues/14-import-archived-tournaments.md).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

import { tournamentImportRefusal } from "../src/db/seed.js";

const targets = {
  local: ["--local"],
  preview: ["--remote", "--config", "wrangler.preview-db.jsonc"],
} as const;

const [target, ...rest] = process.argv.slice(2);
if ((target !== "local" && target !== "preview") || rest.length > 0) {
  throw new Error("Usage: tsx scripts/import-tournaments.ts <local|preview>");
}

const wrangler = (args: string[]) =>
  execFileSync(
    "npx",
    ["wrangler", "d1", "execute", "DB", ...targets[target], ...args],
    { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] }
  );

const query = (sql: string) => wrangler(["--json", "--command", sql]);

const existing = (
  JSON.parse(query("SELECT count(*) AS n FROM tournaments")) as {
    results: { n: number }[];
  }[]
)[0].results[0].n;

const refusal = tournamentImportRefusal(existing);
if (refusal) {
  process.stderr.write(`${refusal}\n`);
  process.exit(1);
}

const playersFile = `.wrangler/seed/players-${target}.json`;
mkdirSync(".wrangler/seed", { recursive: true });
writeFileSync(playersFile, query("SELECT slug FROM players"));

execFileSync(
  "npx",
  ["tsx", "scripts/build-tournament-seed.ts", "--players", playersFile],
  { stdio: "inherit" }
);
process.stdout.write(wrangler(["--file", ".wrangler/seed/tournaments.sql"]));
