import { describe, expect, it } from "vitest";

import { listStaticCategories } from "../data/repositories/static.js";
import type { Player } from "./player.js";
import {
  buildOfficialProfile,
  categoryHistory,
  categoryOn,
  describeCategoryChange,
  positionIn,
} from "./player-official.js";

const categories = [
  { name: "Primera", sortOrder: 10 },
  { name: "Segunda", sortOrder: 20 },
  { name: "Tercera", sortOrder: 30 },
  { name: "Cuarta", sortOrder: 40 },
];

const promoted: Player = {
  id: "ana-alfa",
  nombreOficial: "Ana Alfa",
  categorias: [
    { desde: "2026-01-01", categoria: "Tercera" },
    { desde: "2026-09-15", categoria: "Segunda" },
  ],
};

describe("categoryOn", () => {
  it("returns the latest entry starting on or before the date", () => {
    expect(categoryOn(promoted, "2026-09-14")?.categoria).toBe("Tercera");
    expect(categoryOn(promoted, "2026-09-15")?.categoria).toBe("Segunda");
    expect(categoryOn(promoted, "2026-12-01")).toEqual({
      desde: "2026-09-15",
      categoria: "Segunda",
    });
  });

  it("holds the first entry from the beginning: before its date too", () => {
    expect(categoryOn(promoted, "2025-12-31")).toEqual({
      desde: "2026-01-01",
      categoria: "Tercera",
    });
    expect(categoryOn(promoted, "2019-03-01")?.categoria).toBe("Tercera");
    // Unordered entries: the earliest one holds before all of them.
    expect(
      categoryOn(
        { ...promoted, categorias: [...promoted.categorias!].reverse() },
        "2025-06-01"
      )?.categoria
    ).toBe("Tercera");
  });

  it("has no category without entries", () => {
    expect(
      categoryOn({ id: "beto-beta", nombreOficial: "Beto Beta" }, "2026-05-01")
    ).toBeUndefined();
  });
});

describe("positionIn", () => {
  const changed: Player = {
    id: "ana-alfa",
    nombreOficial: "Ana Alfa",
    // Unordered on purpose.
    posiciones: [
      { anio: 2028, posicion: "delantero" },
      { anio: 2025, posicion: "zaguero" },
    ],
  };

  it("returns the latest row on or before the year: a row holds from its year on", () => {
    expect(positionIn(changed, 2025)?.posicion).toBe("zaguero");
    expect(positionIn(changed, 2027)).toEqual({
      anio: 2025,
      posicion: "zaguero",
    });
    expect(positionIn(changed, 2028)?.posicion).toBe("delantero");
    expect(positionIn(changed, 2030)?.posicion).toBe("delantero");
  });

  it("holds the first row from the beginning: before its year too", () => {
    expect(positionIn(changed, 2024)).toEqual({
      anio: 2025,
      posicion: "zaguero",
    });
    expect(positionIn(changed, 2015)?.posicion).toBe("zaguero");
  });

  it("has no position without rows", () => {
    expect(
      positionIn({ id: "beto-beta", nombreOficial: "Beto Beta" }, 2026)
    ).toBeUndefined();
  });
});

describe("buildOfficialProfile", () => {
  const withPosition: Player = {
    ...promoted,
    posiciones: [
      { anio: 2025, posicion: "zaguero" },
      { anio: 2026, posicion: "delantero" },
    ],
  };

  it("shows the category in effect on the reference date and the position for its year", () => {
    const profile = buildOfficialProfile(
      withPosition,
      "2026-11-23",
      categories
    );

    expect(profile.categoria?.categoria).toBe("Segunda");
    expect(profile.posicion).toEqual({
      anio: 2026,
      posicion: "delantero",
    });
  });

  it("works for a player without category or position", () => {
    const profile = buildOfficialProfile(
      { id: "beto-beta", nombreOficial: "Beto Beta" },
      "2026-11-23",
      categories
    );

    expect(profile).toMatchObject({
      categoria: undefined,
      posicion: undefined,
    });
  });

  it("lists category changes during the reference year, with the previous category and the derived change", () => {
    const player: Player = {
      ...promoted,
      categorias: [
        { desde: "2025-03-01", categoria: "Cuarta" },
        { desde: "2026-01-01", categoria: "Tercera" },
        { desde: "2026-09-15", categoria: "Segunda" },
      ],
    };

    expect(
      buildOfficialProfile(player, "2026-11-23", categories).cambios
    ).toEqual([
      {
        desde: "2026-01-01",
        anterior: "Cuarta",
        categoria: "Tercera",
        cambio: "ascenso",
      },
      {
        desde: "2026-09-15",
        anterior: "Tercera",
        categoria: "Segunda",
        cambio: "ascenso",
      },
    ]);
    expect(
      buildOfficialProfile(promoted, "2026-11-23", categories).cambios
    ).toEqual([
      {
        desde: "2026-09-15",
        anterior: "Tercera",
        categoria: "Segunda",
        cambio: "ascenso",
      },
    ]);
  });

  it("marks a move to a lower category as a descenso", () => {
    const demoted: Player = {
      ...promoted,
      categorias: [
        { desde: "2026-01-01", categoria: "Segunda" },
        { desde: "2026-06-01", categoria: "Tercera" },
      ],
    };

    expect(
      buildOfficialProfile(demoted, "2026-11-23", categories).cambios
    ).toMatchObject([{ anterior: "Segunda", cambio: "descenso" }]);
  });

  it("leaves out changes after the reference date", () => {
    expect(
      buildOfficialProfile(promoted, "2026-09-14", categories).cambios
    ).toEqual([]);
  });
});

describe("categoryHistory", () => {
  it("derives the change of each entry from the previous one, oldest first", () => {
    const player: Player = {
      ...promoted,
      categorias: [
        { desde: "2026-09-15", categoria: "Segunda" },
        { desde: "2026-01-01", categoria: "Cuarta" },
        { desde: "2027-03-01", categoria: "Tercera" },
      ],
    };

    expect(
      categoryHistory(player, categories).map(entry => [
        entry.desde,
        entry.anterior,
        entry.cambio,
      ])
    ).toEqual([
      ["2026-01-01", undefined, "none"],
      ["2026-09-15", "Cuarta", "ascenso"],
      ["2027-03-01", "Segunda", "descenso"],
    ]);
  });
});

describe("describeCategoryChange", () => {
  it.each([
    ["ascenso", "Desde el 28/08/2026: de Tercera a Segunda (ascenso)"],
    ["descenso", "Desde el 28/08/2026: de Tercera a Segunda (descenso)"],
    ["none", "Desde el 28/08/2026: de Tercera a Segunda"],
  ] as const)("labels a change marked %s", (cambio, label) => {
    expect(
      describeCategoryChange({
        desde: "2026-08-28",
        anterior: "Tercera",
        categoria: "Segunda",
        cambio,
      })
    ).toBe(label);
  });
});

describe("profile category changes of the registry players", () => {
  // Category histories of three real promotions, as imported into D1.
  const promotedOn = (
    id: string,
    from: string,
    to: string,
    desde: string
  ): Player => ({
    id,
    nombreOficial: id,
    categorias: [
      { desde: "2026-01-01", categoria: from },
      { desde, categoria: to },
    ],
  });
  const registry = [
    promotedOn("bautista-latuf", "Tercera", "Segunda", "2026-08-28"),
    promotedOn("gabriel-fernandez", "Cuarta", "Tercera", "2026-10-30"),
    promotedOn("isaias-fernandez", "Cuarta", "Tercera", "2026-11-25"),
  ];
  const profileOf = (id: string) =>
    buildOfficialProfile(
      registry.find(player => player.id === id)!,
      "2026-12-31",
      listStaticCategories()
    );

  it.each([
    ["bautista-latuf", "Desde el 28/08/2026: de Tercera a Segunda (ascenso)"],
    ["gabriel-fernandez", "Desde el 30/10/2026: de Cuarta a Tercera (ascenso)"],
    ["isaias-fernandez", "Desde el 25/11/2026: de Cuarta a Tercera (ascenso)"],
  ])("labels the promotion of %s", (id, label) => {
    expect(profileOf(id).cambios.map(describeCategoryChange)).toEqual([label]);
  });
});
