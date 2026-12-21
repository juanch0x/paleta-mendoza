import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createD1EventoRepository } from "../../data/repositories/d1-eventos";
import { createInMemoryEventoRepository } from "../../data/repositories/memory";
import {
  EVENTO_CLUB,
  EVENTO_PLAYERS_SQL,
  EVENTOS,
  eventosSql,
  storedEventos,
  type FixtureEvento,
} from "../../tests/evento-fixtures";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import { listEventosPage } from "./eventos";
import type { TournamentSources } from "./tournaments";

// What `/eventos` lists (issue 35), over both evento adapters holding the
// same data: the fixture eventos (copa-verano finished in December 2026,
// torneo-otono in progress, a draft) plus an older finished evento and a
// finished one with no match yet.

const MORE_EVENTOS: FixtureEvento[] = [
  {
    id: 4,
    slug: "copa-invierno",
    nombre: "Copa Invierno",
    status: "finished",
    categories: [
      {
        id: 15,
        nombre: "Goma",
        scoring: { bestOf: 1, targets: [21] },
        sortOrder: 10,
      },
    ],
    pairs: [
      { id: 51, category: 15, players: [1, 2] },
      { id: 52, category: 15, players: [3, 4] },
    ],
    matches: [
      {
        number: 1,
        category: 15,
        fase: "final",
        scheduledAt: "2026-07-11T18:00",
        sets: [[21, 12]],
        sides: [51, 52],
      },
    ],
  },
  {
    id: 5,
    slug: "sin-partidos",
    nombre: "Sin Partidos",
    status: "finished",
    categories: [
      {
        id: 16,
        nombre: "Goma",
        scoring: { bestOf: 1, targets: [21] },
        sortOrder: 10,
      },
    ],
    pairs: [],
    matches: [],
  },
];
const ALL = [...EVENTOS, ...MORE_EVENTOS];
const DRAFTS_ONLY = EVENTOS.filter(evento => evento.status === "draft");

let proxy: PlatformProxy<{ DB: D1Database }>;
let emptyProxy: PlatformProxy<{ DB: D1Database }>;

async function seed(db: D1Database, eventos: readonly FixtureEvento[]) {
  for (const sql of [
    `INSERT INTO clubs (id, name, logo_path) VALUES ('${EVENTO_CLUB.id}', '${EVENTO_CLUB.name}', '${EVENTO_CLUB.logoPath}')`,
    EVENTO_PLAYERS_SQL,
    ...eventosSql(eventos),
  ])
    await db.prepare(sql).run();
}

beforeAll(async () => {
  [proxy, emptyProxy] = await Promise.all([
    createMigratedLocalD1(),
    createMigratedLocalD1(),
  ]);
  await seed(proxy.env.DB, ALL);
  await seed(emptyProxy.env.DB, DRAFTS_ONLY);
}, 30_000);

afterAll(async () => {
  await Promise.all([proxy?.dispose(), emptyProxy?.dispose()]);
});

const ADAPTERS: [string, () => TournamentSources, () => TournamentSources][] = [
  [
    "D1",
    () => ({ tournaments: createD1EventoRepository(proxy.env.DB) }),
    () => ({ tournaments: createD1EventoRepository(emptyProxy.env.DB) }),
  ],
  [
    "in-memory",
    () => ({ tournaments: createInMemoryEventoRepository(storedEventos(ALL)) }),
    () => ({
      tournaments: createInMemoryEventoRepository(storedEventos(DRAFTS_ONLY)),
    }),
  ],
];

describe.each(ADAPTERS)("listEventosPage (%s)", (_, sources, empty) => {
  it("lists the eventos in progress first, then the finished ones newest first, never a draft", async () => {
    const eventos = await listEventosPage(sources());
    expect(
      Array.isArray(eventos) && eventos.map(e => [e.slug, e.eyebrow, e.action])
    ).toEqual([
      ["torneo-otono", "En curso", "Ver evento →"],
      ["copa-verano", "Diciembre 2026", "Ver resultados →"],
      ["copa-invierno", "Julio 2026", "Ver resultados →"],
      ["sin-partidos", undefined, "Ver resultados →"],
    ]);
  });

  it("links each evento to its page and names its club", async () => {
    const eventos = await listEventosPage(sources());
    expect(Array.isArray(eventos) && eventos[1]).toEqual({
      slug: "copa-verano",
      href: "/eventos/copa-verano/",
      nombre: "Copa Verano",
      hostClubName: EVENTO_CLUB.name,
      clubLogo: EVENTO_CLUB.logoPath,
      inProgress: false,
      eyebrow: "Diciembre 2026",
      action: "Ver resultados →",
    });
  });

  it("a finished evento with no match has no eyebrow, never an empty one", async () => {
    const eventos = await listEventosPage(sources());
    const sinPartidos =
      Array.isArray(eventos) && eventos.find(e => e.slug === "sin-partidos");
    expect(sinPartidos).toMatchObject({ eyebrow: undefined });
  });

  it("with only a draft, the list is empty (the page's empty state)", async () => {
    expect(await listEventosPage(empty())).toEqual([]);
  });
});

describe("listEventosPage when D1 fails", () => {
  it("is unavailable, and logs the error type only", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const fail = async (): Promise<never> => {
      throw new Error("D1_ERROR: no such table: unofficial_tournaments");
    };
    expect(
      await listEventosPage({
        tournaments: { summaries: fail, summary: fail, get: fail },
      })
    ).toEqual({ kind: "unavailable" });
    expect(logged).toHaveBeenCalledWith(
      "Tournament page data failed to load (Error)."
    );
    logged.mockRestore();
  });
});
