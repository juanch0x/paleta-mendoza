// Compares the tournament pages of a static build with the same URLs
// rendered on demand from D1 by a running Worker (issue 15). Every page the
// static build wrote under /torneos must answer 200 with the same HTML,
// ignoring hashed asset and island ids, except where D1 derives data
// differently from the archive JSON:
//
// - pair ids: the archive id (`1A-1`) becomes the D1 integer id. Pairs are
//   matched by tournament, category and players, and the D1 id is replaced
//   by the archive id before comparing;
// - pair names: the registry spelling replaces the Sheet text, only for the
//   pairs listed in EXPECTED_PAIR_NAME_CHANGES (issue 14). Any other
//   difference, a new name change included, fails.
//
// Usage:
//   git worktree add ../baseline <commit before issue 15> && (cd ../baseline && pnpm install && pnpm build)
//   pnpm build && npx wrangler dev --port 8799   # against local D1
//   npx tsx scripts/compare-tournament-pages.ts ../baseline/dist/client http://127.0.0.1:8799
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { EXPECTED_PAIR_NAME_CHANGES } from "../src/data/repositories/expected-pair-name-changes";

const [baseDir, origin] = process.argv.slice(2);
if (!baseDir || !origin) {
  throw new Error(
    "Usage: tsx scripts/compare-tournament-pages.ts <static dist/client> <origin>"
  );
}

function indexFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return indexFiles(path);
    return name === "index.html" ? [path] : [];
  });
}

/** Hashed asset, scope and island ids differ between any two builds. */
const normalize = (html: string) =>
  html
    .replace(/\/_astro\/[^"' )]+/g, "/_astro/*")
    .replace(/astro-[a-z0-9]{8}/g, "astro-*")
    .replace(/ uid="[^"]*"/g, ' uid="*"')
    // Tournament links now end in a slash, as the pages are served; the
    // static build wrote some without it.
    .replace(/(\/torneos[^"#?]*?)\/?(["#?])/g, "$1$2");

const unescapeAttribute = (value: string) =>
  value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** An Astro island prop as plain data: `[0, value]` or `[1, array]`. */
function revive(serialized: unknown): unknown {
  if (!Array.isArray(serialized) || typeof serialized[0] !== "number")
    throw new Error(`Unexpected island prop: ${JSON.stringify(serialized)}`);
  const [type, value] = serialized as [number, unknown];
  if (type === 1) return (value as unknown[]).map(revive);
  if (type !== 0) throw new Error(`Unsupported island prop type ${type}`);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, revive(item)])
  );
}

/** The page without island props, and each island's props as data. */
function split(html: string): { markup: string; props: unknown[] } {
  const props: unknown[] = [];
  const markup = html.replace(/ props="([^"]*)"/g, (_, raw: string) => {
    const parsed = JSON.parse(unescapeAttribute(raw)) as Record<
      string,
      unknown
    >;
    props.push(
      Object.fromEntries(
        Object.entries(parsed).map(([key, item]) => [key, revive(item)])
      )
    );
    return ' props="*"';
  });
  return { markup, props };
}

type Pair = {
  id: string;
  categoria: string;
  nombre: string;
  jugadores?: string[];
};
type TournamentProps = {
  initialTournament?: {
    parejas: Pair[];
    partidos: { a: { pareja?: Pair }; b: { pareja?: Pair } }[];
  };
};

const pairKey = (pair: Pair) =>
  `${pair.categoria}|${[...(pair.jugadores ?? [])].sort().join("|")}`;

let namesSeen = 0;

/**
 * The on-demand props with the archive pair ids and, for the listed pairs,
 * the archive pair names, so they can be compared with the static props.
 */
function asArchive(
  slug: string,
  onDemand: TournamentProps,
  archive: TournamentProps
): TournamentProps {
  const tournament = onDemand.initialTournament;
  if (!tournament || !archive.initialTournament) return onDemand;
  const archiveIds = new Map(
    archive.initialTournament.parejas.map(pair => [pairKey(pair), pair.id])
  );
  const idOf = new Map(
    tournament.parejas.map(pair => [
      pair.id,
      archiveIds.get(pairKey(pair)) ?? `unmatched ${pair.id}`,
    ])
  );
  const expected = new Map(
    EXPECTED_PAIR_NAME_CHANGES.filter(([s]) => s === slug).map(
      ([, pairId, archiveName, registryName]) => [
        pairId,
        { archiveName, registryName },
      ]
    )
  );
  const rewrite = <T extends Pair | undefined>(pair: T): T => {
    if (!pair) return pair;
    const id = idOf.get(pair.id) ?? `unmatched ${pair.id}`;
    const change = expected.get(id);
    const nombre =
      change && pair.nombre === change.registryName
        ? change.archiveName
        : pair.nombre;
    return { ...pair, id, nombre };
  };
  namesSeen += tournament.parejas.filter(
    pair => rewrite(pair).nombre !== pair.nombre
  ).length;
  return {
    ...onDemand,
    initialTournament: {
      ...tournament,
      parejas: tournament.parejas.map(rewrite),
      partidos: tournament.partidos.map(partido => ({
        ...partido,
        a: { ...partido.a, pareja: rewrite(partido.a.pareja) },
        b: { ...partido.b, pareja: rewrite(partido.b.pareja) },
      })),
    },
  };
}

/** Rendered markup with the listed registry names back to the archive text. */
function archiveNames(slug: string, markup: string): string {
  return EXPECTED_PAIR_NAME_CHANGES.filter(([s]) => s === slug).reduce(
    (text, [, , archiveName, registryName]) =>
      text.split(registryName).join(archiveName),
    markup
  );
}

/**
 * JSON with object keys sorted: key order is not content (the Regatas
 * archive file lists `sets` before `nota`, the D1 read model after).
 */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).sort(([a], [b]) => a.localeCompare(b))
        )
      : item
  );

const files = indexFiles(join(baseDir, "torneos"));
const failures: string[] = [];
for (const file of files) {
  const path = `/${relative(baseDir, file).replace(/index\.html$/, "")}`;
  const slug = path.split("/")[2] ?? "";
  const response = await fetch(new URL(path, origin), { redirect: "manual" });
  if (response.status !== 200) {
    failures.push(`${path}: ${response.status}`);
    continue;
  }
  const onDemand = split(normalize(await response.text()));
  const archive = split(normalize(readFileSync(file, "utf8")));

  if (archiveNames(slug, onDemand.markup) !== archive.markup)
    failures.push(`${path}: different HTML`);
  const props = onDemand.props.map((item, index) =>
    asArchive(
      slug,
      item as TournamentProps,
      archive.props[index] as TournamentProps
    )
  );
  if (canonical(props) !== canonical(archive.props))
    failures.push(`${path}: different island props`);
}

// eslint-disable-next-line no-console -- CLI report
console.log(
  `${files.length} pages compared, ${failures.length} different; ` +
    `${namesSeen} of ${EXPECTED_PAIR_NAME_CHANGES.length} expected pair-name changes seen.`
);
if (failures.length) {
  // eslint-disable-next-line no-console -- CLI report
  console.error(failures.join("\n"));
  process.exitCode = 1;
}
