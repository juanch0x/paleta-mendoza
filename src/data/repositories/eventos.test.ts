import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import {
  EVENTO_CLUB,
  EVENTO_PLAYERS_SQL,
  EVENTOS_SQL,
  STORED_EVENTOS,
  eventosSql,
  storedEventos,
  type FixtureEvento,
} from "../../tests/evento-fixtures";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1EventoRepository } from "./d1-eventos";
import { createInMemoryEventoRepository } from "./memory";
import { buildStandings } from "../../domain/standings";
import { tournamentDataResponse } from "../../server/public/tournament-api";
import type { PublishedEventoRepository } from "./types";

// The contract of `PublishedEventoRepository` (issue 34). Every adapter
// runs these same tests, written against the interface only; the fixtures
// (src/tests/evento-fixtures.ts) are the same data for both.

let proxy: PlatformProxy<{ DB: D1Database }>;

beforeAll(async () => {
  proxy = await createMigratedLocalD1();
  for (const sql of [
    `INSERT INTO clubs (id, name, logo_path) VALUES ('${EVENTO_CLUB.id}', '${EVENTO_CLUB.name}', '${EVENTO_CLUB.logoPath}')`,
    EVENTO_PLAYERS_SQL,
    ...EVENTOS_SQL,
  ])
    await proxy.env.DB.prepare(sql).run();
}, 30_000);

afterAll(async () => {
  await proxy?.dispose();
});

const ADAPTERS: [string, () => PublishedEventoRepository][] = [
  ["D1", () => createD1EventoRepository(proxy.env.DB)],
  ["in-memory", () => createInMemoryEventoRepository(STORED_EVENTOS)],
];

describe.each(ADAPTERS)("PublishedEventoRepository (%s)", (_, create) => {
  it("lists the public eventos, the one in progress first, never a draft", async () => {
    const summaries = await create().summaries();
    expect(summaries.map(s => [s.slug, s.inProgress, s.fecha])).toEqual([
      ["torneo-otono", true, "Marzo 2027"],
      ["copa-verano", false, "Diciembre 2026"],
    ]);
    expect(summaries[1]).toMatchObject({
      nombre: "Copa Verano",
      hostClubName: EVENTO_CLUB.name,
      clubId: EVENTO_CLUB.id,
      clubLogo: EVENTO_CLUB.logoPath,
    });
  });

  it("a draft and an unknown slug are not found", async () => {
    const repository = create();
    expect(await repository.summary("borrador")).toBeUndefined();
    expect(await repository.get("borrador")).toBeUndefined();
    expect(await repository.summary("no-existe")).toBeUndefined();
    expect(await repository.get("no-existe")).toBeUndefined();
  });

  it("returns the categories in display order, each with its own scoring", async () => {
    const evento = await create().get("copa-verano");
    expect(evento?.categorias).toEqual([
      { nombre: "Goma", puntuacion: { mejorDe: 1, tantos: [21] } },
      { nombre: "Primera", puntuacion: { mejorDe: 3, tantos: [12, 12, 7] } },
    ]);
  });

  it("reads each result under its own category's scoring", async () => {
    const evento = await create().get("copa-verano");
    const match = (id: string) => evento?.partidos.find(p => p.id === id);
    // "21-15" ends a Goma match (one set to 21)...
    expect(match("3")).toMatchObject({ categoria: "Goma", sets: [[21, 15]] });
    expect(match("3")?.resultadoInvalido).toBeUndefined();
    // ...and breaks Primera's (12, 12, 7): flagged, as a mistyped Sheets
    // result was, and counted by no standing.
    expect(match("2")).toMatchObject({
      categoria: "Primera",
      sets: [],
      resultadoInvalido: { raw: "21-15" },
    });
    expect(match("1")).toMatchObject({
      sets: [
        [12, 8],
        [12, 10],
      ],
    });
  });

  it("returns pairs and matches in the document shape the pages render", async () => {
    const evento = await create().get("copa-verano");
    expect(evento).toMatchObject({
      slug: "copa-verano",
      nombre: "Copa Verano",
      hostClubName: EVENTO_CLUB.name,
      clubId: EVENTO_CLUB.id,
    });
    expect(evento?.inProgress).toBeUndefined();
    expect(evento?.liveStatus).toBeUndefined();
    expect(evento?.parejas.map(p => [p.categoria, p.nombre])).toEqual([
      ["Primera", "Ana Díaz / Beto Paz"],
      ["Primera", "Caro Sosa / Dani Gil"],
      ["Goma", "Ana Díaz / Caro Sosa"],
      ["Goma", "Beto Paz / Dani Gil"],
      ["Goma", "Ana Díaz / Dani Gil"],
    ]);
    expect(evento?.partidos.find(p => p.id === "3")).toEqual({
      id: "3",
      categoria: "Goma",
      fase: "final",
      fecha: "2026-12-05",
      hora: "19:00",
      nota: "Cancha 1",
      sets: [[21, 15]],
      a: {
        tipo: "pareja",
        pareja: { id: "23", categoria: "Goma", nombre: "Ana Díaz / Caro Sosa" },
      },
      b: {
        tipo: "pareja",
        pareja: { id: "24", categoria: "Goma", nombre: "Beto Paz / Dani Gil" },
      },
    });
    expect(evento?.partidos.find(p => p.id === "4")).toMatchObject({
      fase: "semi",
      sets: [],
    });
  });

  it("an evento in progress carries its delay and notice", async () => {
    const evento = await create().get("torneo-otono");
    expect(evento?.inProgress).toBe(true);
    expect(evento?.liveStatus).toEqual({
      delayMinutes: 15,
      notice: "Se juega en la cancha 2",
      noticeUpdatedAt: "2027-03-07T13:00:00.000Z",
    });
  });
});

describe("D1 evento reads", () => {
  /** The database, counting the statements prepared through it. */
  function counted(db: D1Database) {
    let calls = 0;
    const wrapped = new Proxy(db, {
      get(target, key) {
        const value = Reflect.get(target, key);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          if (key === "prepare") calls += 1;
          return value.apply(target, args);
        };
      },
    });
    return { db: wrapped, calls: () => calls };
  }

  it("reads an evento in four statements, whatever its size, and a summary in one", async () => {
    const { db, calls } = counted(proxy.env.DB);
    const repository = createD1EventoRepository(db);
    await repository.get("copa-verano");
    expect(calls()).toBe(4);
    await repository.summary("copa-verano");
    expect(calls()).toBe(5);
  });

  // Last: it adds an evento. The CHECK only asks for a JSON object, so a
  // valid object that is not a scoring (two sets, one target) gets stored.
  it("a category whose scoring cannot be read fails closed: no result counts", async () => {
    for (const sql of [
      "INSERT INTO unofficial_tournaments (id, slug, name, club_id, status) VALUES (4, 'puntuacion-rota', 'Puntuación rota', 'gimnasia-y-esgrima', 'finished')",
      `INSERT INTO unofficial_categories (id, tournament_id, name, scoring, sort_order) VALUES (15, 4, 'Goma', '{"bestOf":2,"targets":[21]}', 10)`,
      "INSERT INTO unofficial_pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (51, 4, 15, 'A', 1, 2), (52, 4, 15, 'A', 3, 4)",
      "INSERT INTO unofficial_matches (tournament_id, category_id, stage_id, number, zone, scheduled_at, sets, side_a_pair_id, side_b_pair_id) VALUES (4, 15, 'grupo', 1, 'A', '2026-12-04T17:00', '[[21,3]]', 51, 52), (4, 15, 'grupo', 2, 'A', '2026-12-04T18:00', NULL, 52, 51)",
    ])
      await proxy.env.DB.prepare(sql).run();

    const evento = await createD1EventoRepository(proxy.env.DB).get(
      "puntuacion-rota"
    );
    expect(evento?.categorias).toEqual([{ nombre: "Goma" }]);
    const [scored, pending] = evento!.partidos;
    expect(scored).toMatchObject({
      sets: [],
      resultadoInvalido: { raw: "21-3" },
    });
    expect(pending.sets).toEqual([]);
    expect(pending.resultadoInvalido).toBeUndefined();
    const standings = buildStandings(evento!.parejas, evento!.partidos);
    expect(standings.map(row => [row.pg, row.pp])).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });
});

// A result still being played (issue 39): on an evento in progress it reads
// as pending, as the torneo page shows a match without a final result, never
// as "Error de carga"; a broken one is still flagged, and a finished evento
// keeps flagging an incomplete result.
const BEST_OF_THREE = { bestOf: 3, targets: [12, 12, 7] };
const partialEvento = (
  id: number,
  slug: string,
  status: FixtureEvento["status"]
): FixtureEvento => ({
  id,
  slug,
  nombre: slug,
  status,
  categories: [
    { id: id * 10, nombre: "Primera", scoring: BEST_OF_THREE, sortOrder: 10 },
  ],
  pairs: [
    { id: id * 10 + 1, category: id * 10, zona: "A", players: [1, 2] },
    { id: id * 10 + 2, category: id * 10, zona: "A", players: [3, 4] },
  ],
  matches: [
    [[12, 8]],
    [
      [12, 8],
      [5, 5],
    ],
    [
      [12, 8],
      [8, 12],
      [3, 2],
    ],
    [[12, 12]],
    [[14, 8]],
    [
      [12, 8],
      [12, 10],
    ],
  ].map((sets, index) => ({
    number: index + 1,
    category: id * 10,
    fase: "grupo",
    zona: "A",
    sets: sets as [number, number][],
    sides: [id * 10 + 1, id * 10 + 2] as [number, number],
  })),
});
const PARTIAL_EVENTOS = [
  partialEvento(6, "en-juego", "in_progress"),
  partialEvento(7, "terminado-incompleto", "finished"),
];

describe("a partial result", () => {
  beforeAll(async () => {
    for (const sql of eventosSql(PARTIAL_EVENTOS))
      await proxy.env.DB.prepare(sql).run();
  });

  describe.each([
    ["D1", () => createD1EventoRepository(proxy.env.DB)],
    [
      "in-memory",
      () => createInMemoryEventoRepository(storedEventos(PARTIAL_EVENTOS)),
    ],
  ] as [string, () => PublishedEventoRepository][])("(%s)", (_, create) => {
    it("reads as pending on an evento in progress, never as an error", async () => {
      const evento = await create().get("en-juego");
      const [one, inPlay, third, tie, overTarget, done] = evento!.partidos;
      for (const partial of [one, inPlay, third]) {
        expect(partial.sets).toEqual([]);
        expect(partial.resultadoInvalido).toBeUndefined();
      }
      // A broken result is still flagged.
      expect(tie.resultadoInvalido).toMatchObject({ raw: "12-12" });
      expect(overTarget.resultadoInvalido).toMatchObject({ raw: "14-8" });
      expect(done.sets).toEqual([
        [12, 8],
        [12, 10],
      ]);
      // Only the final result counts in the standings.
      const standings = buildStandings(evento!.parejas, evento!.partidos);
      expect(standings.map(row => [row.pg, row.pp])).toEqual([
        [1, 0],
        [0, 1],
      ]);
    });

    it("is still flagged on a finished evento", async () => {
      const evento = await create().get("terminado-incompleto");
      expect(evento!.partidos[0].resultadoInvalido).toMatchObject({
        raw: "12-8",
      });
    });
  });
});

// The body the evento page polls (issue 39): while in progress it carries
// the delay and the notice, so each refresh updates them; a finished
// evento's has none, which is what keeps its page from polling.
describe("/api/eventos/<slug>.json", () => {
  const answer = async (slug: string) =>
    (await tournamentDataResponse(
      { tournaments: createD1EventoRepository(proxy.env.DB) },
      slug
    ).then(response => response.json())) as Record<string, unknown>;

  it("an evento in progress carries its delay and notice", async () => {
    const body = await answer("torneo-otono");
    expect(body.status).toEqual({
      delayMinutes: 15,
      notice: "Se juega en la cancha 2",
      noticeUpdatedAt: "2027-03-07T13:00:00.000Z",
    });
    expect(body).toHaveProperty("parejas");
    expect(body).toHaveProperty("partidos");
    expect(body).toHaveProperty("categorias");
  });

  // `en-juego` is seeded by "a partial result" above.
  it("an evento in progress with neither serves both as null", async () => {
    const body = await answer("en-juego");
    expect(body.status).toEqual({
      delayMinutes: null,
      notice: null,
      noticeUpdatedAt: null,
    });
  });

  it("a finished evento has no status", async () => {
    const body = await answer("copa-verano");
    expect(body).not.toHaveProperty("status");
  });
});
