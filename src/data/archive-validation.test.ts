import { describe, expect, it } from "vitest";

import {
  findArchiveProblems,
  type ArchiveToValidate,
} from "./archive-validation.js";
import { listStaticCategories } from "./repositories/static.js";
import { FEDERATION_SCORING_RULE } from "../domain/parse-sets.js";
import type { Player } from "../domain/player.js";

const enSegunda = (id: string): Player => ({
  id,
  nombreOficial: id,
  categorias: [{ desde: "2026-01-01", categoria: "Segunda" }],
});

const players = ["ana", "beto", "caro", "dani"].map(enSegunda);

/** A one-category archive whose only match is the final, on 2026-09-10. */
const archive = (categoria: string): ArchiveToValidate => ({
  slug: "prueba-2026",
  nombre: "Prueba",
  parejas: [
    { id: "2A-1", categoria, jugadores: ["ana", "beto"] },
    { id: "2A-2", categoria, jugadores: ["caro", "dani"] },
  ],
  partidos: [
    {
      id: "1",
      categoria,
      fase: "final",
      fecha: "2026-09-10",
      sets: [
        [12, 5],
        [12, 6],
      ],
    },
  ],
});

const problems = (
  tournament: ArchiveToValidate,
  registry: readonly Player[] = players
) =>
  findArchiveProblems(
    tournament,
    { players: registry, categories: listStaticCategories() },
    FEDERATION_SCORING_RULE
  );

describe("findArchiveProblems", () => {
  it("finds no problem in an archive with official categories", () => {
    expect(problems(archive("Segunda"))).toEqual([]);
  });

  it("reports a category of the archive that is not in the category list", () => {
    expect(problems(archive("Segnda"))).toContain(
      "la categoría Segnda no es una categoría oficial."
    );
  });

  it("reports a player whose category history names a category not in the category list", () => {
    const withTypo = players.map(player =>
      player.id === "ana"
        ? {
            ...player,
            categorias: [
              { desde: "2026-01-01", categoria: "Segunda" },
              { desde: "2026-08-01", categoria: "Tecera" },
            ],
          }
        : player
    );

    expect(problems(archive("Segunda"), withTypo)).toEqual([
      "el jugador ana tiene la categoría Tecera desde el 2026-08-01, que no es una categoría oficial.",
    ]);
  });

  it("checks an older tournament against a first category recorded later: the first row holds from the beginning", () => {
    // Ana's only row says Primera from 2026-12-01; the final is on 2026-09-10.
    const registry = players.map(player =>
      player.id === "ana"
        ? {
            ...player,
            categorias: [{ desde: "2026-12-01", categoria: "Primera" }],
          }
        : player
    );

    expect(problems(archive("Segunda"), registry)).toEqual([
      "la pareja 2A-1 tiene a ana jugando en Segunda, por debajo de su categoría oficial Primera al 2026-09-10.",
    ]);
  });
});
