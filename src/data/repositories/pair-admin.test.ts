import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1PairAdminRepository, isConstraintError } from "./d1";
import type { PairWrite } from "./types";

// Each test starts from the same tables, written with plain SQL (not through
// the repository under test): tournament 1 is a draft with two pairs in
// Tercera, the first one used by a match; 2 is finished.
const RESET = [
  "DELETE FROM matches",
  "DELETE FROM pairs",
  "DELETE FROM tournaments",
  "DELETE FROM players",
  "DELETE FROM clubs",
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/images/clubs/regatas.png')",
  "INSERT INTO players (id, slug, name, club_id) VALUES (1, 'ana-diaz', 'Ana Díaz', 'regatas'), (2, 'beto-paz', 'Beto Paz', NULL), (3, 'caro-sosa', 'Caro Sosa', NULL), (4, 'dani-gil', 'Dani Gil', NULL), (5, 'eva-ruiz', 'Eva Ruiz', NULL)",
  "INSERT INTO tournaments (id, slug, name, club_id, status) VALUES (1, 'borrador', 'Borrador', 'regatas', 'draft'), (2, 'viejo', 'Viejo', 'regatas', 'finished')",
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (10, 1, 'tercera', 'A', 1, 2), (11, 1, 'tercera', NULL, 3, 4), (20, 2, 'tercera', NULL, 1, 2)",
  "INSERT INTO matches (tournament_id, category_id, stage_id, number, side_a_pair_id, side_b_pair_id) VALUES (1, 'tercera', 'final', 1, 10, NULL)",
];

const write = <T extends Partial<PairWrite> & { id?: number }>(
  overrides: T = {} as T
): PairWrite & T => ({
  tournamentSlug: "borrador",
  categoryId: "primera",
  zone: null,
  player1: "ana-diaz",
  player2: "eva-ruiz",
  ...overrides,
});

describe("D1 PairAdminRepository", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const repository = () => createD1PairAdminRepository(proxy.env.DB);
  const pairRows = async () =>
    (
      await proxy.env.DB.prepare(
        "SELECT id, category_id, zone, player_1_id, player_2_id FROM pairs WHERE tournament_id = 1 ORDER BY id"
      ).all()
    ).results;

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  beforeEach(async () => {
    await proxy.env.DB.batch(RESET.map(sql => proxy.env.DB.prepare(sql)));
  });

  it("lists a tournament's pairs with registry names and whether a match uses them", async () => {
    await expect(repository().list("borrador")).resolves.toEqual([
      {
        id: 10,
        categoryId: "tercera",
        zone: "A",
        player1: { slug: "ana-diaz", name: "Ana Díaz" },
        player2: { slug: "beto-paz", name: "Beto Paz" },
        usedByMatches: true,
        resultCount: 0,
        zoneHasResults: false,
      },
      {
        id: 11,
        categoryId: "tercera",
        zone: null,
        player1: { slug: "caro-sosa", name: "Caro Sosa" },
        player2: { slug: "dani-gil", name: "Dani Gil" },
        usedByMatches: false,
        resultCount: 0,
        zoneHasResults: false,
      },
    ]);
  });

  it("lists only one category's pairs when asked, and counts pairs per category", async () => {
    await proxy.env.DB.prepare(
      "INSERT INTO pairs (id, tournament_id, category_id, player_1_id, player_2_id) VALUES (13, 1, 'primera', 1, 5)"
    ).run();

    await expect(
      repository().list("borrador", "primera")
    ).resolves.toMatchObject([{ id: 13, categoryId: "primera" }]);
    const counts = await repository().categoryCounts("borrador");
    expect(
      [...counts].sort((a, b) => a.categoryId.localeCompare(b.categoryId))
    ).toEqual([
      { categoryId: "primera", count: 1 },
      { categoryId: "tercera", count: 2 },
    ]);
    await expect(repository().categoryCounts("nada")).resolves.toEqual([]);
  });

  it("lists the registry by name, with the club when the player has one", async () => {
    const players = await repository().players();
    expect(players[0]).toEqual({
      slug: "ana-diaz",
      name: "Ana Díaz",
      clubName: "Regatas",
    });
    expect(players.map(p => p.slug)).toEqual([
      "ana-diaz",
      "beto-paz",
      "caro-sosa",
      "dani-gil",
      "eva-ruiz",
    ]);
  });

  it("creates a pair in another category with an already-paired player", async () => {
    await expect(repository().create(write({ zone: "B" }))).resolves.toBe(
      "created"
    );
    expect(await pairRows()).toContainEqual(
      expect.objectContaining({
        category_id: "primera",
        zone: "B",
        player_1_id: 1,
        player_2_id: 5,
      })
    );
  });

  it.each([
    [
      "the same two players in reverse order",
      { categoryId: "tercera", player1: "beto-paz", player2: "ana-diaz" },
    ],
    [
      "a player already paired in the category",
      { categoryId: "tercera", player1: "eva-ruiz", player2: "caro-sosa" },
    ],
    ["the same player twice", { player1: "eva-ruiz", player2: "eva-ruiz" }],
    ["an unknown player", { player2: "nadie" }],
    ["an unknown category", { categoryId: "quinta" }],
    ["a zone of two letters", { zone: "AB" }],
  ])("answers conflict for %s and writes nothing", async (_, overrides) => {
    const before = await pairRows();
    await expect(repository().create(write(overrides))).resolves.toBe(
      "conflict"
    );
    expect(await pairRows()).toEqual(before);
  });

  it("does not create a pair in a finished or unknown tournament", async () => {
    await expect(
      repository().create(write({ tournamentSlug: "viejo" }))
    ).resolves.toBe("not-editable");
    await expect(
      repository().create(write({ tournamentSlug: "nada" }))
    ).resolves.toBe("not-editable");
  });

  it("writes an operator's pair (onlyInDraft) only while the tournament is a draft", async () => {
    await expect(
      repository().create(write({ onlyInDraft: true }))
    ).resolves.toBe("created");

    // Started between the operator's check and the write.
    await proxy.env.DB.prepare(
      "UPDATE tournaments SET status = 'in_progress' WHERE id = 1"
    ).run();
    const before = await pairRows();

    await expect(
      repository().create(
        write({
          categoryId: "segunda",
          player2: "caro-sosa",
          onlyInDraft: true,
        })
      )
    ).resolves.toBe("not-editable");
    await expect(
      repository().update(
        write({
          id: 11,
          categoryId: "tercera",
          player1: "caro-sosa",
          player2: "dani-gil",
          zone: "B",
          onlyInDraft: true,
        })
      )
    ).resolves.toBe("not-editable");
    expect(await pairRows()).toEqual(before);

    // The admin's write (no onlyInDraft) still lands in progress.
    await expect(
      repository().update(
        write({
          id: 11,
          categoryId: "tercera",
          player1: "caro-sosa",
          player2: "dani-gil",
          zone: "B",
        })
      )
    ).resolves.toBe("updated");
  });

  it("changes the players and zone of a pair used by a match", async () => {
    await expect(
      repository().update(write({ id: 10, categoryId: "tercera", zone: "C" }))
    ).resolves.toBe("updated");
    expect((await pairRows())[0]).toEqual({
      id: 10,
      category_id: "tercera",
      zone: "C",
      player_1_id: 1,
      player_2_id: 5,
    });
  });

  describe("with results", () => {
    // Pair 10 plays a final without a result (from RESET) and a semifinal
    // with one against pair 12.
    beforeEach(async () => {
      await proxy.env.DB.batch(
        [
          "INSERT INTO players (id, slug, name) VALUES (6, 'fede-luna', 'Fede Luna'), (7, 'gabi-sol', 'Gabi Sol')",
          "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES (12, 1, 'tercera', NULL, 5, 6)",
          "INSERT INTO matches (tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id) VALUES (1, 'tercera', 'semifinal', 2, '[[12,8],[12,10]]', 10, 12)",
        ].map(sql => proxy.env.DB.prepare(sql))
      );
    });

    it("counts only the matches with a result", async () => {
      const pairs = await repository().list("borrador");
      expect(
        pairs.map(pair => [pair.id, pair.usedByMatches, pair.resultCount])
      ).toEqual([
        [10, true, 1],
        [11, false, 0],
        [12, true, 1],
      ]);
    });

    it("changes the players when the confirmed result count still holds", async () => {
      await expect(
        repository().update(
          write({
            id: 10,
            categoryId: "tercera",
            zone: "A",
            player2: "gabi-sol",
            expectedResults: 1,
          })
        )
      ).resolves.toBe("updated");
      expect((await pairRows())[0]).toMatchObject({ player_2_id: 7 });
    });

    it("fixes the zone of a pair with a group result, and only then", async () => {
      // The semifinal has no zone: pair 10's zone is still free.
      expect(
        (await repository().list("borrador")).map(pair => [
          pair.id,
          pair.zoneHasResults,
        ])
      ).toEqual([
        [10, false],
        [11, false],
        [12, false],
      ]);
      await proxy.env.DB.prepare(
        "UPDATE matches SET stage_id = 'grupo', zone = 'A' WHERE number = 2"
      ).run();
      expect(
        (await repository().list("borrador")).map(pair => pair.zoneHasResults)
      ).toEqual([true, false, true]);

      const before = await pairRows();
      for (const zone of ["B", null])
        await expect(
          repository().update(
            write({
              id: 10,
              categoryId: "tercera",
              zone,
              player1: "ana-diaz",
              player2: "beto-paz",
            })
          )
        ).resolves.toBe("not-editable");
      expect(await pairRows()).toEqual(before);
      // The same zone still lets the players change.
      await expect(
        repository().update(
          write({
            id: 10,
            categoryId: "tercera",
            zone: "A",
            player2: "gabi-sol",
            expectedResults: 1,
          })
        )
      ).resolves.toBe("updated");
    });

    it("writes nothing when the result count changed since it was confirmed", async () => {
      const before = await pairRows();
      await expect(
        repository().update(
          write({
            id: 10,
            categoryId: "tercera",
            zone: "A",
            player2: "gabi-sol",
            expectedResults: 0,
          })
        )
      ).resolves.toBe("not-editable");
      expect(await pairRows()).toEqual(before);
    });
  });

  it("refuses to change the category of a pair used by a match", async () => {
    const before = await pairRows();
    await expect(
      repository().update(write({ id: 10, player2: "beto-paz" }))
    ).resolves.toBe("not-editable");
    expect(await pairRows()).toEqual(before);
  });

  it("changes the category of a pair no match uses", async () => {
    await expect(
      repository().update(
        write({ id: 11, player1: "caro-sosa", player2: "dani-gil" })
      )
    ).resolves.toBe("updated");
    expect((await pairRows())[1]).toMatchObject({ category_id: "primera" });
  });

  it("answers conflict when the new players clash, and writes nothing", async () => {
    const before = await pairRows();
    await expect(
      repository().update(
        write({
          id: 11,
          categoryId: "tercera",
          player1: "caro-sosa",
          player2: "ana-diaz",
        })
      )
    ).resolves.toBe("conflict");
    expect(await pairRows()).toEqual(before);
  });

  it("does not update a pair of another tournament or a finished one", async () => {
    await expect(
      repository().update(write({ id: 20, tournamentSlug: "borrador" }))
    ).resolves.toBe("not-editable");
    await expect(
      repository().update(write({ id: 20, tournamentSlug: "viejo" }))
    ).resolves.toBe("not-editable");
  });

  it("refuses a category change through the matches foreign key as a last guard", async () => {
    // Without the repository's own guard, the composite key still refuses it.
    const error = await proxy.env.DB.prepare(
      "UPDATE pairs SET category_id = 'primera' WHERE id = 10"
    )
      .run()
      .catch((e: unknown) => e);
    expect(isConstraintError(error)).toBe(true);
  });
});

describe("isConstraintError", () => {
  it("finds a constraint failure in the causes", () => {
    const cause = new Error("D1_ERROR: UNIQUE constraint failed: pairs.x");
    expect(isConstraintError(new Error("Failed query", { cause }))).toBe(true);
  });

  it("does not take a lost connection for a constraint", () => {
    expect(isConstraintError(new Error("D1_ERROR: network lost"))).toBe(false);
  });
});
