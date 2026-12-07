// One-time player import into local D1 or the preview database:
//   tsx scripts/import-players.ts <local|preview> [--allow-existing]
// See the `db:players:local` and `db:players:preview` package scripts. It
// refuses to run when `players` already has rows (see `playerImportRefusal`)
// and never targets the production database.
import { execFileSync } from "node:child_process";

import { playerImportRefusal } from "../src/db/seed.js";

const targets = {
  local: ["--local"],
  preview: ["--remote", "--config", "wrangler.preview-db.jsonc"],
} as const;

const [target, ...flags] = process.argv.slice(2);
if (target !== "local" && target !== "preview") {
  throw new Error(
    "Usage: tsx scripts/import-players.ts <local|preview> [--allow-existing]"
  );
}
const unknown = flags.filter(flag => flag !== "--allow-existing");
if (unknown.length > 0) throw new Error(`Unknown flags: ${unknown.join(" ")}`);

const wrangler = (args: string[]) =>
  execFileSync("npx", ["wrangler", "d1", "execute", "DB", ...targets[target], ...args], {
    encoding: "utf8",
    stdio: ["inherit", "pipe", "inherit"],
  });

const output = wrangler([
  "--json",
  "--command",
  "SELECT count(*) AS n FROM players",
]);
const existing = (JSON.parse(output) as { results: { n: number }[] }[])[0]
  .results[0].n;

const refusal = playerImportRefusal(
  existing,
  flags.includes("--allow-existing")
);
if (refusal) {
  process.stderr.write(`${refusal}\n`);
  process.exit(1);
}

execFileSync("npx", ["tsx", "scripts/build-player-seed.ts"], {
  stdio: "inherit",
});
process.stdout.write(wrangler(["--file", ".wrangler/seed/players.sql"]));
