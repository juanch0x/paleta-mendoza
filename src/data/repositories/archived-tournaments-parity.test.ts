import { existsSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import ActiveTournament from "../../components/tournament/ActiveTournament";
import type { ActiveTournament as ActiveTournamentData } from "../active-tournament";
import { tournamentDataOf } from "../tournament-data";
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
import {
  listOnDemandPaths,
  listPublicPlayers,
  resolveProfilePage,
  resolveStatisticsPage,
  type PublicSources,
} from "../../server/public/pages";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import {
  createD1ArchivedTournamentRepository,
  createD1CategoryRepository,
  createD1PlayerRepository,
  createD1PublicReads,
} from "./d1";
import { EXPECTED_PAIR_NAME_CHANGES } from "./expected-pair-name-changes";
import { jsonArchivedTournamentRepository } from "./json";
import { inMemoryArchives } from "../../tests/in-memory-archives";
import { createInMemoryPublicReads } from "./memory";
import { listStaticClubs } from "./static";
import type { ArchiveRecord, Category, ProfileReads } from "./types";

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

  // The tournament page's island renders what /api/torneos/<slug>.json
  // answers (D1 `get`, through JSON), where it used to render the archive.
  describe("the tournament page island", () => {
    const render = (tournament: ActiveTournamentData) =>
      renderToStaticMarkup(
        createElement(ActiveTournament, {
          initialTournament: tournament,
          showHeader: false,
          showSearch: false,
        })
      );
    const endpointData = async (slug: string) => {
      const record = await createD1ArchivedTournamentRepository(
        proxy.env.DB
      ).get(slug);
      if (!record) throw new Error(`${slug}: not found in D1.`);
      // What the browser gets: the endpoint body after JSON.
      return {
        record,
        data: JSON.parse(
          JSON.stringify(tournamentDataOf(record))
        ) as ActiveTournamentData,
      };
    };

    it("renders the endpoint data as the archive, once pair ids and names are mapped back", async () => {
      for (const json of fromJson) {
        const { record, data } = await endpointData(json.slug);
        // The endpoint keeps each pair's `jugadores`, which `normalize` reads.
        const served = { ...record, ...data } as unknown as ArchiveRecord;
        const { record: mapped } = normalize(served, json);
        const archiveHtml = render(tournamentDataOf(json));

        expect(archiveHtml).toContain(json.parejas[0].nombre);
        expect(render(tournamentDataOf(mapped))).toBe(archiveHtml);
      }
    });

    // Needs the real player names.
    it.skipIf(!hasPreviewPlayers)(
      "renders the endpoint data as the archive except the expected pair names",
      async () => {
        for (const json of fromJson) {
          const { data } = await endpointData(json.slug);
          const html = EXPECTED_PAIR_NAME_CHANGES.filter(
            ([slug]) => slug === json.slug
          ).reduce(
            (text, [, , archiveName, registryName]) =>
              text.split(registryName).join(archiveName),
            render(data)
          );

          expect(html).toBe(render(tournamentDataOf(json)));
        }
      }
    );
  });

  it("gives the same archive player problems", () => {
    for (const [i, { record }] of normalized.entries()) {
      expect(
        findArchivePlayerProblems(record, { players, categories })
      ).toEqual(
        findArchivePlayerProblems(fromJson[i], { players, categories })
      );
    }
  });

  // The player and statistics pages read outlines and then only the records
  // of the period shown (issue 16). Every page must come out as it does from
  // the whole list.
  describe("the public player and statistics pages", () => {
    const sourcesOver = (
      archives: PublicSources["archives"],
      pages: PublicSources["pages"]
    ): PublicSources => ({
      players: { list: async () => players },
      categories: { list: async () => categories },
      archives,
      pages,
    });
    let d1: PublicSources;
    let memory: PublicSources;
    let paths: string[];

    beforeAll(async () => {
      d1 = sourcesOver(
        createD1ArchivedTournamentRepository(proxy.env.DB),
        createD1PublicReads(proxy.env.DB)
      );
      memory = sourcesOver(
        inMemoryArchives(fromD1),
        createInMemoryPublicReads({ records: fromD1, players, categories })
      );
      paths = (await listOnDemandPaths(d1, {
        statisticsPublished: true,
      })) as string[];
    });

    it("lists the same players and sitemap paths as the whole list gives", async () => {
      expect(await listPublicPlayers(d1)).toEqual(
        await listPublicPlayers(memory)
      );
      expect(paths).toEqual(
        await listOnDemandPaths(memory, { statisticsPublished: true })
      );
      expect(paths.length).toBeGreaterThan(players.length);
    });

    // The cost is local D1 round trips (about 7 ms each, one per page). A
    // player's period pages share one profile read, and the pages resolve
    // concurrently, so the test stays well under the default timeout on CI.
    it("resolves every profile and statistics page of the sitemap as the whole list does", async () => {
      const profiles = new Map<string, Promise<ProfileReads>>();
      const shared: PublicSources = {
        ...d1,
        pages: {
          ...d1.pages,
          profile: slug => {
            if (!profiles.has(slug)) profiles.set(slug, d1.pages.profile(slug));
            return profiles.get(slug)!;
          },
        },
      };
      const resolve = (sources: PublicSources, path: string) => {
        const [section, first, ...rest] = path.split("/").filter(Boolean);
        return section === "jugadores"
          ? first === undefined
            ? listPublicPlayers(sources)
            : resolveProfilePage(sources, {
                id: first,
                periodo: rest.join("/") || undefined,
              })
          : resolveStatisticsPage(
              sources,
              [first, ...rest].filter(Boolean).join("/") || undefined,
              { published: true }
            );
      };
      const pages = await Promise.all(paths.map(path => resolve(shared, path)));
      for (const [i, path] of paths.entries()) {
        const page = pages[i];
        expect(page, path).not.toMatchObject({ kind: "not-found" });
        expect(page, path).toEqual(await resolve(memory, path));
        // A profile's figures, aggregated per pair, are the record the
        // tournaments in full give.
        if (page && "kind" in page && page.kind === "profile") {
          const torneos = page.view.torneos.map(
            ({ slug }) => fromD1.find(record => record.slug === slug)!
          );
          const [whole] = buildPlayerStats([page.player], torneos, categories);
          expect(page.stats, path).toEqual({
            titulos: whole.titulos,
            subcampeonatos: whole.subcampeonatos,
            historial: whole.historial,
          });
        }
        // A statistics page's tables, aggregated in the store, are the ones
        // the tournaments in full give.
        if (page && "kind" in page && page.kind === "statistics") {
          const torneos = page.view.torneos.map(
            ({ slug }) => fromD1.find(record => record.slug === slug)!
          );
          expect(page.tables, path).toEqual(
            buildAnnualTables(players, torneos, categories).filter(
              table => table.categoria === page.categoria
            )
          );
        }
      }
    });
  });
});
