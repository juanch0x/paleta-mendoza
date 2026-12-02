import { describe, expect, it } from "vitest";

import { buildStandings } from "../domain/standings.js";
import { FEDERATION_SCORING_RULE } from "../domain/parse-sets.js";
import { loadActiveTournament } from "./active-tournament.js";
import { fetchCsv, type FetchLike } from "./fetch-csv.js";
import { loadTournamentStatus } from "./tournament-status.js";

const parejasCsv = `id,categoria,zona,jugador_1,jugador_2
3A-1,Tercera,A,Fabián Tello,Diego Berna
3B-1,Tercera,B,Bautista Latuf,Ignacio Corso
3B-2,Tercera,B,Juan Portugal,Martín Guerra`;

const partidosCsv = `id,fecha,hora,categoria,fase,zona,pareja_a,pareja_b,sets,nota
30,2026-08-17,19:00,Tercera,grupo,B,3B-1,3B-2,12-8 12-9,
40,2026-08-27,20:30,Tercera,semi,,3A-1,3B-1,12-9 8-12 6-7,
42,2026-08-28,19:30,Tercera,final,,G:40,3B-2,,`;

const source = {
  parejasUrl: "https://example.test/parejas.csv",
  partidosUrl: "https://example.test/partidos.csv",
};

const successfulFetch: FetchLike = async url => ({
  ok: true,
  status: 200,
  text: async () => (url === source.parejasUrl ? parejasCsv : partidosCsv),
});

describe("loadActiveTournament", () => {
  it("runs the published CSVs through parsing and recursive resolution", async () => {
    const torneo = await loadActiveTournament(
      source,
      FEDERATION_SCORING_RULE,
      successfulFetch
    );
    const final = torneo.partidos.find(partido => partido.id === "42")!;
    const zonaB = torneo.parejas.filter(pareja => pareja.zona === "B");
    const partidosGrupoB = torneo.partidos.filter(
      partido => partido.fase === "grupo" && partido.zona === "B"
    );

    expect(final.a).toEqual({
      tipo: "pareja",
      pareja: expect.objectContaining({ id: "3B-1" }),
    });
    expect(final.sets).toEqual([]);
    expect(
      buildStandings(zonaB, partidosGrupoB).map(row => row.pareja.id)
    ).toEqual(["3B-1", "3B-2"]);
  });
});

describe("loadActiveTournament with a mistyped result", () => {
  const rows = (...lines: string[]) =>
    `id,fecha,hora,categoria,fase,zona,pareja_a,pareja_b,sets,nota\n${lines.join("\n")}`;
  const load = (partidos: string, rule = FEDERATION_SCORING_RULE) =>
    loadActiveTournament(source, rule, async url => ({
      ok: true,
      status: 200,
      text: async () => (url === source.parejasUrl ? parejasCsv : partidos),
    }));

  it("flags only the bad match and keeps the raw value", async () => {
    const torneo = await load(
      rows(
        "30,2026-08-17,19:00,Tercera,grupo,B,3B-1,3B-2,12-8 12-9,",
        "31,2026-08-18,19:00,Tercera,grupo,B,3B-1,3B-2,12-9,",
        "32,2026-08-19,19:00,Tercera,grupo,B,3B-1,3B-2,12-10 8-12 7-5,"
      )
    );
    const [ok, bad, tiebreak] = torneo.partidos;

    expect(bad.resultadoInvalido).toMatchObject({ raw: "12-9" });
    expect(bad.sets).toEqual([]);
    expect(ok.resultadoInvalido).toBeUndefined();
    expect(tiebreak.resultadoInvalido).toBeUndefined();
    expect(tiebreak.sets).toHaveLength(3);
  });

  it("treats a reference to an invalid match as unresolved", async () => {
    const torneo = await load(
      rows(
        "40,,,Tercera,semi,,3B-1,3B-2,12-9,",
        "42,,,Tercera,final,,G:40,3B-2,,"
      )
    );
    expect(torneo.partidos[1].a).toEqual({
      tipo: "label",
      label: "Ganador semi 40",
    });
  });

  it("flags single-set results by the event rule", async () => {
    const rule = { mejorDe: 1, tantos: [21] };
    const torneo = await load(
      rows(
        "1,,,Tercera,grupo,B,3B-1,3B-2,21-15,",
        "2,,,Tercera,grupo,B,3B-1,3B-2,0-21,",
        "3,,,Tercera,grupo,B,3B-1,3B-2,21-20,",
        "4,,,Tercera,grupo,B,3B-1,3B-2,22-20,",
        "5,,,Tercera,grupo,B,3B-1,3B-2,21-21,",
        "6,,,Tercera,grupo,B,3B-1,3B-2,2115,",
        "7,,,Tercera,grupo,B,3B-1,3B-2,21-15 21-10,"
      ),
      rule
    );
    expect(torneo.partidos.map(p => Boolean(p.resultadoInvalido))).toEqual([
      false,
      false,
      false,
      true,
      true,
      true,
      true,
    ]);
  });

  it("still fails the load on structural errors", async () => {
    await expect(
      load(rows("1,27-08-2026,,Tercera,grupo,B,3B-1,3B-2,12-9 12-8,"))
    ).rejects.toThrow("Fecha inválida");
    await expect(
      load(
        rows(
          "1,,,Tercera,grupo,B,3B-1,3B-2,,",
          "1,,,Tercera,grupo,B,3B-1,3B-2,,"
        )
      )
    ).rejects.toThrow("id duplicado 1");
  });
});

describe("fetchCsv", () => {
  it("surfaces failed HTTP responses", async () => {
    const failedFetch: FetchLike = async () => ({
      ok: false,
      status: 503,
      text: async () => "",
    });

    await expect(
      fetchCsv("https://example.test/unavailable.csv", failedFetch)
    ).rejects.toThrow("respondió 503");
  });

  it("surfaces network failures", async () => {
    const offlineFetch: FetchLike = async () => {
      throw new Error("offline");
    };

    await expect(
      fetchCsv("https://example.test/offline.csv", offlineFetch)
    ).rejects.toThrow("No se pudo descargar");
  });
});

describe("loadTournamentStatus", () => {
  it("loads a valid optional status sheet", async () => {
    const status = await loadTournamentStatus(
      "https://example.test/estado.csv",
      async () => ({
        ok: true,
        status: 200,
        text: async () =>
          "demora_minutos,mensaje_importante,actualizado_en\n30,Llegar con anticipación,19:42",
      })
    );

    expect(status).toEqual({
      delayMinutes: 30,
      importantMessage: "Llegar con anticipación",
      updatedAt: "19:42",
    });
  });

  it("falls back to no status when the optional sheet cannot be loaded", async () => {
    await expect(
      loadTournamentStatus("https://example.test/estado.csv", async () => ({
        ok: false,
        status: 503,
        text: async () => "",
      }))
    ).resolves.toBeUndefined();
  });
});
