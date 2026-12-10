import { describe, expect, it } from "vitest";

import { createInMemoryPublicReads } from "../../data/repositories/memory";
import { inMemoryArchives } from "../../tests/in-memory-archives";
import type { ArchiveRecord, Category } from "../../data/repositories/types";
import type { ArchivedPareja } from "../../domain/archived-tournament";
import type { Player } from "../../domain/player";
import { listArchivePlayerProblems } from "./archive-player-problems";
import type { PublicSources } from "./pages";

const categories: Category[] = [
  { id: "primera", name: "Primera", sortOrder: 10 },
  { id: "segunda", name: "Segunda", sortOrder: 20 },
  { id: "tercera", name: "Tercera", sortOrder: 30 },
];

const enCategoria = (id: string, categoria: string): Player => ({
  id,
  nombreOficial: id,
  categorias: [{ desde: "2026-01-01", categoria }],
});

const pareja = (id: string, jugadores: [string, string]): ArchivedPareja => ({
  id,
  categoria: "Tercera",
  nombre: jugadores.join(" / "),
  jugadores,
});

/** A Tercera archive whose only match is the final, on 2026-10-10. */
const archive = (
  slug: string,
  jugadores: [[string, string], [string, string]]
): ArchiveRecord => {
  const a = pareja("3A-1", jugadores[0]);
  const b = pareja("3A-2", jugadores[1]);
  return {
    slug,
    nombre: `Clausura ${slug}`,
    fecha: "Octubre",
    edition: "Clausura",
    hostClubName: "Club",
    clubId: "regatas",
    alcance: "Federación",
    parejas: [a, b],
    partidos: [
      {
        id: "1",
        categoria: "Tercera",
        fase: "final",
        fecha: "2026-10-10",
        a: { tipo: "pareja", pareja: a },
        b: { tipo: "pareja", pareja: b },
        sets: [
          [12, 5],
          [12, 6],
        ],
      },
    ],
  } as ArchiveRecord;
};

/** In-memory repositories, like the D1 ones the page reads. */
const sourcesWith = (
  players: Player[],
  archives: ArchiveRecord[]
): PublicSources => ({
  players: { list: async () => players },
  categories: { list: async () => categories },
  archives: inMemoryArchives(archives),
  pages: createInMemoryPublicReads({ records: archives, players, categories }),
});

const tercera = ["ana", "bea", "carla", "dora"].map(id =>
  enCategoria(id, "Tercera")
);

describe("listArchivePlayerProblems", () => {
  it("reports nothing when every pair has known players in their category", async () => {
    const sources = sourcesWith(tercera, [
      archive("ok", [
        ["ana", "bea"],
        ["carla", "dora"],
      ]),
    ]);

    expect(await listArchivePlayerProblems(sources)).toEqual([]);
  });

  it("reports an archived pair that references a player missing from the registry", async () => {
    const sources = sourcesWith(tercera, [
      archive("desconocido", [
        ["ana", "nadie"],
        ["carla", "dora"],
      ]),
    ]);

    expect(await listArchivePlayerProblems(sources)).toEqual([
      {
        slug: "desconocido",
        nombre: "Clausura desconocido",
        problems: ["la pareja 3A-1 referencia al jugador desconocido nadie."],
      },
    ]);
  });

  it("reports a player who plays below their official category on the tournament date", async () => {
    const players = tercera.map(player =>
      player.id === "bea" ? enCategoria("bea", "Segunda") : player
    );
    const sources = sourcesWith(players, [
      archive("debajo", [
        ["ana", "bea"],
        ["carla", "dora"],
      ]),
    ]);

    expect(await listArchivePlayerProblems(sources)).toEqual([
      {
        slug: "debajo",
        nombre: "Clausura debajo",
        problems: [
          "la pareja 3A-1 tiene a bea jugando en Tercera, por debajo de su categoría oficial Segunda al 2026-10-10.",
        ],
      },
    ]);
  });

  it("lists only the tournaments with problems, in archive order", async () => {
    const sources = sourcesWith(tercera, [
      archive("primero", [
        ["ana", "nadie"],
        ["carla", "dora"],
      ]),
      archive("sin-problemas", [
        ["ana", "bea"],
        ["carla", "dora"],
      ]),
      archive("tercero", [
        ["ana", "bea"],
        ["carla", "otro"],
      ]),
    ]);

    expect(
      (await listArchivePlayerProblems(sources)).map(item => item.slug)
    ).toEqual(["primero", "tercero"]);
  });
});
