import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../../tests/local-d1";
import {
  createD1MatchAdminRepository,
  createD1PairAdminRepository,
} from "./d1";
import type { TournamentKind } from "../../domain/tournament-kind";
import type { MatchWrite, PairWrite } from "./types";

// The pairs and matches repositories of issues 22 to 24, shared by both
// kinds of tournament (issue 37), run on a local D1 for each. Each kind has
// the same shape of data: a draft "borrador" with two categories, A and B,
// two pairs in A and one in B, a match in A with a result and one without;
// and a finished "viejo". The federation's scoring is the tournament's (best
// of 3 to 12, 12, 7, for every category); an evento's is per category: A
// to 21 in one set, B best of 3 to 12, 12, 7.

const RESET = [
  "DELETE FROM unofficial_matches",
  "DELETE FROM unofficial_pairs",
  "DELETE FROM unofficial_categories",
  "DELETE FROM unofficial_tournaments",
  "DELETE FROM matches",
  "DELETE FROM pairs",
  "DELETE FROM tournaments",
  "DELETE FROM players",
  "DELETE FROM clubs",
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/r.png')",
  "INSERT INTO players (id, slug, name) VALUES (1, 'ana', 'Ana'), (2, 'beto', 'Beto'), (3, 'caro', 'Caro'), (4, 'dani', 'Dani'), (5, 'eva', 'Eva'), (6, 'fede', 'Fede')",
  "INSERT INTO tournaments (id, slug, name, club_id, status, scoring) VALUES " +
    "(1, 'borrador', 'Borrador', 'regatas', 'draft', '{\"bestOf\":3,\"targets\":[12,12,7]}'), " +
    "(2, 'viejo', 'Viejo', 'regatas', 'finished', '{\"bestOf\":3,\"targets\":[12,12,7]}')",
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES " +
    "(10, 1, 'tercera', 'A', 1, 2), (11, 1, 'tercera', 'A', 3, 4), (12, 1, 'primera', NULL, 1, 3), (20, 2, 'tercera', NULL, 1, 2)",
  "INSERT INTO matches (id, tournament_id, category_id, stage_id, number, zone, scheduled_at, side_a_pair_id, side_b_pair_id, sets, version) VALUES " +
    "(10, 1, 'tercera', 'grupo', 1, 'A', '2027-02-13T18:30', 10, 11, '[[12,8],[12,10]]', 5), " +
    "(11, 1, 'tercera', 'grupo', 2, 'A', '2027-02-13T20:00', 10, 11, NULL, 3)",
  "INSERT INTO unofficial_tournaments (id, slug, name, club_id, status) VALUES " +
    "(1, 'borrador', 'Borrador', 'regatas', 'draft'), (2, 'viejo', 'Viejo', 'regatas', 'finished')",
  "INSERT INTO unofficial_categories (id, tournament_id, name, scoring, sort_order) VALUES " +
    "(100, 1, 'Núcleo A', '{\"bestOf\":1,\"targets\":[21]}', 2), (101, 1, 'Núcleo B', '{\"bestOf\":3,\"targets\":[12,12,7]}', 1), " +
    "(200, 2, 'Goma', '{\"bestOf\":1,\"targets\":[21]}', 1)",
  "INSERT INTO unofficial_pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES " +
    "(10, 1, 100, 'A', 1, 2), (11, 1, 100, 'A', 3, 4), (12, 1, 101, NULL, 1, 3), (20, 2, 200, NULL, 1, 2)",
  "INSERT INTO unofficial_matches (id, tournament_id, category_id, stage_id, number, zone, scheduled_at, side_a_pair_id, side_b_pair_id, sets, version) VALUES " +
    "(10, 1, 100, 'grupo', 1, 'A', '2027-02-13T18:30', 10, 11, '[[21,8]]', 5), " +
    "(11, 1, 100, 'grupo', 2, 'A', '2027-02-13T20:00', 10, 11, NULL, 3)",
];

/** Per kind: its tables and categories, and the scoring of category A. */
const KINDS: {
  kind: TournamentKind;
  pairs: string;
  matches: string;
  a: string;
  b: string;
  scoringA: { bestOf: number; targets: number[] };
  setsA: [number, number][];
}[] = [
  {
    kind: "federation",
    pairs: "pairs",
    matches: "matches",
    a: "tercera",
    b: "primera",
    scoringA: { bestOf: 3, targets: [12, 12, 7] },
    setsA: [
      [12, 4],
      [12, 6],
    ],
  },
  {
    kind: "evento",
    pairs: "unofficial_pairs",
    matches: "unofficial_matches",
    a: "100",
    b: "101",
    scoringA: { bestOf: 1, targets: [21] },
    setsA: [[21, 15]],
  },
];

describe.each(KINDS)("D1 pairs and matches of a $kind", k => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const pairs = () => createD1PairAdminRepository(proxy.env.DB, k.kind);
  const matches = () =>
    createD1MatchAdminRepository(proxy.env.DB, () => {}, k.kind);
  const count = async (sql: string) =>
    Number(
      (await proxy.env.DB.prepare(sql).first<{ n: number }>())?.n ?? Number.NaN
    );
  const pair = (overrides: Partial<PairWrite> = {}): PairWrite => ({
    tournamentSlug: "borrador",
    categoryId: k.a,
    zone: null,
    player1: "ana",
    player2: "eva",
    ...overrides,
  });
  const match = (overrides: Partial<MatchWrite> = {}): MatchWrite => ({
    tournamentSlug: "borrador",
    categoryId: k.a,
    stageId: "semifinal",
    zone: null,
    scheduledAt: "2027-02-14T10:00",
    sideA: 10,
    sideB: 11,
    note: null,
    updatedBy: "u1",
    ...overrides,
  });
  const seen = {
    expectedVersion: 3,
    expectedUpdatedAt: null,
    expectedNumber: 2,
  };

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  beforeEach(async () => {
    await proxy.env.DB.batch(RESET.map(sql => proxy.env.DB.prepare(sql)));
  });

  it("lists the pairs with text category ids, and only one category's when asked", async () => {
    const all = await pairs().list("borrador");
    expect(all.map(p => [p.id, p.categoryId])).toEqual([
      [10, k.a],
      [11, k.a],
      [12, k.b],
    ]);
    expect(all[0]).toMatchObject({
      player1: { slug: "ana", name: "Ana" },
      usedByMatches: true,
      resultCount: 1,
      zoneHasResults: true,
    });
    expect((await pairs().list("borrador", k.b)).map(p => p.id)).toEqual([12]);
    await expect(pairs().categoryCounts("borrador")).resolves.toEqual(
      expect.arrayContaining([
        { categoryId: k.a, count: 2 },
        { categoryId: k.b, count: 1 },
      ])
    );
  });

  it("adds a pair, and refuses (B, A) after (A, B) in the same category", async () => {
    await expect(
      pairs().create(pair({ player1: "eva", player2: "fede" }))
    ).resolves.toBe("created");
    await expect(
      pairs().create(pair({ player1: "fede", player2: "eva" }))
    ).resolves.toBe("conflict");
    await expect(
      pairs().create(pair({ player1: "beto", player2: "ana" }))
    ).resolves.toBe("conflict");
  });

  it(
    k.kind === "evento"
      ? "accepts a player in two pairs of one category"
      : "refuses a player in two pairs of one category",
    async () => {
      // Ana already plays with Beto in category A.
      await expect(pairs().create(pair())).resolves.toBe(
        k.kind === "evento" ? "created" : "conflict"
      );
    }
  );

  it("writes no pair to a finished tournament, nor to a category of another", async () => {
    await expect(
      pairs().create(pair({ tournamentSlug: "viejo" }))
    ).resolves.toBe("not-editable");
    // The category of the finished one, from the draft: the store refuses it.
    const other = k.kind === "evento" ? "200" : "no-existe";
    await expect(pairs().create(pair({ categoryId: other }))).resolves.toBe(
      "conflict"
    );
  });

  it("does not move a pair a match uses to another category", async () => {
    await expect(
      pairs().update({
        ...pair({ player1: "ana", player2: "beto", categoryId: k.b }),
        id: 10,
      })
    ).resolves.toBe("not-editable");
  });

  it("refuses a match side that is a pair of another category", async () => {
    // Pair 12 is in category B.
    await expect(matches().create(match({ sideB: 12 }))).resolves.toBe(
      "conflict"
    );
    await expect(matches().create(match())).resolves.toEqual({
      created: expect.any(Number),
    });
  });

  it("refuses a second match at the same time", async () => {
    await expect(
      matches().create(match({ scheduledAt: "2027-02-13T20:00" }))
    ).resolves.toBe("conflict");
  });

  it("reads one match with its category's name and its text category id", async () => {
    const entry = await matches().get("borrador", 11);
    expect(entry).toMatchObject({
      id: 11,
      categoryId: k.a,
      categoryName: k.kind === "evento" ? "Núcleo A" : "Tercera",
      stageName: "Grupo",
      sideA: { pairId: 10, name: "Ana / Beto" },
    });
    expect((await matches().facts("borrador")).map(f => f.categoryId)).toEqual([
      k.a,
      k.a,
    ]);
    expect(
      (await matches().pairOptions("borrador")).map(o => o.categoryId).sort()
    ).toEqual([k.a, k.a, k.b].sort());
  });

  it("saves a result only against the stored scoring of the match's category", async () => {
    const other =
      k.kind === "evento"
        ? { bestOf: 3, targets: [12, 12, 7] }
        : { bestOf: 1, targets: [21] };
    const result = {
      tournamentSlug: "borrador",
      id: 11,
      ...seen,
      sets: k.setsA,
      note: null,
      updatedBy: "u1",
    };
    await expect(
      matches().saveResult({ ...result, scoring: other })
    ).resolves.toBe("not-editable");
    await expect(
      matches().saveResult({ ...result, scoring: k.scoringA })
    ).resolves.toBe("saved");
    expect(
      await count(
        `SELECT count(*) AS n FROM ${k.matches} WHERE id = 11 AND sets IS NOT NULL AND version = 4`
      )
    ).toBe(1);
  });

  it("lets only the first of two writes from the same read land", async () => {
    const [first, second] = await Promise.all([
      matches().update({
        ...match({ scheduledAt: "2027-02-15T09:00" }),
        id: 11,
        ...seen,
      }),
      matches().update({
        ...match({ scheduledAt: "2027-02-15T11:00" }),
        id: 11,
        ...seen,
      }),
    ]);
    expect([first, second].sort()).toEqual(["not-editable", "updated"]);
    await expect(
      matches().saveResult({
        tournamentSlug: "borrador",
        id: 11,
        ...seen,
        sets: k.setsA,
        note: null,
        scoring: k.scoringA,
        updatedBy: "u1",
      })
    ).resolves.toBe("not-editable");
  });

  it("never deletes a match with a result", async () => {
    await expect(
      matches().delete({
        tournamentSlug: "borrador",
        id: 10,
        expectedVersion: 5,
        expectedUpdatedAt: null,
        expectedNumber: 1,
      })
    ).resolves.toBe("not-deletable");
    await expect(
      matches().delete({ tournamentSlug: "borrador", id: 11, ...seen })
    ).resolves.toBe("deleted");
  });

  it("reads a finished tournament's state with a stamp, and none of a draft", async () => {
    await expect(matches().finishedState("borrador")).resolves.toBeUndefined();
    const state = await matches().finishedState("viejo");
    expect(state?.pairs).toEqual([
      {
        id: 20,
        categoryId: k.kind === "evento" ? "200" : "tercera",
        zone: null,
      },
    ]);
    expect(state?.stamp).toEqual(expect.any(String));
  });

  it("refuses every write to a finished tournament without its stamp", async () => {
    // Match 30 of the finished "viejo", pair 20 against a definir.
    await proxy.env.DB.prepare(
      `INSERT INTO ${k.matches} (id, tournament_id, category_id, stage_id, number, zone, scheduled_at, side_a_pair_id, side_b_pair_id, sets, version) VALUES (30, 2, ${k.kind === "evento" ? "200" : "'tercera'"}, 'final', 1, NULL, '2027-01-10T18:00', 20, NULL, NULL, 1)`
    ).run();
    const finishedSeen = {
      expectedVersion: 1,
      expectedUpdatedAt: null,
      expectedNumber: 1,
    };
    const theirs = k.kind === "evento" ? "200" : "tercera";
    await expect(
      pairs().create(pair({ tournamentSlug: "viejo", categoryId: theirs }))
    ).resolves.toBe("not-editable");
    await expect(
      pairs().update({
        ...pair({
          tournamentSlug: "viejo",
          categoryId: theirs,
          player1: "ana",
          player2: "eva",
        }),
        id: 20,
      })
    ).resolves.toBe("not-editable");
    await expect(
      matches().create(
        match({
          tournamentSlug: "viejo",
          categoryId: theirs,
          sideA: 20,
          sideB: null,
          scheduledAt: "2027-01-11T18:00",
        })
      )
    ).resolves.toBe("not-editable");
    await expect(
      matches().update({
        ...match({
          tournamentSlug: "viejo",
          categoryId: theirs,
          stageId: "final",
          sideA: 20,
          sideB: null,
          scheduledAt: "2027-01-10T19:00",
        }),
        id: 30,
        ...finishedSeen,
      })
    ).resolves.toBe("not-editable");
    await expect(
      matches().delete({ tournamentSlug: "viejo", id: 30, ...finishedSeen })
    ).resolves.not.toBe("deleted");
    expect(
      await count(
        `SELECT count(*) AS n FROM ${k.matches} WHERE tournament_id = 2`
      )
    ).toBe(1);
    expect(
      await count(
        `SELECT count(*) AS n FROM ${k.pairs} WHERE tournament_id = 2`
      )
    ).toBe(1);
    expect(
      await count(
        `SELECT count(*) AS n FROM ${k.matches} WHERE id = 30 AND scheduled_at = '2027-01-10T18:00'`
      )
    ).toBe(1);
  });

  it("refuses a match side that is a pair of another tournament", async () => {
    // Pair 20 is the finished "viejo"'s.
    await expect(matches().create(match({ sideB: 20 }))).resolves.toBe(
      "conflict"
    );
    await expect(
      matches().update({ ...match({ sideB: 20 }), id: 11, ...seen })
    ).resolves.not.toBe("updated");
    expect(
      await count(
        `SELECT count(*) AS n FROM ${k.matches} WHERE side_a_pair_id = 20 OR side_b_pair_id = 20`
      )
    ).toBe(0);
  });
});

describe("D1 categories of each kind", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
    await proxy.env.DB.batch(RESET.map(sql => proxy.env.DB.prepare(sql)));
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("lists an evento's own categories in their order, and the official ones for the federation", async () => {
    await expect(
      createD1PairAdminRepository(proxy.env.DB, "evento").categories("borrador")
    ).resolves.toEqual([
      { id: "101", name: "Núcleo B", sortOrder: 1 },
      { id: "100", name: "Núcleo A", sortOrder: 2 },
    ]);
    const official = await createD1PairAdminRepository(proxy.env.DB).categories(
      "borrador"
    );
    expect(official.map(c => c.id)).toContain("tercera");
  });
});
