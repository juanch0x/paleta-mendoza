import { describe, expect, it } from "vitest";

import { buildAnnualTables } from "./annual-table.js";
import type {
  ArchivedPareja,
  ArchivedTournament,
} from "./archived-tournament.js";
import type { Player } from "./player.js";
import type { PartidoResuelto } from "./types.js";

const categories = [
  { name: "Primera", sortOrder: 10 },
  { name: "Segunda", sortOrder: 20 },
  { name: "Tercera", sortOrder: 30 },
  { name: "Cuarta", sortOrder: 40 },
];

const enTercera = [{ desde: "2026-01-01", categoria: "Tercera" }] as const;

const player = (
  id: string,
  posicion: "delantero" | "zaguero" = "delantero",
  categorias: Player["categorias"] = enTercera
): Player => ({
  id,
  nombreOficial: id,
  categorias,
  posiciones: [{ anio: 2026, posicion }],
});

const pareja = (
  id: string,
  jugadores: readonly [string, string],
  categoria = "Tercera"
): ArchivedPareja => ({
  id,
  categoria,
  nombre: jugadores.join(" / "),
  jugadores,
});

const won = (
  id: string,
  fase: string,
  fecha: string,
  winner: ArchivedPareja,
  loser: ArchivedPareja
): PartidoResuelto => ({
  id,
  categoria: winner.categoria,
  fase,
  fecha,
  a: { tipo: "pareja", pareja: winner },
  b: { tipo: "pareja", pareja: loser },
  sets: [
    [12, 5],
    [12, 6],
  ],
});

/** A one-category tournament played on `fecha` whose final `winner` wins. */
const tournament = (
  slug: string,
  fecha: string,
  winner: ArchivedPareja,
  loser: ArchivedPareja
): ArchivedTournament => ({
  slug,
  nombre: slug,
  fecha: "Octubre 2026",
  parejas: [winner, loser],
  partidos: [won("1", "final", fecha, winner, loser)],
});

type Tables = ReturnType<typeof buildAnnualTables>;

const table = (
  tables: Tables,
  categoria: string,
  posicion: "delantero" | "zaguero" = "delantero"
) => tables.find(t => t.categoria === categoria && t.posicion === posicion);

const rows = (tables: Tables, categoria: string, posicion?: "zaguero") =>
  table(tables, categoria, posicion)?.filas.map(fila => ({
    id: fila.player.id,
    puesto: fila.puesto,
    titulos: fila.titulos,
    finales: fila.finales,
    partidosGanados: fila.partidosGanados,
    ascendio: fila.ascendio,
  }));

describe("buildAnnualTables", () => {
  it("builds one table per category and position counting titles, finals and wins", () => {
    const players = [
      player("ana"),
      player("beto", "zaguero"),
      player("caro"),
      player("dani", "zaguero"),
    ];
    const ab = pareja("3A-1", ["ana", "beto"]);
    const cd = pareja("3A-2", ["caro", "dani"]);

    const tables = buildAnnualTables(
      players,
      [tournament("t1", "2026-08-01", ab, cd)],
      categories
    );

    expect(tables.map(t => [t.categoria, t.posicion])).toEqual([
      ["Tercera", "delantero"],
      ["Tercera", "zaguero"],
    ]);
    expect(rows(tables, "Tercera")).toEqual([
      {
        id: "ana",
        puesto: 1,
        titulos: 1,
        finales: 1,
        partidosGanados: 1,
        ascendio: false,
      },
      {
        id: "caro",
        puesto: 2,
        titulos: 0,
        finales: 1,
        partidosGanados: 0,
        ascendio: false,
      },
    ]);
  });

  it("keeps an unranked promoted row in the old category and a ranked row in the new one for a player promoted mid-period", () => {
    const promovida = player("ana", "delantero", [
      { desde: "2026-01-01", categoria: "Tercera" },
      { desde: "2026-09-15", categoria: "Segunda" },
    ]);
    const players = [promovida, player("beto"), player("caro")];
    const enTerceraAntes = pareja("3A-1", ["ana", "beto"]);
    const rival = pareja("3A-2", ["caro", "beto"]);
    const enSegunda = pareja("2A-1", ["ana", "beto"], "Segunda");
    const rivalSegunda = pareja("2A-2", ["caro", "beto"], "Segunda");

    const tables = buildAnnualTables(
      players,
      [
        tournament("agosto", "2026-08-01", enTerceraAntes, rival),
        tournament("octubre", "2026-10-01", enSegunda, rivalSegunda),
      ],
      categories
    );

    expect(rows(tables, "Tercera")?.find(r => r.id === "ana")).toMatchObject({
      puesto: undefined,
      titulos: 1,
      ascendio: true,
    });
    expect(rows(tables, "Segunda")?.find(r => r.id === "ana")).toMatchObject({
      puesto: 1,
      titulos: 1,
      ascendio: false,
    });
  });

  it("greys out players promoted out of the table by the end of the period and skips them when ranking", () => {
    const promovido = player("gabi", "zaguero", [
      { desde: "2026-01-01", categoria: "Cuarta" },
      { desde: "2026-10-30", categoria: "Tercera" },
    ]);
    const enCuarta = [{ desde: "2026-01-01", categoria: "Cuarta" }] as const;
    const players = [
      promovido,
      player("ana", "delantero", enCuarta),
      player("beto", "zaguero", enCuarta),
      player("caro", "delantero", enCuarta),
    ];
    const campeones = pareja("4A-1", ["ana", "gabi"], "Cuarta");
    const finalistas = pareja("4A-2", ["caro", "beto"], "Cuarta");
    const septiembre: ArchivedTournament = {
      slug: "septiembre",
      nombre: "septiembre",
      fecha: "Octubre 2026",
      parejas: [campeones, finalistas],
      partidos: [
        won("1", "grupo", "2026-10-02", campeones, finalistas),
        won("2", "final", "2026-10-30", campeones, finalistas),
      ],
    };

    const zagueros = buildAnnualTables(players, [septiembre], categories).find(
      t => t.categoria === "Cuarta" && t.posicion === "zaguero"
    );

    expect(
      zagueros?.filas.map(f => [f.player.id, f.puesto, f.ascendio])
    ).toEqual([
      ["gabi", undefined, true],
      ["beto", 1, false],
    ]);
  });

  it("shows a promoted player normally when the period ends before the promotion", () => {
    const promovido = player("gabi", "zaguero", [
      { desde: "2026-01-01", categoria: "Cuarta" },
      { desde: "2026-10-30", categoria: "Tercera" },
    ]);
    const enCuarta = [{ desde: "2026-01-01", categoria: "Cuarta" }] as const;
    const players = [
      promovido,
      player("ana", "delantero", enCuarta),
      player("beto", "zaguero", enCuarta),
      player("caro", "delantero", enCuarta),
    ];
    const t = tournament(
      "agosto",
      "2026-08-01",
      pareja("4A-1", ["ana", "gabi"], "Cuarta"),
      pareja("4A-2", ["caro", "beto"], "Cuarta")
    );

    const zagueros = buildAnnualTables(players, [t], categories).find(
      t => t.categoria === "Cuarta" && t.posicion === "zaguero"
    );

    expect(
      zagueros?.filas.map(f => [f.player.id, f.puesto, f.ascendio])
    ).toEqual([
      ["gabi", 1, false],
      ["beto", 2, false],
    ]);
  });

  it("lists a player who plays up in no table for that tournament", () => {
    const players = [
      player("ana", "delantero", [
        { desde: "2026-01-01", categoria: "Segunda" },
      ]),
      player("beto", "delantero", [
        { desde: "2026-01-01", categoria: "Segunda" },
      ]),
      player("caro"),
      player("dani", "delantero", [
        { desde: "2026-01-01", categoria: "Segunda" },
      ]),
    ];
    const invitada = pareja("2A-1", ["caro", "beto"], "Segunda");
    const local = pareja("2A-2", ["ana", "dani"], "Segunda");
    const t = tournament("t1", "2026-08-01", invitada, local);

    const tables = buildAnnualTables(players, [t], categories);

    expect(tables.map(t => [t.categoria, t.posicion])).toEqual([
      ["Segunda", "delantero"],
    ]);
    expect(rows(tables, "Segunda")).toEqual([
      expect.objectContaining({ id: "beto", puesto: 1, titulos: 1 }),
      expect.objectContaining({ id: "ana", puesto: 2, finales: 1 }),
      expect.objectContaining({ id: "dani", puesto: 2, finales: 1 }),
    ]);
  });

  it("leaves out players without an official category or position", () => {
    const sinCategoria: Player = { id: "beto", nombreOficial: "beto" };
    const sinPosicion: Player = {
      id: "caro",
      nombreOficial: "caro",
      categorias: enTercera,
    };
    const players = [player("ana"), sinCategoria, sinPosicion, player("dani")];
    const t = tournament(
      "t1",
      "2026-08-01",
      pareja("3A-1", ["ana", "beto"]),
      pareja("3A-2", ["caro", "dani"])
    );

    expect(
      rows(buildAnnualTables(players, [t], categories), "Tercera")?.map(
        r => r.id
      )
    ).toEqual(["ana", "dani"]);
  });

  it("counts a player in their first category and position for a tournament before both were recorded", () => {
    // Gabi's first rows came later (Tercera from 2026-11-01, zaguero from
    // 2027); they hold from the beginning, so the August tournament counts.
    const gabi: Player = {
      id: "gabi",
      nombreOficial: "gabi",
      categorias: [{ desde: "2026-11-01", categoria: "Tercera" }],
      posiciones: [{ anio: 2027, posicion: "zaguero" }],
    };
    const players = [
      player("ana"),
      gabi,
      player("caro"),
      player("dani", "zaguero"),
    ];
    const t = tournament(
      "agosto",
      "2026-08-01",
      pareja("3A-1", ["ana", "gabi"]),
      pareja("3A-2", ["caro", "dani"])
    );

    expect(
      rows(buildAnnualTables(players, [t], categories), "Tercera", "zaguero")
    ).toEqual([
      expect.objectContaining({ id: "gabi", puesto: 1, titulos: 1 }),
      expect.objectContaining({ id: "dani", puesto: 2, finales: 1 }),
    ]);
  });

  it("orders by titles, then finals, then matches won", () => {
    const players = ["ana", "beto", "caro", "dani", "eli", "fede"].map(id =>
      player(id)
    );
    const ab = pareja("3A-1", ["ana", "beto"]);
    const cd = pareja("3A-2", ["caro", "dani"]);
    const ef = pareja("3A-3", ["eli", "fede"]);
    const t: ArchivedTournament = {
      slug: "t1",
      nombre: "t1",
      fecha: "Octubre 2026",
      parejas: [ab, cd, ef],
      partidos: [
        won("1", "grupo", "2026-08-01", ef, ab),
        won("2", "grupo", "2026-08-01", ef, cd),
        won("3", "final", "2026-08-02", cd, ab),
      ],
    };

    // caro: 1 title; ana: 1 final, 0 wins; eli: 0 finals, 2 wins.
    expect(
      rows(buildAnnualTables(players, [t], categories), "Tercera")?.map(
        r => r.id
      )
    ).toEqual(["caro", "dani", "ana", "beto", "eli", "fede"]);
  });
});
