import { describe, expect, it } from "vitest";

import {
  fetchTournamentData,
  tournamentDataOf,
  tournamentDataPath,
} from "./tournament-data";

const data = { parejas: [], partidos: [] };
const answer =
  (body: unknown, status = 200) =>
  async () =>
    new Response(JSON.stringify(body), { status });

describe("tournamentDataPath", () => {
  it("points at the tournament data endpoint", () => {
    expect(tournamentDataPath("clausura-regatas-2026")).toBe(
      "/api/torneos/clausura-regatas-2026.json"
    );
  });
});

describe("tournamentDataOf", () => {
  it("keeps only the pairs and matches", () => {
    expect(
      tournamentDataOf({ parejas: [], partidos: [], nombre: "x" } as never)
    ).toEqual(data);
  });
});

describe("fetchTournamentData", () => {
  it("returns the pairs and matches of a 200 answer", async () => {
    expect(await fetchTournamentData("/x.json", answer(data))).toEqual(data);
  });

  it("fails on a 404 or a 500", async () => {
    await expect(
      fetchTournamentData("/x.json", answer({ error: "not-found" }, 404))
    ).rejects.toThrow("404");
    await expect(
      fetchTournamentData("/x.json", answer({ error: "unavailable" }, 500))
    ).rejects.toThrow("500");
  });

  it("fails on an answer without pairs and matches", async () => {
    await expect(
      fetchTournamentData("/x.json", answer({ parejas: [] }))
    ).rejects.toThrow("unexpected shape");
  });

  it("fails when the network fails", async () => {
    await expect(
      fetchTournamentData("/x.json", async () => {
        throw new TypeError("Failed to fetch");
      })
    ).rejects.toThrow("Failed to fetch");
  });
});
