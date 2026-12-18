// One-time import of an evento (unofficial tournament) from a sheet
// snapshot (issue 33):
//   tsx scripts/import-unofficial-tournament.ts <local|preview> <snapshot dir> [--decisions <file>] [--write]
//   tsx scripts/import-unofficial-tournament.ts sql <snapshot dir> --players <file> [--decisions <file>] [--write]
// See the `db:eventos:*` package scripts. The snapshot dir holds
// `parejas.csv`, `partidos.csv`, `estado.csv` and `evento.json` (slug, name,
// club and categories with their scoring).
//
// Dry run by default: it prints the counts, the players it links and
// creates, and the names waiting for a decision, and writes nothing.
// `--write` writes `.wrangler/seed/<slug>.sql`; with `local` or `preview` it
// also runs it there. `sql` only writes the file: <file> is the
// `wrangler d1 execute --json` output of `SELECT slug, name FROM players` on
// the target, for the production run, which the owner does by hand (see
// .scratch/d1-migration/issues/33-import-nucleo-gye.md).
//
// A decisions file has one line per close name: `link <name> <player slug>`
// or `new <name>`. The script refuses to write while a close name is
// undecided. The SQL does nothing when the evento already exists.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

import {
  buildEventoImportSql,
  parsePlayerDecisions,
  planEventoImport,
  type EventoDetails,
  type RegistryPlayer,
} from "../src/db/unofficial-import.js";

const usage =
  "Usage: tsx scripts/import-unofficial-tournament.ts <local|preview|sql> <snapshot dir> [--players <file>] [--decisions <file>] [--write]";

const targets = {
  local: ["--local"],
  preview: ["--remote", "--config", "wrangler.preview-db.jsonc"],
} as const;

const args = process.argv.slice(2);
const [target, snapshotDir] = args;
const option = (name: string) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const write = args.includes("--write");
const playersFile = option("--players");
const decisionsFile = option("--decisions");
const known = new Set(
  [target, snapshotDir, "--write", "--players", playersFile, "--decisions", decisionsFile].filter(
    Boolean
  )
);
if (
  (target !== "local" && target !== "preview" && target !== "sql") ||
  !snapshotDir ||
  snapshotDir.startsWith("--") ||
  args.some(arg => !known.has(arg)) ||
  (target === "sql") !== (playersFile !== undefined)
) {
  throw new Error(usage);
}

const eventoSchema = z.object({
  slug: z.string(),
  name: z.string(),
  clubId: z.string(),
  categories: z.array(
    z.object({
      name: z.string(),
      scoring: z.object({ bestOf: z.number(), targets: z.array(z.number()) }),
    })
  ),
});

const read = (file: string) => readFileSync(join(snapshotDir, file), "utf8");
const event: EventoDetails = eventoSchema.parse(JSON.parse(read("evento.json")));
const snapshot = {
  parejas: read("parejas.csv"),
  partidos: read("partidos.csv"),
  estado: read("estado.csv"),
};
const decisions = decisionsFile
  ? parsePlayerDecisions(readFileSync(decisionsFile, "utf8"))
  : [];

type WranglerJson<T> = { results: T[] }[];

const wrangler = (extra: string[]) =>
  execFileSync(
    "npx",
    [
      "wrangler",
      "d1",
      "execute",
      "DB",
      ...targets[target as "local" | "preview"],
      ...extra,
    ],
    { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] }
  );
const query = <T>(sql: string) =>
  (JSON.parse(wrangler(["--json", "--command", sql])) as WranglerJson<T>)[0]
    .results;
const sqlString = (value: string) => `'${value.replaceAll("'", "''")}'`;

let registry: RegistryPlayer[];
if (target === "sql") {
  registry = (
    JSON.parse(readFileSync(playersFile!, "utf8")) as WranglerJson<RegistryPlayer>
  )[0].results;
} else {
  const existing = query<{ n: number }>(
    `SELECT count(*) AS n FROM unofficial_tournaments WHERE slug = ${sqlString(event.slug)}`
  )[0].n;
  if (existing > 0) {
    process.stdout.write(
      `The evento ${event.slug} already exists on ${target}: nothing to write.\n`
    );
    process.exit(0);
  }
  registry = query<RegistryPlayer>("SELECT slug, name FROM players");
}

const plan = planEventoImport(event, snapshot, registry, decisions);
const lines = [
  `Evento ${event.slug} (${event.name}), ${target}${write ? "" : ", dry run"}:`,
  `  ${plan.counts.categories} categories, ${plan.counts.pairs} pairs, ${plan.counts.matches} matches`,
  `  ${plan.linked.length} players linked:`,
  ...plan.linked.map(
    p => `    ${p.name} -> ${p.slug}${p.decided ? " (decided)" : ""}`
  ),
  `  ${plan.created.length} players created (no club, no category, no public profile):`,
  ...plan.created.map(
    p => `    ${p.name} (${p.slug})${p.decided ? " (decided)" : ""}`
  ),
  `  ${plan.undecided.length} names waiting for a decision:`,
  ...plan.undecided.map(
    u =>
      `    ${u.name} ~ ${u.candidates.map(c => `${c.name} (${c.slug})`).join(", ")}`
  ),
  ...plan.warnings.map(w => `  Warning: ${w}`),
  ...(plan.problems.length > 0
    ? [`  ${plan.problems.length} problems:`, ...plan.problems.map(p => `    ${p}`)]
    : []),
];
process.stdout.write(`${lines.join("\n")}\n`);

if (plan.problems.length > 0 || plan.undecided.length > 0) {
  process.stderr.write(
    "Nothing written. Fix the problems and decide the close names (--decisions) first.\n"
  );
  process.exit(1);
}
if (!write) {
  process.stdout.write("Dry run: nothing written. Add --write to write.\n");
  process.exit(0);
}

const outputPath = `.wrangler/seed/${event.slug}.sql`;
mkdirSync(".wrangler/seed", { recursive: true });
writeFileSync(
  outputPath,
  buildEventoImportSql(event, snapshot, registry, decisions)
);
process.stdout.write(`Wrote ${outputPath}.\n`);

if (target !== "sql") {
  process.stdout.write(wrangler(["--file", outputPath]));
  const slug = sqlString(event.slug);
  const [counts] = query<Record<string, number>>(
    `SELECT (SELECT count(*) FROM unofficial_tournaments WHERE slug = ${slug} AND status = 'finished') AS eventos, ` +
      `(SELECT count(*) FROM unofficial_categories c JOIN unofficial_tournaments t ON t.id = c.tournament_id WHERE t.slug = ${slug}) AS categories, ` +
      `(SELECT count(*) FROM unofficial_pairs p JOIN unofficial_tournaments t ON t.id = p.tournament_id WHERE t.slug = ${slug}) AS pairs, ` +
      `(SELECT count(*) FROM unofficial_matches m JOIN unofficial_tournaments t ON t.id = m.tournament_id WHERE t.slug = ${slug}) AS matches, ` +
      `(SELECT count(*) FROM unofficial_matches m JOIN unofficial_tournaments t ON t.id = m.tournament_id WHERE t.slug = ${slug} AND m.sets IS NOT NULL) AS with_sets`
  );
  process.stdout.write(`Loaded on ${target}: ${JSON.stringify(counts)}\n`);
}
