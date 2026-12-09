import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import {
  annualTablesOf,
  buildAnnualTables,
  type AnnualTable,
} from "../../domain/annual-table";
import type { Player } from "../../domain/player";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import {
  createD1ArchivedTournamentRepository,
  createD1CategoryRepository,
  createD1PlayerRepository,
} from "./d1";
import { createInMemoryTournamentRepository } from "./memory";
import type {
  AnnualFigures,
  ArchiveRecord,
  Category,
  PublicTournamentRepository,
} from "./types";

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

/** The rows in a stable order, as the two repositories return them in any. */
const sorted = (figures: AnnualFigures) =>
  [...figures.filas].sort(
    (a, b) =>
      a.jugador.localeCompare(b.jugador) || a.posicion.localeCompare(b.posicion)
  );

/** A table as the page shows it. */
const shown = (tables: AnnualTable[]) =>
  tables.map(table => ({
    posicion: table.posicion,
    filas: table.filas.map(fila => [
      fila.player.id,
      fila.puesto ?? "–",
      fila.titulos,
      fila.finales,
      fila.partidosGanados,
      fila.ascendio,
    ]),
  }));

describe("annual table figures aggregated in D1", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  let d1: PublicTournamentRepository;
  let memory: PublicTournamentRepository;
  let players: Player[];
  let categories: Category[];
  let records: ArchiveRecord[];

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
    for (const sql of SETUP) await proxy.env.DB.prepare(sql).run();
    const repository = createD1ArchivedTournamentRepository(proxy.env.DB);
    players = await createD1PlayerRepository(proxy.env.DB).list();
    categories = await createD1CategoryRepository(proxy.env.DB).list();
    records = await repository.list();
    d1 = repository;
    memory = createInMemoryTournamentRepository(records, players);
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  const tablesOf = (figures: AnnualFigures, categoria: string) =>
    annualTablesOf(
      figures.filas.map(({ jugador, posicion, figures }) => ({
        player: players.find(player => player.id === jugador)!,
        categoria,
        posicion,
        figures,
      })),
      figures.periodEnd,
      categories
    );

  it("counts as the in-memory reference, for every category and set of tournaments", async () => {
    for (const slugs of SLUG_SETS) {
      for (const categoria of [...categories.map(c => c.name), "Quinta"]) {
        const label = `${categoria} over [${slugs.join(", ")}]`;
        const fromD1 = await d1.annualFigures(slugs, categoria);
        const reference = await memory.annualFigures(slugs, categoria);
        expect(sorted(fromD1), label).toEqual(sorted(reference));
        if (reference.filas.length)
          expect(fromD1.periodEnd, label).toBe(reference.periodEnd);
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
          tablesOf(await d1.annualFigures(slugs, name), name),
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
    const figures = await d1.annualFigures(["octubre", "agosto"], "Tercera");
    expect(figures.periodEnd).toBe("2026-10-25");
    expect(shown(tablesOf(figures, "Tercera"))).toEqual([
      {
        posicion: "delantero",
        filas: [
          ["gabi", 1, 1, 2, 2, false],
          ["hugo", 2, 1, 1, 2, false],
          ["caro", 3, 1, 1, 1, false],
          ["ana", 4, 0, 1, 1, false],
        ],
      },
      {
        posicion: "zaguero",
        filas: [
          ["dani", "–", 1, 2, 1, true],
          ["beto", 1, 0, 1, 1, false],
        ],
      },
    ]);
  });

  it("gives a row to the players of a pair without a scored match", async () => {
    const figures = await d1.annualFigures(["agosto"], "Cuarta");
    expect(figures.filas).toEqual([
      {
        jugador: "ines",
        posicion: "zaguero",
        figures: {
          titulos: 0,
          finales: 0,
          partidosGanados: 0,
          partidosPerdidos: 0,
        },
      },
    ]);
  });

  it("counts no undated, unfinished or unknown tournament", async () => {
    expect(
      await d1.annualFigures(["sin-fecha", "en-juego", "no-existe"], "Tercera")
    ).toEqual({ filas: [], periodEnd: undefined });
  });
});
