import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { loadActiveTournament } from "../data/active-tournament";
import { createD1EventoRepository } from "../data/repositories/d1-eventos";
import { isTournamentData } from "../data/tournament-data";
import {
  buildEventoImportStatements,
  type EventoDetails,
  type EventoSnapshot,
  type PlayerDecision,
  type RegistryPlayer,
} from "../db/unofficial-import";
import { buildStandings } from "../domain/standings";
import type { Pareja, Participante, PartidoResuelto } from "../domain/types";
import { tournamentDataResponse } from "../server/public/tournament-api";
import { createMigratedLocalD1 } from "./local-d1";

// Parity of Núcleo GYE (issue 34): the standings of every category and zone
// and every match are the same through today's Sheets loader (the snapshot
// CSVs, parsed by `csv.ts` under the scoring `events.ts` gives the evento)
// as from /api/eventos/nucleo-gye-2026.json over a local D1 holding the
// issue 33 import. Pair ids differ (sheet ids against D1 ids), so pairs are
// compared by name.

// A copy of the issue 33 snapshot
// (.scratch/d1-migration/research/nucleo-gye-2026-snapshot/), kept under
// src/ so the test does not depend on the scratch folder.
const SNAPSHOT_DIR = new URL("./fixtures/nucleo-gye-2026/", import.meta.url);
const read = (file: string) =>
  readFileSync(new URL(file, SNAPSHOT_DIR), "utf8");
const EVENT = JSON.parse(read("evento.json")) as EventoDetails;
const SNAPSHOT: EventoSnapshot = {
  parejas: read("parejas.csv"),
  partidos: read("partidos.csv"),
  estado: read("estado.csv"),
};

/** The scoring `src/data/events.ts` gives the evento's Sheets page. */
const SHEETS_SCORING = { mejorDe: 1, tantos: [21] };

/**
 * A registry where one sheet name is close to an existing player, linked by
 * the owner's decision, so the import names that pair from the registry.
 */
const REGISTRY: RegistryPlayer[] = [
  { slug: "lautaro-quiroga", name: "Lautaro Quiroga" },
  { slug: "rocio-piperno", name: "Rocío Piperno" },
];
const DECISIONS: PlayerDecision[] = [
  { kind: "link", name: "Rocio Piperno", slug: "rocio-piperno" },
];

/**
 * The only expected differences: a sheet name the import linked to a
 * registry player shows with the registry's name. Any other difference
 * fails the test.
 */
const EXPECTED_NAME_DIFFERENCES: Record<string, string> = {
  "Rocio Piperno": "Rocío Piperno",
};

const registryName = (pairName: string) =>
  pairName
    .split(" / ")
    .map(name => EXPECTED_NAME_DIFFERENCES[name] ?? name)
    .join(" / ");

const nameOf = (side: Participante) =>
  side.tipo === "pareja" ? side.pareja.nombre : `label:${side.label}`;

type Tournament = { parejas: Pareja[]; partidos: PartidoResuelto[] };

/** Every match by id, with its sides by name. */
const matchesOf = ({ partidos }: Tournament, rename = (n: string) => n) =>
  Object.fromEntries(
    partidos.map(partido => [
      partido.id,
      {
        categoria: partido.categoria,
        fase: partido.fase,
        zona: partido.zona,
        fecha: partido.fecha,
        hora: partido.hora,
        nota: partido.nota,
        sets: partido.sets,
        invalid: Boolean(partido.resultadoInvalido),
        a: rename(nameOf(partido.a)),
        b: rename(nameOf(partido.b)),
      },
    ])
  );

/** The pairs as (category, zone, name), sorted. */
const pairsOf = ({ parejas }: Tournament, rename = (n: string) => n) =>
  parejas.map(p => `${p.categoria}|${p.zona ?? ""}|${rename(p.nombre)}`).sort();

/** The standings of every category and zone, as the page builds them. */
const standingsOf = (
  { parejas, partidos }: Tournament,
  rename = (n: string) => n
) => {
  const tables: Record<string, unknown[]> = {};
  for (const pareja of parejas) {
    const key = `${pareja.categoria}|${pareja.zona ?? ""}`;
    if (tables[key]) continue;
    const zonePairs = parejas.filter(
      p => p.categoria === pareja.categoria && p.zona === pareja.zona
    );
    const zoneMatches = partidos.filter(
      p =>
        p.categoria === pareja.categoria &&
        p.fase === "grupo" &&
        p.zona === pareja.zona
    );
    tables[key] = buildStandings(zonePairs, zoneMatches).map(row => [
      row.posicion,
      rename(row.pareja.nombre),
      row.pg,
      row.pp,
      row.dS,
      row.dT,
    ]);
  }
  return tables;
};

describe("Núcleo GYE parity: Sheets loader vs D1 endpoint", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  let sheets: Tournament;
  let d1: Tournament & { categorias?: { nombre: string }[] };

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
    const db = proxy.env.DB;
    for (const sql of [
      "INSERT INTO clubs (id, name, logo_path) VALUES ('gimnasia-y-esgrima', 'Gimnasia y Esgrima', '/images/clubs/gimnasia-y-esgrima.png')",
      ...REGISTRY.map(
        (p, i) =>
          `INSERT INTO players (id, slug, name) VALUES (${i + 1}, '${p.slug}', '${p.name}')`
      ),
    ])
      await db.prepare(sql).run();
    const statements = buildEventoImportStatements(
      EVENT,
      SNAPSHOT,
      REGISTRY,
      DECISIONS
    );
    await db.batch(statements.map(s => db.prepare(s)));

    const csvOf: Record<string, string> = {
      parejas: SNAPSHOT.parejas,
      partidos: SNAPSHOT.partidos,
    };
    sheets = await loadActiveTournament(
      { parejasUrl: "parejas", partidosUrl: "partidos" },
      SHEETS_SCORING,
      async url => ({
        ok: true,
        status: 200,
        text: async () => csvOf[url],
      })
    );

    const response = await tournamentDataResponse(
      { tournaments: createD1EventoRepository(db) },
      "nucleo-gye-2026"
    );
    expect(response.status).toBe(200);
    const body: unknown = await response.json();
    expect(isTournamentData(body)).toBe(true);
    d1 = body as typeof d1;
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("has the 19 pairs and 30 matches of the snapshot", () => {
    expect(sheets.parejas).toHaveLength(19);
    expect(sheets.partidos).toHaveLength(30);
    expect(d1.parejas).toHaveLength(19);
    expect(d1.partidos).toHaveLength(30);
  });

  it("lists the categories in the Sheets page's order", () => {
    expect(d1.categorias?.map(c => c.nombre)).toEqual([
      "Núcleo A",
      "Núcleo B",
      "Goma",
    ]);
  });

  it("has the same pairs, but for the registry names listed", () => {
    expect(pairsOf(d1)).toEqual(pairsOf(sheets, registryName));
  });

  it("has every match the same: pairs, stage, zone, date, time, note and result", () => {
    expect(matchesOf(d1)).toEqual(matchesOf(sheets, registryName));
  });

  it("has the same standings in every category and zone", () => {
    const fromSheets = standingsOf(sheets, registryName);
    expect(Object.keys(fromSheets).length).toBeGreaterThan(0);
    expect(standingsOf(d1)).toEqual(fromSheets);
  });

  it("the listed name differences are the only ones, and all happen", () => {
    const sheetNames = new Set(
      sheets.parejas.flatMap(p => p.nombre.split(" / "))
    );
    const d1Names = new Set(d1.parejas.flatMap(p => p.nombre.split(" / ")));
    const onlyInSheets = [...sheetNames].filter(n => !d1Names.has(n)).sort();
    const onlyInD1 = [...d1Names].filter(n => !sheetNames.has(n)).sort();
    expect(onlyInSheets).toEqual(Object.keys(EXPECTED_NAME_DIFFERENCES).sort());
    expect(onlyInD1).toEqual(Object.values(EXPECTED_NAME_DIFFERENCES).sort());
  });
});
