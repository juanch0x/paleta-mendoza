// Compares what a running Worker serves for the archived tournaments with
// the archive JSON files (issue 15). For every tournament in the registry:
//
// - `/api/torneos/<slug>.json` must answer 200 with the archive's pairs and
//   matches. Two differences are accepted: pair ids (the archive id `1A-1`
//   becomes the D1 integer id; pairs are matched by category and players)
//   and, only for the pairs listed in EXPECTED_PAIR_NAME_CHANGES (issue 14),
//   the registry spelling of the pair name. Any other difference fails.
// - `/torneos/<slug>/` must answer 200 with the tournament name as its
//   `<h1>` and `<title>`, and point its island at the endpoint.
//
// What the island renders from that data is pinned by the parity test
// (`archived-tournaments-parity.test.ts`, "the tournament page island").
//
// Usage:
//   pnpm build && npx wrangler dev --port 8799   # against local D1
//   npx tsx scripts/compare-tournament-data.ts http://127.0.0.1:8799
import { existsSync, readFileSync } from "node:fs";

import { loadArchivesOf } from "../src/data/archive-loader";
import type { FrozenTournament } from "../src/data/freeze";
import { EXPECTED_PAIR_NAME_CHANGES } from "../src/data/repositories/expected-pair-name-changes";
import { tournamentDataOf, tournamentDataPath } from "../src/data/tournament-data";
import type { Pareja, Participante } from "../src/domain/types";

const [origin] = process.argv.slice(2);
if (!origin)
  throw new Error("Usage: tsx scripts/compare-tournament-data.ts <origin>");

// Same registry and files as scripts/build-tournament-seed.ts.
const archivesDirectory = "src/data/torneos/archivos";
const registry = JSON.parse(
  readFileSync("src/data/torneos/registro.json", "utf8")
) as { slug: string; nombre: string }[];
const archives = loadArchivesOf(registry, slug => {
  const file = [
    `${archivesDirectory}/${slug}/torneo.json`,
    `${archivesDirectory}/${slug}.json`,
  ].find(candidate => existsSync(candidate));
  return file
    ? (JSON.parse(readFileSync(file, "utf8")) as FrozenTournament)
    : undefined;
});

type Pair = Pareja & { jugadores?: string[] };
type Data = { parejas: Pair[]; partidos: { a: Participante; b: Participante }[] };

const pairKey = (pair: Pair) =>
  `${pair.categoria}|${[...(pair.jugadores ?? [])].sort().join("|")}`;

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

let namesSeen = 0;

/** The served data with the archive's pair ids and the listed archive names. */
function asArchive(slug: string, served: Data, archive: Data): Data {
  const archiveIds = new Map(archive.parejas.map(p => [pairKey(p), p.id]));
  const idOf = new Map(
    served.parejas.map(p => [
      p.id,
      archiveIds.get(pairKey(p)) ?? `unmatched ${p.id}`,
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
  const rewrite = <T extends Pair>(pair: T): T => {
    const id = idOf.get(pair.id) ?? `unmatched ${pair.id}`;
    const change = expected.get(id);
    const nombre =
      change && pair.nombre === change.registryName
        ? change.archiveName
        : pair.nombre;
    return { ...pair, id, nombre };
  };
  const side = (participante: Participante): Participante =>
    participante.tipo === "pareja"
      ? { ...participante, pareja: rewrite(participante.pareja) }
      : participante;
  namesSeen += served.parejas.filter(
    p => rewrite(p).nombre !== p.nombre
  ).length;
  return {
    parejas: served.parejas.map(rewrite),
    partidos: served.partidos.map(p => ({ ...p, a: side(p.a), b: side(p.b) })),
  };
}

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const failures: string[] = [];
for (const [index, archive] of archives.entries()) {
  const { slug, nombre } = registry[index];

  const endpoint = tournamentDataPath(slug);
  const response = await fetch(new URL(endpoint, origin));
  if (response.status !== 200) {
    failures.push(`${endpoint}: ${response.status}`);
  } else {
    const served = (await response.json()) as Data;
    const expected = tournamentDataOf(archive) as Data;
    if (canonical(asArchive(slug, served, expected)) !== canonical(expected))
      failures.push(`${endpoint}: different data`);
  }

  const page = `/torneos/${slug}/`;
  const shell = await fetch(new URL(page, origin), { redirect: "manual" });
  const html = await shell.text();
  if (shell.status !== 200) failures.push(`${page}: ${shell.status}`);
  else if (
    !html.includes(`>${escapeHtml(nombre)}</h1>`) ||
    !html.includes(`<title>${escapeHtml(nombre)}`) ||
    !html.includes(`&quot;${endpoint}&quot;`)
  )
    failures.push(`${page}: missing name, title or endpoint`);
}

// eslint-disable-next-line no-console -- CLI report
console.log(
  `${archives.length} tournaments compared (endpoint and page shell), ` +
    `${failures.length} different; ${namesSeen} of ` +
    `${EXPECTED_PAIR_NAME_CHANGES.length} expected pair-name changes seen.`
);
if (failures.length) {
  // eslint-disable-next-line no-console -- CLI report
  console.error(failures.join("\n"));
  process.exitCode = 1;
}
