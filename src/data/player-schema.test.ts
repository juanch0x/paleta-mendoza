import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { playerSchema } from "./player-schema.js";

const record = (categorias: unknown) => ({
  id: "ana-alfa",
  nombreOficial: "Ana Alfa",
  categorias,
  posiciones: [{ anio: 2026, posicion: "delantero" }],
});

const errorsOf = (value: unknown) =>
  playerSchema.safeParse(value).error?.issues.map(issue => issue.message) ?? [];

describe("playerSchema", () => {
  it("accepts a history of official categories with distinct dates", () => {
    expect(
      errorsOf(
        record([
          { desde: "2026-01-01", categoria: "Tercera" },
          { desde: "2026-08-28", categoria: "Segunda" },
        ])
      )
    ).toEqual([]);
  });

  it("rejects a category name that is not in the category list", () => {
    expect(
      errorsOf(record([{ desde: "2026-01-01", categoria: "Tecera" }]))
    ).toEqual([
      "La categoría no es oficial. Las categorías oficiales son: Primera, Segunda, Tercera, Cuarta.",
    ]);
  });

  it("rejects two category entries with the same desde", () => {
    expect(
      errorsOf(
        record([
          { desde: "2026-01-01", categoria: "Tercera" },
          { desde: "2026-01-01", categoria: "Segunda" },
        ])
      )
    ).toEqual(["Hay más de una categoría desde la misma fecha."]);
  });

  it("accepts every player file in the registry", () => {
    const directory = path.resolve("src/data/jugadores");
    const invalid = readdirSync(directory).filter(
      file =>
        !playerSchema.safeParse(
          JSON.parse(readFileSync(path.join(directory, file), "utf8"))
        ).success
    );

    expect(invalid).toEqual([]);
  });
});
