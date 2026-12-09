// Compares the player and statistics pages of a static build with the same
// URLs rendered on demand by a running Worker (issue 09). Every page the
// static build wrote under /jugadores and /estadisticas must answer 200 with
// the same HTML, ignoring hashed asset names. `registro.json` must list the
// same players, ignoring `alias` (not imported into D1, issue 08).
//
// The "today" values of a profile (official category and position) follow
// the build date in the static build and the request date on demand, so run
// it on the day of the static build.
//
// Usage:
//   git worktree add ../baseline origin/main && (cd ../baseline && pnpm install && pnpm build)
//   pnpm build && npx wrangler dev --port 8799   # against local D1
//   npx tsx scripts/compare-player-pages.ts ../baseline/dist/client http://127.0.0.1:8799
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const [baseDir, origin] = process.argv.slice(2);
if (!baseDir || !origin) {
  throw new Error(
    "Usage: tsx scripts/compare-player-pages.ts <static dist/client> <origin>"
  );
}

function indexFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return indexFiles(path);
    return name === "index.html" ? [path] : [];
  });
}

/** Hashed asset and scope names differ between any two builds. */
const normalize = (html: string) =>
  html
    .replace(/\/_astro\/[^"' )]+/g, "/_astro/*")
    .replace(/astro-[a-z0-9]{8}/g, "astro-*")
    // Player, statistics and tournament links and canonicals now end in a slash, as the
    // pages are served; a static build before that change wrote some
    // without it. Compare them without the trailing slash.
    .replace(/(\/(?:jugadores|estadisticas|torneos)[^"#?]*?)\/?(["#?])/g, "$1$2");

const files = [
  ...indexFiles(join(baseDir, "jugadores")),
  ...indexFiles(join(baseDir, "estadisticas")),
];
const failures: string[] = [];
for (const file of files) {
  const path = `/${relative(baseDir, file).replace(/index\.html$/, "")}`;
  const response = await fetch(new URL(path, origin), { redirect: "manual" });
  const html = await response.text();
  if (response.status !== 200) failures.push(`${path}: ${response.status}`);
  else if (normalize(html) !== normalize(readFileSync(file, "utf8")))
    failures.push(`${path}: different HTML`);
}

type RegistryPlayer = { alias?: unknown };
const withoutAlias = (players: RegistryPlayer[]) =>
  players.map(player => {
    const copy = { ...player };
    delete copy.alias;
    return copy;
  });
const registry = (await (
  await fetch(new URL("/jugadores/registro.json", origin))
).json()) as RegistryPlayer[];
const staticRegistry = JSON.parse(
  readFileSync(join(baseDir, "jugadores/registro.json"), "utf8")
) as RegistryPlayer[];
if (
  JSON.stringify(withoutAlias(registry)) !==
  JSON.stringify(withoutAlias(staticRegistry))
)
  failures.push("/jugadores/registro.json: different players");

// eslint-disable-next-line no-console -- CLI report
console.log(
  `${files.length} pages and registro.json compared, ${failures.length} different.`
);
if (failures.length) {
  // eslint-disable-next-line no-console -- CLI report
  console.error(failures.join("\n"));
  process.exitCode = 1;
}
