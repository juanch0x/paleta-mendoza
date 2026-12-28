import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createD1EventoRepository } from "../data/repositories/d1-eventos";
import {
  isTournamentData,
  type TournamentPayload,
} from "../data/tournament-data";
import { buildStandings } from "../domain/standings";
import type { Participante } from "../domain/types";
import { tournamentDataResponse } from "../server/public/tournament-api";
import { createMigratedLocalD1 } from "./local-d1";

// Núcleo GYE (issue 42): the evento view's data, frozen. The seed is the
// D1 state the issue 33 import wrote from the sheet, which an earlier test
// (issue 34) proved the same as the Sheets page: the same pairs, matches
// and standings. With the sheet gone, this pins the D1 output instead, so
// any change to what /api/eventos/nucleo-gye-2026.json gives the evento
// view (pairs, matches, results, standings, category order) shows up as a
// snapshot diff. Pair ids are left out: they are D1 row ids.

const SEED = readFileSync(
  new URL("./fixtures/nucleo-gye-2026/seed.sql", import.meta.url),
  "utf8"
);

const nameOf = (side: Participante) =>
  side.tipo === "pareja" ? side.pareja.nombre : `label:${side.label}`;

/** The view's data in a readable shape: what the page shows. */
function viewOf({ categorias, parejas, partidos, status }: TournamentPayload) {
  const zones = [
    ...new Set(parejas.map(p => `${p.categoria}|${p.zona ?? ""}`)),
  ];
  return {
    status: status ?? null,
    categorias,
    parejas: parejas
      .map(p => `${p.categoria} | ${p.zona ?? "-"} | ${p.nombre}`)
      .sort(),
    partidos: partidos.map(partido => ({
      id: partido.id,
      categoria: partido.categoria,
      fase: partido.fase,
      zona: partido.zona ?? null,
      fecha: partido.fecha ?? null,
      hora: partido.hora ?? null,
      nota: partido.nota ?? null,
      a: nameOf(partido.a),
      b: nameOf(partido.b),
      sets: partido.sets.map(set => set.join("-")).join(" "),
      invalid: partido.resultadoInvalido ?? null,
    })),
    standings: Object.fromEntries(
      zones.map(key => {
        const [categoria, zona] = key.split("|");
        const inZone = (p: { categoria: string; zona?: string }) =>
          p.categoria === categoria && (p.zona ?? "") === zona;
        const rows = buildStandings(
          parejas.filter(inZone),
          partidos.filter(p => p.fase === "grupo" && inZone(p))
        );
        return [
          key,
          rows.map(
            row =>
              `${row.posicion}. ${row.pareja.nombre} PG ${row.pg} PP ${row.pp} DS ${row.dS} DT ${row.dT}`
          ),
        ];
      })
    ),
  };
}

describe("Núcleo GYE snapshot: the D1 evento view", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  let body: TournamentPayload;

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
    const db = proxy.env.DB;
    for (const statement of SEED.split("--> statement-breakpoint"))
      if (statement.trim()) await db.prepare(statement).run();

    const response = await tournamentDataResponse(
      { tournaments: createD1EventoRepository(db) },
      "nucleo-gye-2026"
    );
    expect(response.status).toBe(200);
    const json: unknown = await response.json();
    expect(isTournamentData(json)).toBe(true);
    body = json as TournamentPayload;
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("has the 19 pairs and 30 matches of the sheet, in its category order", () => {
    expect(body.parejas).toHaveLength(19);
    expect(body.partidos).toHaveLength(30);
    expect(body.categorias?.map(c => c.nombre)).toEqual([
      "Núcleo A",
      "Núcleo B",
      "Goma",
    ]);
  });

  it("names the pair linked to the registry with the registry's name", () => {
    const names = body.parejas.flatMap(p => p.nombre.split(" / "));
    expect(names).toContain("Rocío Piperno");
    expect(names).not.toContain("Rocio Piperno");
  });

  it("has the Núcleo A standings computed by hand from its six results", () => {
    // Núcleo A, zone A (one set to 21): Sol Moran / Claudia Sibecas won
    // 21-19, 21-15 and 21-11; Gemma Moiso / Rocío Piperno lost 19-21 and won
    // 21-18 and 21-14; Angelina Torti / Josefina Lopez lost 14-21, 15-21
    // and 15-21. Checked apart from the snapshot file.
    const rows = viewOf(body).standings["Núcleo A|A"];
    expect(rows[0]).toBe("1. Sol Moran / Claudia Sibecas PG 3 PP 0 DS 3 DT 18");
    expect(rows[1]).toBe("2. Gemma Moiso / Rocío Piperno PG 2 PP 1 DS 1 DT 8");
    expect(rows[3]).toBe(
      "4. Angelina Torti / Josefina Lopez PG 0 PP 3 DS -3 DT -19"
    );
  });

  // Updating this snapshot (`vitest -u`) needs a human review of the
  // diff, above all of its "standings" block: a wrong standings change
  // would otherwise be frozen as the new truth.
  it("matches the frozen view: pairs, matches, results and standings", async () => {
    await expect(
      JSON.stringify(viewOf(body), null, 2) + "\n"
    ).toMatchFileSnapshot("./__snapshots__/nucleo-gye-2026.view.json");
  });
});
