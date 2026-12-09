import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1ArchivedTournamentRepository } from "./d1";
import { createInMemoryTournamentRepository } from "./memory";

// Fixtures are written with plain SQL (not through the import under test).
// Tournament 1 (Agosto) and 3 (Octubre) are finished, 2 is in progress and 4
// a draft. Pair and match ids are deliberately not in tournament order.
const SETUP = [
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/images/clubs/regatas.png'), ('villa-emilia', 'Villa Emilia', '/images/clubs/villa-emilia.png')",
  "INSERT INTO players (id, slug, name) VALUES (1, 'ana-diaz', 'Ana Díaz'), (2, 'beto-paz', 'Beto Paz'), (3, 'caro-sosa', 'Caro Sosa'), (4, 'dani-gil', 'Dani Gil')",
  "INSERT INTO tournaments (id, slug, name, club_id, status) VALUES " +
    "(1, 'clausura-regatas-2026', 'Clausura · Regatas', 'regatas', 'finished'), " +
    "(2, 'apertura-villa-emilia-2027', 'Apertura · Villa Emilia', 'villa-emilia', 'in_progress'), " +
    "(3, 'clausura-villa-emilia-2026', 'Clausura · Villa Emilia', 'villa-emilia', 'finished'), " +
    "(4, 'clausura-regatas-2027', 'Clausura · Regatas', 'regatas', 'draft')",
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES " +
    "(10, 3, 'tercera', 'A', 1, 2), (11, 3, 'tercera', 'A', 3, 4), " +
    "(20, 1, 'cuarta', NULL, 2, 1), (21, 1, 'cuarta', NULL, 4, 3), " +
    "(30, 2, 'tercera', 'A', 1, 2), (31, 2, 'tercera', 'A', 3, 4)",
  "INSERT INTO matches (tournament_id, category_id, stage_id, number, zone, scheduled_at, note, sets, side_a_pair_id, side_b_pair_id) VALUES " +
    "(3, 'tercera', 'final', 2, 'A', '2026-10-30T21:00', NULL, '[[12,8],[12,10]]', 11, 10), " +
    "(3, 'tercera', 'grupo', 1, 'A', '2026-10-19T17:30', 'adelantado', '[[9,12],[12,5],[7,5]]', 10, 11), " +
    "(1, 'cuarta', 'semifinal', 1, NULL, '2026-08-27T20:00', NULL, '[[12,1],[12,2]]', 20, 21), " +
    "(1, 'cuarta', 'final', 2, NULL, NULL, NULL, NULL, NULL, NULL), " +
    "(2, 'tercera', 'grupo', 1, 'A', '2027-03-07T10:30', NULL, '[[12,5],[12,3]]', 30, 31)",
];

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

describe("D1 ArchivedTournamentRepository", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
    for (const sql of SETUP) await proxy.env.DB.prepare(sql).run();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("returns only finished tournaments, newest first by their first match", async () => {
    const list = await createD1ArchivedTournamentRepository(
      proxy.env.DB
    ).list();

    expect(list.map(t => t.slug)).toEqual([
      "clausura-villa-emilia-2026",
      "clausura-regatas-2026",
    ]);
  });

  it("returns a tournament in the archive document shape, with derived fields", async () => {
    const [villaEmilia] = await createD1ArchivedTournamentRepository(
      proxy.env.DB
    ).list();

    const pair10 = {
      id: "10",
      categoria: "Tercera",
      zona: "A",
      nombre: "Ana Díaz / Beto Paz",
    };
    const pair11 = {
      id: "11",
      categoria: "Tercera",
      zona: "A",
      nombre: "Caro Sosa / Dani Gil",
    };
    expect(villaEmilia).toEqual({
      slug: "clausura-villa-emilia-2026",
      nombre: "Clausura · Villa Emilia",
      fecha: "Octubre 2026",
      edition: "Clausura",
      hostClubName: "Villa Emilia",
      clubId: "villa-emilia",
      clubLogo: "/images/clubs/villa-emilia.png",
      alcance: "Fase de grupos y playoffs",
      parejas: [
        { ...pair10, jugadores: ["ana-diaz", "beto-paz"] },
        { ...pair11, jugadores: ["caro-sosa", "dani-gil"] },
      ],
      partidos: [
        {
          id: "1",
          categoria: "Tercera",
          fase: "grupo",
          zona: "A",
          fecha: "2026-10-19",
          hora: "17:30",
          nota: "adelantado",
          sets: [
            [9, 12],
            [12, 5],
            [7, 5],
          ],
          a: { tipo: "pareja", pareja: pair10 },
          b: { tipo: "pareja", pareja: pair11 },
        },
        {
          id: "2",
          categoria: "Tercera",
          fase: "final",
          zona: "A",
          fecha: "2026-10-30",
          hora: "21:00",
          sets: [
            [12, 8],
            [12, 10],
          ],
          a: { tipo: "pareja", pareja: pair11 },
          b: { tipo: "pareja", pareja: pair10 },
        },
      ],
    });
  });

  it("maps semifinal back to semi, leaves out a missing zone, date and note, and shows an empty side as to be defined", async () => {
    const [, regatas] = await createD1ArchivedTournamentRepository(
      proxy.env.DB
    ).list();

    expect(regatas.parejas[0]).toEqual({
      id: "20",
      categoria: "Cuarta",
      nombre: "Beto Paz / Ana Díaz",
      jugadores: ["beto-paz", "ana-diaz"],
    });
    expect(regatas.partidos.map(p => p.fase)).toEqual(["semi", "final"]);
    expect(regatas.partidos[1]).toEqual({
      id: "2",
      categoria: "Cuarta",
      fase: "final",
      sets: [],
      a: { tipo: "label", label: "A definir" },
      b: { tipo: "label", label: "A definir" },
    });
    expect(regatas.fecha).toBe("Agosto 2026");
  });

  it("reads with the same number of queries whatever the number of tournaments", async () => {
    const before = counted(proxy.env.DB);
    await createD1ArchivedTournamentRepository(before.db).list();
    await proxy.env.DB.prepare(
      "UPDATE tournaments SET status = 'finished' WHERE id = 4"
    ).run();
    const after = counted(proxy.env.DB);
    const list = await createD1ArchivedTournamentRepository(after.db).list();
    await proxy.env.DB.prepare(
      "UPDATE tournaments SET status = 'draft' WHERE id = 4"
    ).run();

    expect(list).toHaveLength(3);
    expect(after.calls()).toBe(before.calls());
    expect(before.calls()).toBe(3);
  });

  it("gets one finished tournament by slug, equal to its list entry", async () => {
    const repository = createD1ArchivedTournamentRepository(proxy.env.DB);
    const list = await repository.list();

    expect(await repository.get("clausura-regatas-2026")).toEqual(
      list.find(t => t.slug === "clausura-regatas-2026")
    );
    expect(await repository.get("clausura-villa-emilia-2026")).toEqual(
      list.find(t => t.slug === "clausura-villa-emilia-2026")
    );
  });

  it("gets nothing for an unknown slug, a tournament in progress or a draft", async () => {
    const repository = createD1ArchivedTournamentRepository(proxy.env.DB);

    expect(await repository.get("apertura-nadie-2026")).toBeUndefined();
    expect(await repository.get("apertura-villa-emilia-2027")).toBeUndefined();
    expect(await repository.get("clausura-regatas-2027")).toBeUndefined();
  });

  it("gets a tournament with three queries, reading only its own rows", async () => {
    const { db, calls } = counted(proxy.env.DB);
    const rowsRead: number[] = [];
    const metered = new Proxy(db, {
      get(target, key) {
        const value = Reflect.get(target, key);
        if (key === "batch")
          return async (statements: D1PreparedStatement[]) => {
            const results = await target.batch(statements);
            rowsRead.push(...results.map(result => result.meta.rows_read));
            return results;
          };
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const repository = createD1ArchivedTournamentRepository(metered);

    await repository.list();
    const listRows = rowsRead.splice(0).reduce((a, b) => a + b, 0);
    const listCalls = calls();
    const regatas = await repository.get("clausura-regatas-2026");
    const getRows = rowsRead.reduce((a, b) => a + b, 0);

    expect(calls() - listCalls).toBe(3);
    expect(regatas?.parejas.map(p => p.id)).toEqual(["20", "21"]);
    expect(regatas?.partidos.map(p => p.id)).toEqual(["1", "2"]);
    expect(getRows).toBeLessThan(listRows);
  });

  const villaEmiliaSummary = {
    slug: "clausura-villa-emilia-2026",
    nombre: "Clausura · Villa Emilia",
    fecha: "Octubre 2026",
    edition: "Clausura",
    hostClubName: "Villa Emilia",
    clubId: "villa-emilia",
    clubLogo: "/images/clubs/villa-emilia.png",
  };
  const regatasSummary = {
    slug: "clausura-regatas-2026",
    nombre: "Clausura · Regatas",
    fecha: "Agosto 2026",
    edition: "Clausura",
    hostClubName: "Regatas",
    clubId: "regatas",
    clubLogo: "/images/clubs/regatas.png",
  };

  it("summarizes the finished tournaments in one query, as the list shows them", async () => {
    const { db, calls } = counted(proxy.env.DB);
    const repository = createD1ArchivedTournamentRepository(db);

    const summaries = await repository.summaries();

    expect(calls()).toBe(1);
    expect(summaries).toEqual([villaEmiliaSummary, regatasSummary]);
    expect(summaries).toEqual(
      (await repository.list()).map(
        ({ slug, nombre, fecha, edition, hostClubName, clubId, clubLogo }) => ({
          slug,
          nombre,
          fecha,
          edition,
          hostClubName,
          clubId,
          clubLogo,
        })
      )
    );
  });

  it("summarizes a finished tournament without matches with no date, last", async () => {
    await proxy.env.DB.prepare(
      "UPDATE tournaments SET status = 'finished' WHERE id = 4"
    ).run();
    const summaries = await createD1ArchivedTournamentRepository(
      proxy.env.DB
    ).summaries();
    await proxy.env.DB.prepare(
      "UPDATE tournaments SET status = 'draft' WHERE id = 4"
    ).run();

    expect(summaries.at(-1)).toEqual({
      ...regatasSummary,
      slug: "clausura-regatas-2027",
      fecha: "",
    });
  });

  it("summarizes one finished tournament by slug in one query", async () => {
    const { db, calls } = counted(proxy.env.DB);
    const repository = createD1ArchivedTournamentRepository(db);

    expect(await repository.summary("clausura-regatas-2026")).toEqual(
      regatasSummary
    );
    expect(calls()).toBe(1);
  });

  it("summarizes nothing for an unknown slug, a tournament in progress or a draft", async () => {
    const repository = createD1ArchivedTournamentRepository(proxy.env.DB);

    expect(await repository.summary("apertura-nadie-2026")).toBeUndefined();
    expect(
      await repository.summary("apertura-villa-emilia-2027")
    ).toBeUndefined();
    expect(await repository.summary("clausura-regatas-2027")).toBeUndefined();
  });

  const villaEmiliaOutline = {
    slug: "clausura-villa-emilia-2026",
    nombre: "Clausura · Villa Emilia",
    edition: "Clausura",
    partidos: [{ fecha: "2026-10-19" }],
  };
  const regatasOutline = {
    slug: "clausura-regatas-2026",
    nombre: "Clausura · Regatas",
    edition: "Clausura",
    partidos: [{ fecha: "2026-08-27" }],
  };

  it("outlines the finished tournaments with their first match date, newest first, in one query", async () => {
    const { db, calls } = counted(proxy.env.DB);

    const outlines = await createD1ArchivedTournamentRepository(db).outlines();

    expect(calls()).toBe(1);
    expect(outlines).toEqual([
      { ...villaEmiliaOutline, parejas: [] },
      { ...regatasOutline, parejas: [] },
    ]);
  });

  it("outlines the finished tournaments with the players of every pair in two queries", async () => {
    const { db, calls } = counted(proxy.env.DB);

    const outlines = await createD1ArchivedTournamentRepository(db).outlines({
      withPlayers: true,
    });

    expect(calls()).toBe(2);
    expect(outlines).toEqual([
      {
        ...villaEmiliaOutline,
        parejas: [
          { jugadores: ["ana-diaz", "beto-paz"] },
          { jugadores: ["caro-sosa", "dani-gil"] },
        ],
      },
      {
        ...regatasOutline,
        parejas: [
          { jugadores: ["beto-paz", "ana-diaz"] },
          { jugadores: ["dani-gil", "caro-sosa"] },
        ],
      },
    ]);
  });

  it("outlines a finished tournament without matches with no date, last", async () => {
    await proxy.env.DB.prepare(
      "UPDATE tournaments SET status = 'finished' WHERE id = 4"
    ).run();
    const outlines = await createD1ArchivedTournamentRepository(
      proxy.env.DB
    ).outlines();
    await proxy.env.DB.prepare(
      "UPDATE tournaments SET status = 'draft' WHERE id = 4"
    ).run();

    expect(outlines.at(-1)).toEqual({
      ...regatasOutline,
      slug: "clausura-regatas-2027",
      partidos: [],
      parejas: [],
    });
  });

  it("outlines only the finished tournaments a player played, with that player's pairs", async () => {
    const repository = createD1ArchivedTournamentRepository(proxy.env.DB);

    expect(await repository.outlinesOf("ana-diaz")).toEqual([
      {
        ...villaEmiliaOutline,
        parejas: [{ jugadores: ["ana-diaz", "beto-paz"] }],
      },
      { ...regatasOutline, parejas: [{ jugadores: ["beto-paz", "ana-diaz"] }] },
    ]);
    expect(await repository.outlinesOf("nadie")).toEqual([]);
  });

  it("reads full records only for the slugs asked, in the order given", async () => {
    const repository = createD1ArchivedTournamentRepository(proxy.env.DB);
    const list = await repository.list();
    const bySlug = (slug: string) => list.find(t => t.slug === slug);

    expect(
      await repository.records([
        "clausura-regatas-2026",
        "apertura-villa-emilia-2027",
        "clausura-regatas-2027",
        "nadie",
        "clausura-villa-emilia-2026",
      ])
    ).toEqual([
      bySlug("clausura-regatas-2026"),
      bySlug("clausura-villa-emilia-2026"),
    ]);
    expect(await repository.records([])).toEqual([]);
  });

  it("reads outlines and records as the in-memory repository does over the list", async () => {
    const d1 = createD1ArchivedTournamentRepository(proxy.env.DB);
    const memory = createInMemoryTournamentRepository(await d1.list());
    const slugs = ["clausura-villa-emilia-2026", "clausura-regatas-2026"];

    expect(await d1.outlines()).toEqual(await memory.outlines());
    expect(await d1.outlines({ withPlayers: true })).toEqual(
      await memory.outlines({ withPlayers: true })
    );
    for (const slug of ["ana-diaz", "beto-paz", "caro-sosa", "dani-gil"])
      expect(await d1.outlinesOf(slug)).toEqual(await memory.outlinesOf(slug));
    expect(await d1.records(slugs)).toEqual(await memory.records(slugs));
    expect((await d1.playerSlugs()).sort()).toEqual(
      (await memory.playerSlugs()).sort()
    );
  });

  it("lists the players who played a finished tournament, not one only in progress", async () => {
    const db = proxy.env.DB;
    await db.batch([
      db.prepare(
        "INSERT INTO players (id, slug, name) VALUES (5, 'eva-luna', 'Eva Luna'), (6, 'fito-paez', 'Fito Páez')"
      ),
      db.prepare(
        "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (32, 2, 'tercera', 'A', 5, 6)"
      ),
    ]);
    const slugs = await createD1ArchivedTournamentRepository(db).playerSlugs();
    await db.batch([
      db.prepare("DELETE FROM pairs WHERE id = 32"),
      db.prepare("DELETE FROM players WHERE id IN (5, 6)"),
    ]);

    expect(slugs.sort()).toEqual([
      "ana-diaz",
      "beto-paz",
      "caro-sosa",
      "dani-gil",
    ]);
  });
});
