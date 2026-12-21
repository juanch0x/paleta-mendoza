import { describe, expect, it } from "vitest";

import { filterPlayerList, filterPlayers, NOT_LOADED } from "./player-search";

const players = [
  { id: "ana-gomez", nombreOficial: "Ana Gómez" },
  { id: "bruno-nunez", nombreOficial: "Bruno Núñez" },
  { id: "carla-diaz", nombreOficial: "Carla Díaz" },
];

const ids = (query: string) => filterPlayers(players, query).map(p => p.id);

describe("filterPlayers", () => {
  it("finds a player whose name has accents when typed without them", () => {
    expect(ids("nunez")).toEqual(["bruno-nunez"]);
  });

  it("ignores case and accents typed in the query", () => {
    expect(ids("DÍAZ")).toEqual(["carla-diaz"]);
  });

  it("matches part of a name and ignores surrounding spaces", () => {
    expect(ids("  go ")).toEqual(["ana-gomez"]);
  });

  it("returns every player when the query is blank", () => {
    expect(ids("   ")).toEqual(["ana-gomez", "bruno-nunez", "carla-diaz"]);
  });
});

describe("filterPlayerList", () => {
  const list = [
    {
      id: "ana-gomez",
      nombreOficial: "Ana Gómez",
      categoryId: "primera",
      posicion: "delantero" as const,
    },
    {
      id: "bruno-nunez",
      nombreOficial: "Bruno Núñez",
      categoryId: "segunda",
      posicion: "zaguero" as const,
    },
    { id: "carla-diaz", nombreOficial: "Carla Díaz", categoryId: "primera" },
    {
      id: "dario-sosa",
      nombreOficial: "Darío Sosa",
      posicion: "zaguero" as const,
    },
  ];
  const all = { query: "", categoryId: "", posicion: "" };
  const listed = (filters: Partial<typeof all>) =>
    filterPlayerList(list, { ...all, ...filters }).map(p => p.id);

  it("lists only players in the chosen category", () => {
    expect(listed({ categoryId: "primera" })).toEqual([
      "ana-gomez",
      "carla-diaz",
    ]);
  });

  it("lists only players in the chosen position", () => {
    expect(listed({ posicion: "zaguero" })).toEqual([
      "bruno-nunez",
      "dario-sosa",
    ]);
  });

  it("lists only players without a category under Sin cargar", () => {
    expect(listed({ categoryId: NOT_LOADED })).toEqual(["dario-sosa"]);
  });

  it("lists only players without a position under Sin cargar", () => {
    expect(listed({ posicion: NOT_LOADED })).toEqual(["carla-diaz"]);
  });

  it("combines category, position and name", () => {
    expect(
      listed({ query: "ana", categoryId: "primera", posicion: "delantero" })
    ).toEqual(["ana-gomez"]);
    expect(
      listed({ query: "carla", categoryId: "primera", posicion: "delantero" })
    ).toEqual([]);
  });

  it("lists everyone again when the filters are cleared", () => {
    expect(listed({})).toEqual([
      "ana-gomez",
      "bruno-nunez",
      "carla-diaz",
      "dario-sosa",
    ]);
  });
});
