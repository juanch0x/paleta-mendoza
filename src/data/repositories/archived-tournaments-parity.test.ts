import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { findArchivePlayerProblems } from "../archive-validation";
import registry from "../torneos/registro.json";
import { buildClubSeedSql, buildTournamentSeedStatements } from "../../db/seed";
import { buildAnnualTables } from "../../domain/annual-table";
import { FEDERATION_SCORING_RULE } from "../../domain/parse-sets";
import { buildPeriodViews } from "../../domain/period-filters";
import type { Player } from "../../domain/player";
import { buildPlayerStats } from "../../domain/player-record";
import { buildStandings } from "../../domain/standings";
import { findFinishProblems } from "../../domain/tournament-finish";
import type { Participante } from "../../domain/types";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import {
  createD1ArchivedTournamentRepository,
  createD1CategoryRepository,
  createD1PlayerRepository,
} from "./d1";
import { jsonArchivedTournamentRepository } from "./json";
import { listStaticClubs } from "./static";
import type { ArchiveRecord, Category } from "./types";

// The real players live only in D1. Where the gitignored copy of the preview
// database's clubs and players exists (README, "Players"), the test loads it.
// Elsewhere, such as CI, it seeds the clubs and one player per archived slug
// (named by the slug) and still runs the real import on the real archives;
// only the checks that need real names and category history are skipped.
const PREVIEW_PLAYERS = new URL(
  "../../../.wrangler/seed/preview-players.sql",
  import.meta.url
);
const hasPreviewPlayers = existsSync(PREVIEW_PLAYERS);

/** Loads the preview copy, or the clubs and stand-in players. */
async function seedPlayers(db: D1Database, archives: readonly ArchiveRecord[]) {
  if (hasPreviewPlayers) {
    // `wrangler d1 export` writes one statement per line; the PRAGMA lets
    // child rows come before their player inside the batch.
    const copy = readFileSync(PREVIEW_PLAYERS, "utf8")
      .split("\n")
      .filter(line => line.trim());
    await db.batch(copy.map(line => db.prepare(line)));
    return;
  }
  const slugs = [
    ...new Set(archives.flatMap(t => t.parejas.flatMap(p => p.jugadores))),
  ];
  await db.batch([
    db.prepare(buildClubSeedSql(listStaticClubs())),
    ...slugs.map(slug =>
      db
        .prepare("INSERT INTO players (slug, name) VALUES (?, ?)")
        .bind(slug, slug)
    ),
  ]);
}

/**
 * Pair names the D1 read model derives from the registry and that differ
 * from the text typed in the Sheet, by tournament and archive pair id: all
 * accents, none in Regatas. A new difference fails the test.
 */
const EXPECTED_PAIR_NAME_CHANGES: readonly (readonly [
  slug: string,
  pairId: string,
  archiveName: string,
  registryName: string,
])[] = [
  [
    "clausura-villa-emilia-2026",
    "1B-3",
    "Francisco Crespo / Andres Frugoli",
    "Francisco Crespo / Andrés Frúgoli",
  ],
  [
    "clausura-villa-emilia-2026",
    "1B-4",
    "Hernan Fontana / Luis Dario",
    "Hernán Fontana / Luis Darío",
  ],
  [
    "clausura-villa-emilia-2026",
    "2A-1",
    "Gonzalo Martínez / Martín Armenault",
    "Gonzalo Martínez / Martin Armenault",
  ],
  [
    "clausura-villa-emilia-2026",
    "2B-4",
    "Ruben Poblete / Ariel Astesiano",
    "Rubén Poblete / Ariel Astesiano",
  ],
  [
    "clausura-villa-emilia-2026",
    "3A-3",
    "Isaias Fernández / Diego Berna",
    "Isaías Fernández / Diego Berna",
  ],
  [
    "clausura-villa-emilia-2026",
    "3A-4",
    "Fabian Tello / Santiago Tello",
    "Fabián Tello / Santiago Tello",
  ],
  [
    "clausura-villa-emilia-2026",
    "3A-5",
    "Gustavo Vázquez / Pipino Cuevas",
    "Gustavo Vazquez / Pipino Cuevas",
  ],
  [
    "clausura-villa-emilia-2026",
    "3B-5",
    "Javier Ayarra / Gabriel Fernandez",
    "Javier Ayarra / Gabriel Fernández",
  ],
  [
    "clausura-villa-emilia-2026",
    "4A-2",
    "Isaias Fernández / Andrés Arrigo",
    "Isaías Fernández / Andrés Arrigo",
  ],
  [
    "clausura-club-social-maipu-2026",
    "1A-4",
    "Hernan Fontana / Fernando Laguillo",
    "Hernán Fontana / Fernando Laguillo",
  ],
  [
    "clausura-club-social-maipu-2026",
    "2A-1",
    "Gonzalo Martinez / Martin Armenault",
    "Gonzalo Martínez / Martin Armenault",
  ],
  [
    "clausura-club-social-maipu-2026",
    "2A-5",
    "Ignacio Corso / Sebastian Masetto",
    "Ignacio Corso / Sebastián Masetto",
  ],
  [
    "clausura-club-social-maipu-2026",
    "2B-3",
    "Ruben Poblete / Ariel Astesiano",
    "Rubén Poblete / Ariel Astesiano",
  ],
  [
    "clausura-club-social-maipu-2026",
    "3A-1",
    "Ignacio Corso / Sebastian Masetto",
    "Ignacio Corso / Sebastián Masetto",
  ],
  [
    "clausura-club-social-maipu-2026",
    "3A-2",
    "Álvaro Zulueta / Martin Guerra",
    "Álvaro Zulueta / Martín Guerra",
  ],
  [
    "clausura-club-social-maipu-2026",
    "4A-1",
    "Isaias Fernandez / Gabriel Fernandez",
    "Isaías Fernández / Gabriel Fernández",
  ],
  [
    "clausura-club-social-maipu-2026",
    "4A-3",
    "Benjamin Zamorano / Valentín Olguin",
    "Benjamín Zamorano / Valentín Olguín",
  ],
  [
    "clausura-gimnasia-y-esgrima-2026",
    "1B-1",
    "Carlos Erreguerena / Andrés Frugoli",
    "Carlos Erreguerena / Andrés Frúgoli",
  ],
  [
    "clausura-gimnasia-y-esgrima-2026",
    "1B-2",
    "Ignacio Corso / Tomas Molteno",
    "Ignacio Corso / Tomás Molteno",
  ],
  [
    "clausura-gimnasia-y-esgrima-2026",
    "1B-3",
    "Hernan Fontana / Luis Darío",
    "Hernán Fontana / Luis Darío",
  ],
  [
    "clausura-gimnasia-y-esgrima-2026",
    "2A-1",
    "Gonzalo Martinez / Martin Armenault",
    "Gonzalo Martínez / Martin Armenault",
  ],
  [
    "clausura-gimnasia-y-esgrima-2026",
    "2B-2",
    "Gonzalo Zulueta / Alvaro Zulueta",
    "Gonzalo Zulueta / Álvaro Zulueta",
  ],
  [
    "clausura-gimnasia-y-esgrima-2026",
    "3A-4",
    "Tomas Aguinaga / Valentín Olguin",
    "Tomas Aguinaga / Valentín Olguín",
  ],
  [
    "clausura-gimnasia-y-esgrima-2026",
    "3B-1",
    "Mariano Lopez / Ignacio Corso",
    "Mariano López / Ignacio Corso",
  ],
];

/** A name without accents, to check a change touches accents only. */
const withoutAccents = (name: string) =>
  name.normalize("NFD").replace(/\p{Diacritic}/gu, "");

/**
 * The D1 record with the archive's pair ids (matched by category and
 * players) and the archive's pair names, and the name changes it undid.
 */
function normalize(d1: ArchiveRecord, json: ArchiveRecord) {
  const key = (categoria: string, jugadores: readonly string[]) =>
    `${categoria}|${jugadores.join(",")}`;
  const jsonPairs = new Map(
    json.parejas.map(p => [key(p.categoria, p.jugadores), p])
  );
  const archivePair = new Map(
    d1.parejas.map(p => {
      const match = jsonPairs.get(key(p.categoria, p.jugadores));
      if (!match) throw new Error(`${d1.slug}: no archive pair for ${p.id}.`);
      return [p.id, match];
    })
  );
  const changes = d1.parejas
    .filter(p => archivePair.get(p.id)!.nombre !== p.nombre)
    .map(p => {
      const archived = archivePair.get(p.id)!;
      return [d1.slug, archived.id, archived.nombre, p.nombre] as const;
    });
  const side = (participante: Participante): Participante => {
    if (participante.tipo !== "pareja") return participante;
    const { id, nombre } = archivePair.get(participante.pareja.id)!;
    return { tipo: "pareja", pareja: { ...participante.pareja, id, nombre } };
  };
  const record: ArchiveRecord = {
    ...d1,
    parejas: d1.parejas.map(p => {
      const { id, nombre } = archivePair.get(p.id)!;
      return { ...p, id, nombre };
    }),
    partidos: d1.partidos.map(p => ({ ...p, a: side(p.a), b: side(p.b) })),
  };
  return { record, changes };
}

/** Every category and zone standings of a tournament, keyed by category and zone. */
function standingsOf(tournament: ArchiveRecord) {
  const zones = new Set(
    tournament.parejas.map(p => `${p.categoria}|${p.zona ?? ""}`)
  );
  return Object.fromEntries(
    [...zones].sort().map(zone => {
      const [categoria, zona] = zone.split("|");
      const inZone = (p: { categoria: string; zona?: string }) =>
        p.categoria === categoria && (p.zona ?? "") === zona;
      return [
        zone,
        buildStandings(
          tournament.parejas.filter(inZone),
          tournament.partidos.filter(p => p.fase === "grupo" && inZone(p))
        ),
      ];
    })
  );
}

describe(`ArchivedTournamentRepository parity (JSON and D1, ${hasPreviewPlayers ? "preview players" : "stand-in players"})`, () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  let players: Player[];
  let categories: Category[];
  let fromJson: ArchiveRecord[];
  let fromD1: ArchiveRecord[];
  let normalized: ReturnType<typeof normalize>[];

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
    const db = proxy.env.DB;
    fromJson = await jsonArchivedTournamentRepository.list();
    await seedPlayers(db, fromJson);

    players = await createD1PlayerRepository(db).list();
    categories = await createD1CategoryRepository(db).list();
    await db.batch(
      buildTournamentSeedStatements(
        fromJson,
        categories,
        players.map(p => p.id)
      ).map(sql => db.prepare(sql))
    );
    fromD1 = await createD1ArchivedTournamentRepository(db).list();
    normalized = fromD1.map((d1, i) => normalize(d1, fromJson[i]));
  }, 60_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("loads 4 tournaments, 109 pairs and 214 matches", async () => {
    const counts = await proxy.env.DB.prepare(
      "SELECT (SELECT count(*) FROM tournaments WHERE status = 'finished') AS tournaments, (SELECT count(*) FROM pairs) AS pairs, (SELECT count(*) FROM matches) AS matches"
    ).first();

    expect(counts).toEqual({ tournaments: 4, pairs: 109, matches: 214 });
  });

  it("lists the same tournaments in the same order (newest first)", () => {
    expect(fromD1.map(t => t.slug)).toEqual(fromJson.map(t => t.slug));
  });

  it("imports every archived pair and match, each with a complete result", () => {
    for (const [i, d1] of fromD1.entries()) {
      expect(d1.parejas).toHaveLength(fromJson[i].parejas.length);
      expect(d1.partidos).toHaveLength(fromJson[i].partidos.length);
      expect(findFinishProblems(d1, FEDERATION_SCORING_RULE)).toEqual([]);
    }
  });

  // Needs the real player names.
  it.skipIf(!hasPreviewPlayers)(
    "derives the expected pair-name changes from the registry, and no other",
    () => {
      const changes = normalized.flatMap(n => n.changes);

      expect(changes).toEqual(EXPECTED_PAIR_NAME_CHANGES);
      expect(changes).toHaveLength(24);
      for (const [, , archiveName, registryName] of changes) {
        expect(withoutAccents(registryName)).toBe(withoutAccents(archiveName));
      }
    }
  );

  it("returns each archive as JSON does, except pair ids and pair names", () => {
    for (const [i, { record }] of normalized.entries()) {
      // `estado` is in one archive file only and nothing reads it; the logo
      // comes from the registry, as the /torneos list shows it.
      const json = fromJson[i];
      const clubLogo = registry.find(e => e.slug === json.slug)?.clubLogo;
      expect(record).toEqual({ ...json, estado: undefined, clubLogo });
    }
  });

  it("gives the same standings for every category and zone", () => {
    for (const [i, { record }] of normalized.entries()) {
      expect(standingsOf(record)).toEqual(standingsOf(fromJson[i]));
    }
  });

  // Needs the real category history and positions (`player_categories`).
  it.skipIf(!hasPreviewPlayers)(
    "gives the same annual tables and player stats for every period view",
    () => {
      const jsonViews = buildPeriodViews(fromJson);
      const d1Views = buildPeriodViews(fromD1);
      expect(d1Views.map(v => [v.path, v.titulo])).toEqual(
        jsonViews.map(v => [v.path, v.titulo])
      );

      for (const [i, view] of d1Views.entries()) {
        const json = jsonViews[i].torneos;
        expect(buildAnnualTables(players, view.torneos, categories)).toEqual(
          buildAnnualTables(players, json, categories)
        );
        expect(buildPlayerStats(players, view.torneos, categories)).toEqual(
          buildPlayerStats(players, json, categories)
        );
      }
    }
  );

  it("gives the same archive player problems", () => {
    for (const [i, { record }] of normalized.entries()) {
      expect(
        findArchivePlayerProblems(record, { players, categories })
      ).toEqual(
        findArchivePlayerProblems(fromJson[i], { players, categories })
      );
    }
  });
});
