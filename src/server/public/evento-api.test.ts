import { describe, expect, it, vi } from "vitest";

import { createInMemoryEventoRepository } from "../../data/repositories/memory";
import type { PublishedEventoRepository } from "../../data/repositories/types";
import { isTournamentData } from "../../data/tournament-data";
import { STORED_EVENTOS } from "../../tests/evento-fixtures";
import { LIVE_CACHE_CONTROL, PUBLIC_CACHE_CONTROL } from "./cache";
import { tournamentDataResponse } from "./tournament-api";
import { resolveTournamentShell } from "./tournaments";

// `/api/eventos/<slug>.json` and the evento pages' shell (issue 34): the
// torneo resolvers over the evento repository.

const sources = {
  tournaments: createInMemoryEventoRepository(STORED_EVENTOS),
};

describe("/api/eventos/<slug>.json", () => {
  it("serves a finished evento with its categories, cached for a minute", async () => {
    const response = await tournamentDataResponse(sources, "copa-verano");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe(PUBLIC_CACHE_CONTROL);
    const body = (await response.json()) as Record<string, unknown>;
    expect(isTournamentData(body)).toBe(true);
    expect(body.categorias).toEqual([
      { nombre: "Goma", puntuacion: { mejorDe: 1, tantos: [21] } },
      { nombre: "Primera", puntuacion: { mejorDe: 3, tantos: [12, 12, 7] } },
    ]);
    expect(body.status).toBeUndefined();
  });

  it("serves an evento in progress with its delay and notice, for 10 seconds", async () => {
    const response = await tournamentDataResponse(sources, "torneo-otono");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe(LIVE_CACHE_CONTROL);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.status).toEqual({
      delayMinutes: 15,
      notice: "Se juega en la cancha 2",
      noticeUpdatedAt: "2027-03-07T13:00:00.000Z",
    });
  });

  it.each(["borrador", "no-existe"])(
    "answers an uncached 404 for %s",
    async slug => {
      const response = await tournamentDataResponse(sources, slug);
      expect(response.status).toBe(404);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual({ error: "not-found" });
    }
  );

  it("answers an uncached 500 with no detail when D1 fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failing: PublishedEventoRepository = {
      ...sources.tournaments,
      get: () => Promise.reject(new Error("D1_ERROR: secret")),
    };
    const response = await tournamentDataResponse(
      { tournaments: failing },
      "copa-verano"
    );
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("secret");
  });
});

describe("evento page shell", () => {
  it("reads the evento's summary for the header", async () => {
    const page = await resolveTournamentShell(sources, "copa-verano");
    expect(page).toMatchObject({
      kind: "shell",
      summary: {
        nombre: "Copa Verano",
        hostClubName: "Gimnasia y Esgrima",
        inProgress: false,
      },
    });
  });

  it.each(["borrador", "no-existe"])("%s is not found", async slug => {
    expect(await resolveTournamentShell(sources, slug)).toEqual({
      kind: "not-found",
    });
  });
});
