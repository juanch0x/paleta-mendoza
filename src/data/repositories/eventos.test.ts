import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import {
  EVENTO_CLUB,
  EVENTO_PLAYERS_SQL,
  EVENTOS_SQL,
  STORED_EVENTOS,
} from "../../tests/evento-fixtures";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1EventoRepository } from "./d1";
import { createInMemoryEventoRepository } from "./memory";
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
});
