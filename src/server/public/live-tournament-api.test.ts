import { afterEach, describe, expect, it, vi } from "vitest";

import { liveTournamentResponse } from "./live-tournament-api";

const sources = (inProgress: () => Promise<unknown>) => ({
  tournaments: {
    inProgress: inProgress as () => Promise<
      { slug: string; nombre: string } | undefined
    >,
  },
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("liveTournamentResponse", () => {
  it("answers the tournament in progress, with the live browser cache only", async () => {
    const response = await liveTournamentResponse(
      sources(async () => ({
        slug: "apertura-villa-emilia-2027",
        nombre: "Apertura · Villa Emilia",
      }))
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(
      "application/json; charset=utf-8"
    );
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=10");
    expect(await response.json()).toEqual({
      tournament: {
        slug: "apertura-villa-emilia-2027",
        nombre: "Apertura · Villa Emilia",
      },
    });
  });

  it("answers null when no tournament is in progress", async () => {
    const response = await liveTournamentResponse(
      sources(async () => undefined)
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ tournament: null });
  });

  it("answers an uncached 500 with no detail when the database fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await liveTournamentResponse(
      sources(async () => {
        throw new Error("D1_ERROR: no such table: tournaments");
      })
    );

    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ error: "unavailable" });
    expect(log).toHaveBeenCalledWith("Live tournament failed to load (Error).");
    expect(body).not.toContain("D1_ERROR");
  });
});
