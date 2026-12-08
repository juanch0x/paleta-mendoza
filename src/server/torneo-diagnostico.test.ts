import { describe, expect, it } from "vitest";

import type { PlayerRepository } from "../data/repositories/types";
import type { Player } from "../domain/player";
import { handleTournamentDiagnostics } from "./torneo-diagnostico";

const inMemoryPlayers = (players: Player[]): PlayerRepository => ({
  list: async () => players,
});
const noPlayers = inMemoryPlayers([]);

const configuredEnv = {
  TOURNAMENT_DIAGNOSTICS_TOKEN: "operator-token",
  GOOGLE_SHEETS_SPREADSHEET_ID: "sheet-id",
  GOOGLE_SHEETS_API_KEY: "api-key",
};

const authorizedRequest = () =>
  new Request("https://example.test/api/torneo-diagnostico", {
    headers: { Authorization: "Bearer operator-token" },
  });

/** A Google Sheets batchGet answer: two valid pairs, one played match. */
const sheetsFetch = (async () =>
  Response.json({
    valueRanges: [
      {
        values: [
          ["id", "categoria", "zona", "jugador_1", "jugador_2"],
          ["3A-1", "Tercera", "A", "Ana Ficticia", "Bea Ficticia"],
          ["3A-2", "Tercera", "A", "Carla Ficticia", "Nadie Ficticio"],
        ],
      },
      {
        values: [
          [
            "id",
            "fecha",
            "hora",
            "categoria",
            "fase",
            "zona",
            "pareja_a",
            "pareja_b",
            "sets",
            "nota",
          ],
          [
            "10",
            "2026-09-17",
            "19:00",
            "Tercera",
            "grupo",
            "A",
            "3A-1",
            "3A-2",
            "12-8 12-7",
            "",
          ],
        ],
      },
      {
        values: [
          ["demora_minutos", "mensaje_importante", "actualizado_en"],
          ["15", "", "19:00"],
        ],
      },
    ],
  })) as typeof fetch;

describe("torneo diagnostics endpoint", () => {
  it("fails closed when no production diagnostic token is configured", async () => {
    const response = await handleTournamentDiagnostics({
      env: {},
      request: new Request("https://example.test/api/torneo-diagnostico"),
      players: noPlayers,
    });

    expect(response.status).toBe(404);
  });

  it("fails closed when the Authorization header does not match the token", async () => {
    const response = await handleTournamentDiagnostics({
      env: { TOURNAMENT_DIAGNOSTICS_TOKEN: "operator-token" },
      request: new Request("https://example.test/api/torneo-diagnostico", {
        headers: { Authorization: "Bearer wrong-token" },
      }),
      players: noPlayers,
    });

    expect(response.status).toBe(404);
  });

  it("returns a safe configuration error when the spreadsheet id is missing", async () => {
    const response = await handleTournamentDiagnostics({
      env: { TOURNAMENT_DIAGNOSTICS_TOKEN: "operator-token" },
      request: authorizedRequest(),
      players: noPlayers,
    });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "El diagnóstico del torneo no está configurado.",
    });
  });

  it("runs the name checks against the player repository", async () => {
    const response = await handleTournamentDiagnostics({
      env: configuredEnv,
      request: authorizedRequest(),
      players: inMemoryPlayers([
        { id: "ana-ficticia", nombreOficial: "Ana Ficticia" },
        { id: "bea-ficticia", nombreOficial: "Bea Ficticia" },
        { id: "carla-ficticia", nombreOficial: "Carla Ficticia" },
      ]),
      fetcher: sheetsFetch,
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = (await response.json()) as {
      valid: boolean;
      warnings: { cell: string; rule: string }[];
    };
    expect(body.valid).toBe(true);
    expect(body.warnings).toEqual([
      expect.objectContaining({ cell: "E3", rule: "unknown-player" }),
    ]);
  });

  it("skips the name checks when the player repository fails", async () => {
    const response = await handleTournamentDiagnostics({
      env: configuredEnv,
      request: authorizedRequest(),
      players: { list: () => Promise.reject(new Error("D1 unavailable")) },
      fetcher: sheetsFetch,
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { warnings: unknown[] };
    expect(body.warnings).toEqual([]);
  });
});
