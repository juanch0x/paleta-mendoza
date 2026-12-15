import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  ArchiveRecord,
  PublishedTournamentRepository,
} from "../../data/repositories/types";
import { tournamentDataResponse } from "./tournament-api";

const pareja = {
  id: "1A-1",
  categoria: "Primera",
  zona: "A",
  nombre: "Ana Díaz / Beto Paz",
  jugadores: ["ana-diaz", "beto-paz"],
};
const regatas = {
  slug: "clausura-regatas-2026",
  nombre: "Clausura · Regatas",
  fecha: "Agosto 2026",
  edition: "Clausura",
  hostClubName: "Regatas",
  clubId: "regatas",
  clubLogo: "/images/clubs/regatas.png",
  alcance: "Fase de grupos",
  parejas: [pareja],
  partidos: [
    {
      id: "1",
      categoria: "Primera",
      fase: "grupo",
      zona: "A",
      fecha: "2026-08-17",
      hora: "18:00",
      sets: [],
      a: { tipo: "pareja", pareja },
      b: { tipo: "label", label: "A definir" },
    },
  ],
} as unknown as ArchiveRecord;

const repository = (
  get: PublishedTournamentRepository["get"]
): { tournaments: PublishedTournamentRepository } => ({
  tournaments: {
    summaries: async () => [],
    summary: async () => undefined,
    get,
  },
});
const sources = repository(async slug =>
  slug === regatas.slug ? regatas : undefined
);

describe("tournamentDataResponse", () => {
  it("answers a finished tournament's pairs and matches with the public cache", async () => {
    const response = await tournamentDataResponse(sources, regatas.slug);

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(
      "application/json; charset=utf-8"
    );
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect(await response.json()).toEqual({
      parejas: regatas.parejas,
      partidos: regatas.partidos,
    });
  });

  it("answers an uncached JSON 404 for an unknown or not finished slug", async () => {
    const response = await tournamentDataResponse(sources, "apertura-nadie");

    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "not-found" });
  });

  describe("when D1 fails", () => {
    let logged: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      logged = vi.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => logged.mockRestore());

    it("answers an uncached 500 with no detail", async () => {
      const failing = repository(async () => {
        throw new Error("D1_ERROR: no such table: matches");
      });

      const response = await tournamentDataResponse(failing, regatas.slug);
      const body = await response.text();

      expect(response.status).toBe(500);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(JSON.parse(body)).toEqual({ error: "unavailable" });
      expect(body).not.toContain("D1_ERROR");
    });
  });
});
