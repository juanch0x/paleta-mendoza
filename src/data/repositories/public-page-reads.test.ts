import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import {
  annualTablesOf,
  buildAnnualTables,
  type AnnualTable,
  type AnnualTableEntry,
} from "../../domain/annual-table";
import { tournamentYear } from "../../domain/archived-tournament";
import { categorySlug } from "../../domain/categories";
import { buildPeriodViews } from "../../domain/period-filters";
import type { Player } from "../../domain/player";
import {
  buildPlayerStats,
  historialOf,
  type PairRecord,
} from "../../domain/player-record";
import { publicPlayers } from "../../domain/public-profile";
import {
  listOnDemandPaths,
  listPublicPlayers,
  resolveProfilePage,
  resolveStatisticsPage,
  type PublicSources,
} from "../../server/public/pages";
import { listArchivePlayerProblems } from "../../server/public/archive-player-problems";
import { inMemoryArchives } from "../../tests/in-memory-archives";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import {
  createD1ArchivedTournamentRepository,
  createD1CategoryRepository,
  createD1PlayerRepository,
  createD1PublicReads,
  D1_MAX_BOUND_PARAMETERS,
  assertBindable,
} from "./d1";
import { createInMemoryPublicReads } from "./memory";
import type {
  ArchiveRecord,
  Category,
  ProfileReads,
  PublicPageReads,
  SitemapReads,
} from "./types";

// The contract of `PublicPageReads`. Every adapter runs these same tests,
// written against the interface only: a new store (Postgres, say) adds
// itself to ADAPTERS and must pass them unchanged. The in-memory reference
// computes with the domain, and every adapter must equal it.
//
// Fixtures in plain SQL. Each player and match pins one rule of
// `annualTableEntries`, which the SQL aggregation must follow:
// - ana: Tercera, position from an earlier year (2025 delantero).
// - beto: Tercera, position only from a later year (the first row holds).
// - caro: Cuarta until 2026-09-01, then Tercera: Agosto's Tercera pair does
//   not count for her, Octubre's does.
// - dani: Tercera, promoted to Segunda on 2026-10-20, after Octubre's first
//   match and before the period's last match: counted, then promoted.
// - eva: no category; fede: no position. Neither counts.
// - gabi: category and position only from 2027 (the first entry holds).
// - hugo: Tercera, in a Cuarta pair too, which does not count for him.
// - hugo also changes position between years: zaguero in 2025 (Anterior),
//   delantero in 2026.
// - ines: Cuarta, playing up in Octubre's Tercera (not counted); her Cuarta
//   pair has no scored match and still gives her a row.
// - jose: promoted to Tercera on 2026-08-10, the date of Agosto's first
//   match: his Agosto Tercera pair counts. kiko, his partner, has no
//   category.
// - luis-a and luis-b: the same name and the same (empty) figures, paired as
//   luis-b and luis-a: only the slug orders them, whatever order a store
//   returns them in.
// Matches: a three-set win, a manually entered walkover ([12,0],[12,0]), a
// match tied on sets, an unscored match, an unscored final (reached, no
// title), a final against an undecided side (not reached), a final tied on
// sets (reached, no title) and a semifinal scored as text (["6","10"]),
// which counts by number: 6 is less than 10.
const SETUP = [
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/images/clubs/regatas.png')",
  "INSERT INTO players (id, slug, name) VALUES (1, 'ana', 'Ana Díaz'), (2, 'beto', 'Beto Paz'), (3, 'caro', 'Caro Sosa'), (4, 'dani', 'Dani Gil'), (5, 'eva', 'Eva Ruiz'), (6, 'fede', 'Fede Luna'), (7, 'gabi', 'Gabi Ríos'), (8, 'hugo', 'Hugo Vera'), (9, 'ines', 'Inés Mora'), (10, 'jose', 'Jose Toro'), (11, 'kiko', 'Kiko Sanz'), (12, 'luis-b', 'Luis Paz'), (13, 'luis-a', 'Luis Paz')",
  "INSERT INTO player_categories (player_id, since, category_id) VALUES " +
    "(1, '2025-01-01', 'tercera'), (2, '2025-01-01', 'tercera'), " +
    "(3, '2025-01-01', 'cuarta'), (3, '2026-09-01', 'tercera'), " +
    "(4, '2026-01-01', 'tercera'), (4, '2026-10-20', 'segunda'), " +
    "(6, '2025-01-01', 'tercera'), (7, '2027-01-01', 'tercera'), " +
    "(8, '2020-01-01', 'tercera'), (9, '2025-01-01', 'cuarta'), " +
    "(10, '2025-01-01', 'cuarta'), (10, '2026-08-10', 'tercera'), " +
    "(12, '2025-01-01', 'tercera'), (13, '2025-01-01', 'tercera')",
  "INSERT INTO player_positions (player_id, year, position) VALUES " +
    "(1, 2025, 'delantero'), (2, 2026, 'zaguero'), (3, 2024, 'delantero'), " +
    "(4, 2026, 'zaguero'), (5, 2026, 'delantero'), (7, 2027, 'delantero'), " +
    "(8, 2020, 'delantero'), (8, 2025, 'zaguero'), (8, 2026, 'delantero'), " +
    "(9, 2025, 'zaguero'), (10, 2026, 'delantero'), " +
    "(12, 2026, 'delantero'), (13, 2026, 'delantero')",
  "INSERT INTO tournaments (id, slug, name, club_id, status) VALUES " +
    "(1, 'agosto', 'Apertura · Regatas', 'regatas', 'finished'), " +
    "(2, 'octubre', 'Clausura · Regatas', 'regatas', 'finished'), " +
    "(3, 'sin-fecha', 'Clausura · Regatas', 'regatas', 'finished'), " +
    "(4, 'en-juego', 'Apertura · Regatas', 'regatas', 'in_progress'), " +
    "(5, 'anterior', 'Clausura · Regatas', 'regatas', 'finished')",
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES " +
    "(10, 1, 'tercera', 'A', 1, 2), (11, 1, 'tercera', 'A', 3, 4), " +
    "(12, 1, 'tercera', 'A', 5, 6), (13, 1, 'tercera', 'A', 7, 8), " +
    "(14, 1, 'cuarta', NULL, 9, 8), (15, 1, 'tercera', NULL, 10, 11), " +
    "(20, 2, 'tercera', NULL, 3, 4), (21, 2, 'tercera', NULL, 1, 7), " +
    "(22, 2, 'tercera', NULL, 2, 9), (23, 2, 'tercera', NULL, 12, 13), " +
    "(30, 3, 'tercera', NULL, 1, 2), (31, 3, 'tercera', NULL, 3, 4), " +
    "(40, 4, 'tercera', NULL, 1, 2), (41, 4, 'tercera', NULL, 7, 8), " +
    "(50, 5, 'tercera', NULL, 1, 8), (51, 5, 'tercera', NULL, 2, 7)",
  "INSERT INTO matches (tournament_id, category_id, stage_id, number, zone, scheduled_at, sets, side_a_pair_id, side_b_pair_id) VALUES " +
    "(1, 'tercera', 'grupo', 1, 'A', '2026-08-10T19:00', '[[12,8],[5,12],[7,3]]', 10, 11), " +
    "(1, 'tercera', 'grupo', 2, 'A', '2026-08-10T19:30', '[[12,0],[12,0]]', 12, 13), " +
    "(1, 'tercera', 'grupo', 3, 'A', '2026-08-11T19:00', '[[12,5],[5,12]]', 10, 12), " +
    "(1, 'tercera', 'grupo', 4, 'A', '2026-08-11T19:30', NULL, 11, 13), " +
    "(1, 'tercera', 'semifinal', 5, NULL, '2026-08-12T19:00', '[[3,12],[4,12]]', 10, 13), " +
    "(1, 'tercera', 'final', 6, NULL, '2026-08-13T21:00', '[[12,10],[12,11]]', 13, 11), " +
    "(1, 'cuarta', 'final', 7, NULL, '2026-08-13T20:00', NULL, 14, NULL), " +
    "(2, 'tercera', 'final', 1, NULL, '2026-10-15T21:00', '[[12,1],[12,2]]', 20, 21), " +
    "(2, 'tercera', 'final', 2, NULL, '2026-10-25T21:00', NULL, 21, 22), " +
    "(2, 'tercera', 'final', 3, NULL, '2026-10-16T21:00', '[[12,5],[5,12]]', 20, 22), " +
    "(3, 'tercera', 'final', 1, NULL, NULL, '[[12,0],[12,0]]', 30, 31), " +
    "(4, 'tercera', 'final', 1, NULL, '2026-12-01T21:00', '[[12,1],[12,1]]', 40, 41), " +
    "(5, 'tercera', 'final', 1, NULL, '2025-11-20T21:00', '[[12,9],[9,12],[7,6]]', 51, 50), " +
    `(5, 'tercera', 'semifinal', 2, NULL, '2025-11-19T21:00', '[["6","10"],["10","6"],["10","6"]]', 50, 51)`,
];

const SLUG_SETS = [
  ["octubre", "agosto"],
  ["agosto"],
  ["octubre", "sin-fecha", "en-juego"],
  ["octubre", "agosto", "sin-fecha", "anterior"],
  ["anterior"],
  ["no-existe"],
  [],
];

/** Rows in a stable order: adapters return them in any. */
const sorted = (filas: readonly AnnualTableEntry[]) =>
  [...filas].sort(
    (a, b) =>
      a.player.id.localeCompare(b.player.id) ||
      a.posicion.localeCompare(b.posicion)
  );

/** Pair records in a stable order: adapters return them in any. */
const sortedRecords = (records: readonly PairRecord[]) =>
  [...records].sort((a, b) =>
    `${a.torneo} ${a.categoria} ${a.companero}`.localeCompare(
      `${b.torneo} ${b.categoria} ${b.companero}`
    )
  );

const sortedSitemap = (reads: SitemapReads) => ({
  ...reads,
  played: [...reads.played].sort((a, b) =>
    `${a[0]} ${a[1]}`.localeCompare(`${b[0]} ${b[1]}`)
  ),
});

/** A table as the page shows it. */
const shown = (tables: AnnualTable[]) =>
  tables.map(table => ({
    posicion: table.posicion,
    filas: table.filas.map(fila => [
      fila.player.id,
      fila.player.nombreOficial,
      fila.puesto ?? "–",
      fila.titulos,
      fila.finales,
      fila.partidosGanados,
      fila.ascendio,
    ]),
  }));

let proxy: PlatformProxy<{ DB: D1Database }>;
let players: Player[];
let categories: Category[];
let records: ArchiveRecord[];
let reference: PublicPageReads;

/** The adapters under contract. A new store adds itself here. */
const ADAPTERS: [string, () => PublicPageReads][] = [
  ["in-memory", () => reference],
  ["D1", () => createD1PublicReads(proxy.env.DB)],
];

beforeAll(async () => {
  proxy = await createMigratedLocalD1();
  for (const sql of SETUP) await proxy.env.DB.prepare(sql).run();
  players = await createD1PlayerRepository(proxy.env.DB).list();
  categories = await createD1CategoryRepository(proxy.env.DB).list();
  records = await createD1ArchivedTournamentRepository(proxy.env.DB).list();
  reference = createInMemoryPublicReads({ records, players, categories });
}, 30_000);

afterAll(async () => {
  await proxy?.dispose();
});

const PLAYER_SLUGS = [
  "ana",
  "beto",
  "caro",
  "dani",
  "eva",
  "fede",
  "gabi",
  "hugo",
  "ines",
  "jose",
  "kiko",
  "luis-a",
  "luis-b",
  "nadie",
];

describe.each(ADAPTERS)("public page reads: %s", (_, adapter) => {
  let reads: PublicPageReads;
  beforeAll(() => {
    reads = adapter();
  });

  describe("annualFigures", () => {
    it("counts as the reference, for every category and set of tournaments", async () => {
      for (const slugs of SLUG_SETS) {
        for (const categoria of [...categories.map(c => c.name), "Quinta"]) {
          expect(
            sorted(await reads.annualFigures(slugs, categoria)),
            `${categoria} over [${slugs.join(", ")}]`
          ).toEqual(sorted(await reference.annualFigures(slugs, categoria)));
        }
      }
    });

    it("gives the tables buildAnnualTables gives over the full records", async () => {
      for (const slugs of SLUG_SETS) {
        const tournaments = slugs.flatMap(slug =>
          records.filter(record => record.slug === slug)
        );
        for (const { name } of categories) {
          expect(
            annualTablesOf(await reads.annualFigures(slugs, name), categories),
            `${name} over [${slugs.join(", ")}]`
          ).toEqual(
            buildAnnualTables(players, tournaments, categories).filter(
              table => table.categoria === name
            )
          );
        }
      }
    });

    it("ranks Tercera over Agosto and Octubre by titles, finals and wins, the promoted unranked", async () => {
      const filas = await reads.annualFigures(["octubre", "agosto"], "Tercera");
      expect(shown(annualTablesOf(filas, categories))).toEqual([
        {
          posicion: "delantero",
          filas: [
            ["gabi", "Gabi Ríos", 1, 1, 2, 2, false],
            ["hugo", "Hugo Vera", 2, 1, 1, 2, false],
            ["caro", "Caro Sosa", 3, 1, 1, 1, false],
            ["ana", "Ana Díaz", 4, 0, 1, 1, false],
            ["jose", "Jose Toro", 5, 0, 0, 0, false],
            ["luis-a", "Luis Paz", 5, 0, 0, 0, false],
            ["luis-b", "Luis Paz", 5, 0, 0, 0, false],
          ],
        },
        {
          posicion: "zaguero",
          filas: [
            ["dani", "Dani Gil", "–", 1, 2, 1, true],
            ["beto", "Beto Paz", 1, 0, 1, 1, false],
          ],
        },
      ]);
    });

    it("counts a player under each year's position over a multi-year set", async () => {
      const filas = await reads.annualFigures(
        ["octubre", "agosto", "anterior"],
        "Tercera"
      );
      expect(
        filas
          .filter(fila => fila.player.id === "hugo")
          .map(fila => fila.posicion)
          .sort()
      ).toEqual(["delantero", "zaguero"]);
    });

    it("counts a promotion dated on the tournament's first match date", async () => {
      const filas = await reads.annualFigures(["agosto"], "Tercera");
      expect(filas.find(fila => fila.player.id === "jose")).toMatchObject({
        posicion: "delantero",
        categoriaFinal: "Tercera",
      });
    });

    it("breaks a tie of figures and name by slug, whatever order the rows come in", async () => {
      const filas = await reads.annualFigures(["octubre"], "Tercera");
      for (const order of [filas, [...filas].reverse()]) {
        const [delanteros] = annualTablesOf(order, categories);
        expect(
          delanteros.filas
            .filter(fila => fila.player.nombreOficial === "Luis Paz")
            .map(fila => fila.player.id)
        ).toEqual(["luis-a", "luis-b"]);
      }
    });

    it("gives a row to the players of a pair without a scored match", async () => {
      expect(await reads.annualFigures(["agosto"], "Cuarta")).toEqual([
        {
          player: { id: "ines", nombreOficial: "Inés Mora" },
          categoria: "Cuarta",
          posicion: "zaguero",
          figures: {
            titulos: 0,
            finales: 0,
            partidosGanados: 0,
            partidosPerdidos: 0,
          },
          categoriaFinal: "Cuarta",
        },
      ]);
    });

    it("counts no undated, unfinished or unknown tournament", async () => {
      expect(
        await reads.annualFigures(
          ["sin-fecha", "en-juego", "no-existe"],
          "Tercera"
        )
      ).toEqual([]);
    });
  });

  describe("statistics", () => {
    it("reads the outlines and categories the reference reads", async () => {
      const request = { categoria: undefined, periodo: "" };
      const read = await reads.statistics(request);
      const expected = await reference.statistics(request);
      expect(read.outlines).toEqual(expected.outlines);
      expect(read.categories).toEqual(expected.categories);
    });

    it("guesses the category and period every statistics URL names", async () => {
      const views = buildPeriodViews(records);
      expect(views.map(view => view.path)).toEqual(
        expect.arrayContaining(["", "2026/apertura", "2026/clausura", "2025"])
      );
      const slugs = [undefined, ...categories.map(c => categorySlug(c.name))];
      for (const categoria of slugs) {
        for (const { path } of views) {
          const label = `${categoria} "${path}"`;
          const request = { categoria, periodo: path };
          const { guess } = await reads.statistics(request);
          const expected = (await reference.statistics(request)).guess;
          expect(guess.categoria, label).toEqual(expected.categoria);
          expect([...guess.slugs].sort(), label).toEqual(
            [...expected.slugs].sort()
          );
          expect(sorted(guess.filas), label).toEqual(sorted(expected.filas));
        }
      }
    });

    it("guesses no tournament for a period no URL names", async () => {
      for (const periodo of ["1999", "2026/invierno", "x/y/z"]) {
        const { guess } = await reads.statistics({
          categoria: "tercera",
          periodo,
        });
        expect(guess.slugs, periodo).toEqual([]);
        expect(guess.filas, periodo).toEqual([]);
      }
    });
  });

  describe("profile", () => {
    it("reads what the reference reads, for every player", async () => {
      for (const slug of PLAYER_SLUGS) {
        const read = await reads.profile(slug);
        const expected = await reference.profile(slug);
        expect(read.player, slug).toEqual(expected.player);
        expect(read.played, slug).toEqual(expected.played);
        expect(read.categories, slug).toEqual(expected.categories);
        expect(sortedRecords(read.records), slug).toEqual(
          sortedRecords(expected.records)
        );
      }
    });

    it("adds up to the record buildPlayerStats gives over the full records", async () => {
      for (const slug of PLAYER_SLUGS) {
        const { player, played, records: own } = await reads.profile(slug);
        if (!player) continue;
        const years = new Map(played.map(o => [o.slug, tournamentYear(o)]));
        const tournaments = played.map(
          ({ slug: torneo }) => records.find(r => r.slug === torneo)!
        );
        const [whole] = buildPlayerStats([player], tournaments, categories);
        expect(
          historialOf(
            own.map(record => ({ ...record, anio: years.get(record.torneo) })),
            categories
          ),
          slug
        ).toEqual(whole.historial);
      }
    });

    it("counts a walkover, an unscored match, a semifinal and a won final per pair", async () => {
      const { records: hugo } = await reads.profile("hugo");
      expect(
        hugo.find(
          record => record.torneo === "agosto" && record.categoria === "Tercera"
        )
      ).toEqual({
        torneo: "agosto",
        categoria: "Tercera",
        companero: "gabi",
        partidos: 4,
        titulos: 1,
        subcampeonatos: 0,
        partidosGanados: 2,
        partidosPerdidos: 1,
        setsGanados: 4,
        setsPerdidos: 2,
        final: true,
        semi: true,
      });
    });
  });

  it("counts a final tied on sets as reached, with no title, win or loss", async () => {
    const { records: dani } = await reads.profile("dani");
    expect(dani.find(record => record.torneo === "octubre")).toEqual({
      torneo: "octubre",
      categoria: "Tercera",
      companero: "caro",
      partidos: 2,
      titulos: 1,
      subcampeonatos: 0,
      partidosGanados: 1,
      partidosPerdidos: 0,
      setsGanados: 3,
      setsPerdidos: 1,
      final: true,
      semi: false,
    });
  });

  it("counts set scores stored as text by number", async () => {
    const { records: ana } = await reads.profile("ana");
    expect(ana.find(record => record.torneo === "anterior")).toEqual({
      torneo: "anterior",
      categoria: "Tercera",
      companero: "hugo",
      partidos: 2,
      titulos: 0,
      subcampeonatos: 1,
      partidosGanados: 1,
      partidosPerdidos: 1,
      setsGanados: 3,
      setsPerdidos: 3,
      final: true,
      semi: true,
    });
  });

  describe("sitemap", () => {
    it("reads what the reference reads", async () => {
      expect(sortedSitemap(await reads.sitemap())).toEqual(
        sortedSitemap(await reference.sitemap())
      );
    });

    it("lists the public players, by name", async () => {
      const { players: slugs } = await reads.sitemap();
      expect(slugs).toEqual(
        publicPlayers(players, records).map(player => player.id)
      );
    });
  });
});

// The pages, end to end over the fixtures: the player, profile, statistics
// and sitemap pages read outlines and then only the records of the period
// shown (issue 16). Over D1 every page of the sitemap must come out as over
// the in-memory reference, and its figures as the domain gives them from the
// tournaments in full (`buildPlayerStats`, `buildAnnualTables`).
describe("the public player and statistics pages over D1", () => {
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

  beforeAll(async () => {
    d1 = sourcesOver(
      createD1ArchivedTournamentRepository(proxy.env.DB),
      createD1PublicReads(proxy.env.DB)
    );
    memory = sourcesOver(inMemoryArchives(records), reference);
    paths = (await listOnDemandPaths(d1, {
      statisticsPublished: true,
    })) as string[];
  });

  it("lists the same players and sitemap paths as the reference", async () => {
    expect(await listPublicPlayers(d1)).toEqual(
      await listPublicPlayers(memory)
    );
    expect(paths).toEqual(
      await listOnDemandPaths(memory, { statisticsPublished: true })
    );
    // Every kind of page is in the sitemap: the player list, profiles with
    // their period pages, and statistics with their category and period pages.
    expect(paths).toEqual(
      expect.arrayContaining([
        "/jugadores/",
        "/jugadores/ana/",
        "/jugadores/ana/2025/",
        "/estadisticas/",
        "/estadisticas/tercera/",
        "/estadisticas/tercera/2026/apertura/",
      ])
    );
  });

  it("resolves every profile and statistics page of the sitemap as the reference and the domain do", async () => {
    // A player's period pages share one profile read, as in a request.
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
    const pages = await Promise.all(paths.map(path => resolve(shared, path)));
    const kinds = new Set<string>();
    for (const [i, path] of paths.entries()) {
      const page = pages[i];
      expect(page, path).not.toMatchObject({ kind: "not-found" });
      expect(page, path).toEqual(await resolve(memory, path));
      // A profile's figures, aggregated per pair, are the record the
      // tournaments in full give.
      if (page && "kind" in page && page.kind === "profile") {
        kinds.add(page.kind);
        const torneos = page.view.torneos.map(
          ({ slug }) => records.find(record => record.slug === slug)!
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
        kinds.add(page.kind);
        const torneos = page.view.torneos.map(
          ({ slug }) => records.find(record => record.slug === slug)!
        );
        expect(page.tables, path).toEqual(
          buildAnnualTables(players, torneos, categories).filter(
            table => table.categoria === page.categoria
          )
        );
      }
    }
    expect([...kinds].sort()).toEqual(["profile", "statistics"]);
  });

  // The diagnostic on /admin/jugadores, over the D1 sources: it looks the
  // pair's players up by slug in the player list, so it must read slugs,
  // not integer ids, from the D1 adapter.
  it("reports hugo, Tercera, in Agosto's Cuarta pair as below his official category", async () => {
    const problems = await listArchivePlayerProblems(d1);
    expect(problems).toEqual([
      {
        slug: "agosto",
        nombre: "Apertura · Regatas",
        problems: [
          "la pareja 14 tiene a hugo jugando en Cuarta, por debajo de su categoría oficial Tercera al 2026-08-10.",
        ],
      },
    ]);
    expect(problems).toEqual(await listArchivePlayerProblems(memory));
  });
});

describe("the D1 adapter's bound-parameter limit", () => {
  it("accepts up to 100 parameters and names the limit beyond", () => {
    expect(() => assertBindable(D1_MAX_BOUND_PARAMETERS)).not.toThrow();
    expect(() => assertBindable(D1_MAX_BOUND_PARAMETERS + 1)).toThrow(
      /at most 100 parameters; this one has 101/
    );
  });

  it("fails loudly when annualFigures would bind more than 100", async () => {
    const slugs = Array.from({ length: 100 }, (_, i) => `torneo-${i}`);
    await expect(
      createD1PublicReads(proxy.env.DB).annualFigures(slugs, "Tercera")
    ).rejects.toThrow(/at most 100 parameters/);
  });
});
