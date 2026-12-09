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
import { createMigratedLocalD1 } from "../../tests/local-d1";
import {
  createD1ArchivedTournamentRepository,
  createD1CategoryRepository,
  createD1PlayerRepository,
  createD1PublicReads,
} from "./d1";
import { createInMemoryPublicReads } from "./memory";
import type {
  ArchiveRecord,
  Category,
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
// - ines: Cuarta, playing up in Octubre's Tercera (not counted); her Cuarta
//   pair has no scored match and still gives her a row.
// Matches: a three-set win, a manually entered walkover ([12,0],[12,0]), a
// match tied on sets, an unscored match, an unscored final (reached, no
// title) and a final against an undecided side (not reached).
const SETUP = [
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/images/clubs/regatas.png')",
  "INSERT INTO players (id, slug, name) VALUES (1, 'ana', 'Ana Díaz'), (2, 'beto', 'Beto Paz'), (3, 'caro', 'Caro Sosa'), (4, 'dani', 'Dani Gil'), (5, 'eva', 'Eva Ruiz'), (6, 'fede', 'Fede Luna'), (7, 'gabi', 'Gabi Ríos'), (8, 'hugo', 'Hugo Vera'), (9, 'ines', 'Inés Mora')",
  "INSERT INTO player_categories (player_id, since, category_id) VALUES " +
    "(1, '2025-01-01', 'tercera'), (2, '2025-01-01', 'tercera'), " +
    "(3, '2025-01-01', 'cuarta'), (3, '2026-09-01', 'tercera'), " +
    "(4, '2026-01-01', 'tercera'), (4, '2026-10-20', 'segunda'), " +
    "(6, '2025-01-01', 'tercera'), (7, '2027-01-01', 'tercera'), " +
    "(8, '2020-01-01', 'tercera'), (9, '2025-01-01', 'cuarta')",
  "INSERT INTO player_positions (player_id, year, position) VALUES " +
    "(1, 2025, 'delantero'), (2, 2026, 'zaguero'), (3, 2024, 'delantero'), " +
    "(4, 2026, 'zaguero'), (5, 2026, 'delantero'), (7, 2027, 'delantero'), " +
    "(8, 2020, 'delantero'), (9, 2025, 'zaguero')",
  "INSERT INTO tournaments (id, slug, name, club_id, status) VALUES " +
    "(1, 'agosto', 'Apertura · Regatas', 'regatas', 'finished'), " +
    "(2, 'octubre', 'Clausura · Regatas', 'regatas', 'finished'), " +
    "(3, 'sin-fecha', 'Clausura · Regatas', 'regatas', 'finished'), " +
    "(4, 'en-juego', 'Apertura · Regatas', 'regatas', 'in_progress'), " +
    "(5, 'anterior', 'Clausura · Regatas', 'regatas', 'finished')",
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES " +
    "(10, 1, 'tercera', 'A', 1, 2), (11, 1, 'tercera', 'A', 3, 4), " +
    "(12, 1, 'tercera', 'A', 5, 6), (13, 1, 'tercera', 'A', 7, 8), " +
    "(14, 1, 'cuarta', NULL, 9, 8), " +
    "(20, 2, 'tercera', NULL, 3, 4), (21, 2, 'tercera', NULL, 1, 7), " +
    "(22, 2, 'tercera', NULL, 2, 9), " +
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
    "(3, 'tercera', 'final', 1, NULL, NULL, '[[12,0],[12,0]]', 30, 31), " +
    "(4, 'tercera', 'final', 1, NULL, '2026-12-01T21:00', '[[12,1],[12,1]]', 40, 41), " +
    "(5, 'tercera', 'final', 1, NULL, '2025-11-20T21:00', '[[12,9],[9,12],[7,6]]', 51, 50)",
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
