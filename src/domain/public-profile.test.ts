import { describe, expect, it } from "vitest";

import type { ArchivedPareja } from "./archived-tournament.js";
import type { Player } from "./player.js";
import {
  hasPublicProfile,
  publicPlayers,
  publicPlayersAmong,
} from "./public-profile.js";

const pareja = (jugadores: [string, string]) =>
  ({
    id: "3A-1",
    categoria: "Tercera",
    jugadores,
  }) as unknown as ArchivedPareja;

const tournaments = [{ parejas: [pareja(["ana-alfa", "bea-beta"])] }];

const withCategory: Player = {
  id: "carla-gamma",
  nombreOficial: "Carla Gamma",
  categorias: [{ desde: "2026-01-01", categoria: "Tercera" }],
};
const federationOnly: Player = { id: "ana-alfa", nombreOficial: "Ana Alfa" };
const unofficialOnly: Player = {
  id: "dora-delta",
  nombreOficial: "Dora Delta",
  posiciones: [{ anio: 2026, posicion: "zaguero" }],
};

describe("hasPublicProfile", () => {
  it("is public with an official category entry and no tournament", () => {
    expect(hasPublicProfile(withCategory, [])).toBe(true);
  });

  it("is public when the player appears in a federation tournament", () => {
    expect(hasPublicProfile(federationOnly, tournaments)).toBe(true);
  });

  it("is not public with neither a category entry nor a federation tournament", () => {
    expect(hasPublicProfile(unofficialOnly, tournaments)).toBe(false);
  });

  it("treats an empty category history as no category entry", () => {
    expect(
      hasPublicProfile({ ...unofficialOnly, categorias: [] }, tournaments)
    ).toBe(false);
  });
});

describe("publicPlayers", () => {
  it("keeps only public players, in the given order", () => {
    expect(
      publicPlayers([withCategory, unofficialOnly, federationOnly], tournaments)
    ).toEqual([withCategory, federationOnly]);
  });
});

describe("publicPlayersAmong", () => {
  it("keeps the players with a category entry or who played, in the given order", () => {
    const played = new Set(
      tournaments.flatMap(t => t.parejas.flatMap(p => p.jugadores))
    );
    expect(
      publicPlayersAmong([withCategory, unofficialOnly, federationOnly], played)
    ).toEqual([withCategory, federationOnly]);
    expect(
      publicPlayersAmong([withCategory, unofficialOnly], new Set())
    ).toEqual([withCategory]);
  });
});
