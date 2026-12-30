import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1EventoAdminRepository } from "./d1-eventos";

// The eventos admin store (issue 36) on a local D1. Each test starts from
// the same rows, written with plain SQL: evento 1 is a draft with two
// categories (Núcleo A with pairs, a match and a result; Núcleo B empty),
// evento 2 is in progress with one category, evento 3 is finished.

const RESET = [
  "DELETE FROM unofficial_tournament_operators",
  "DELETE FROM unofficial_matches",
  "DELETE FROM unofficial_pairs",
  "DELETE FROM unofficial_categories",
  "DELETE FROM unofficial_tournaments",
  "DELETE FROM user",
  "DELETE FROM players",
  "DELETE FROM clubs",
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/r.png'), ('gye', 'GYE', '/g.png')",
  "INSERT INTO players (id, slug, name) VALUES (1, 'ana', 'Ana'), (2, 'beto', 'Beto'), (3, 'caro', 'Caro'), (4, 'dani', 'Dani')",
  "INSERT INTO unofficial_tournaments (id, slug, name, club_id, status) VALUES " +
    "(1, 'nucleo-2027', 'Núcleo 2027', 'gye', 'draft'), (2, 'goma-2027', 'Goma 2027', 'regatas', 'in_progress'), (3, 'nucleo-2026', 'Núcleo 2026', 'gye', 'finished')",
  "INSERT INTO unofficial_categories (id, tournament_id, name, scoring, sort_order) VALUES " +
    "(10, 1, 'Núcleo A', '{\"bestOf\":1,\"targets\":[21]}', 1), (11, 1, 'Núcleo B', '{\"bestOf\":3,\"targets\":[12,12,7]}', 2), " +
    "(20, 2, 'Goma', '{\"bestOf\":1,\"targets\":[21]}', 1)",
  "INSERT INTO unofficial_pairs (id, tournament_id, category_id, player_1_id, player_2_id) VALUES (1, 1, 10, 1, 2), (2, 1, 10, 3, 4)",
  "INSERT INTO unofficial_matches (tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id) VALUES " +
    "(1, 10, 'final', 1, '[[21,5]]', 1, 2), (1, 10, 'semifinal', 2, NULL, 1, 2)",
  "INSERT INTO user (id, name, email, role) VALUES ('op-1', 'Op', 'op@example.com', 'user')",
  "INSERT INTO unofficial_tournament_operators (tournament_id, user_id) VALUES (1, 'op-1')",
];

describe("D1 EventoAdminRepository", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const repository = () => createD1EventoAdminRepository(proxy.env.DB);
  const categoriesOf = async (slug: string) =>
    (await repository().get(slug))?.categories.map(category => ({
      id: category.id,
      name: category.name,
      sortOrder: category.sortOrder,
    }));

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  beforeEach(async () => {
    await proxy.env.DB.batch(RESET.map(sql => proxy.env.DB.prepare(sql)));
  });

  it("lists every evento, newest first, with its club, status and listing", async () => {
    await expect(repository().list()).resolves.toEqual([
      {
        slug: "nucleo-2026",
        name: "Núcleo 2026",
        clubId: "gye",
        clubName: "GYE",
        status: "finished",
        delayMinutes: null,
        notice: null,
        listed: true,
      },
      {
        slug: "goma-2027",
        name: "Goma 2027",
        clubId: "regatas",
        clubName: "Regatas",
        status: "in_progress",
        delayMinutes: null,
        notice: null,
        listed: true,
      },
      {
        slug: "nucleo-2027",
        name: "Núcleo 2027",
        clubId: "gye",
        clubName: "GYE",
        status: "draft",
        delayMinutes: null,
        notice: null,
        listed: true,
      },
    ]);
    await expect(repository().slugs()).resolves.toHaveLength(3);
  });

  it("reads an evento with its operators and its categories in order, with their counts", async () => {
    await expect(repository().get("nucleo-2027")).resolves.toEqual({
      slug: "nucleo-2027",
      name: "Núcleo 2027",
      clubId: "gye",
      clubName: "GYE",
      status: "draft",
      listed: true,
      operatorIds: ["op-1"],
      hasResults: true,
      delayMinutes: null,
      notice: null,
      noticeUpdatedAt: null,
      categories: [
        {
          id: 10,
          name: "Núcleo A",
          sortOrder: 1,
          scoring: { bestOf: 1, targets: [21] },
          pairs: 2,
          matches: 2,
          results: 1,
        },
        {
          id: 11,
          name: "Núcleo B",
          sortOrder: 2,
          scoring: { bestOf: 3, targets: [12, 12, 7] },
          pairs: 0,
          matches: 0,
          results: 0,
        },
      ],
    });
    await expect(repository().get("no-existe")).resolves.toBeUndefined();
  });

  it("creates a draft, and refuses a slug already taken", async () => {
    await expect(
      repository().create({
        slug: "nuevo-2028",
        name: "Nuevo",
        clubId: "gye",
        listed: false,
      })
    ).resolves.toBe("created");
    await expect(repository().get("nuevo-2028")).resolves.toMatchObject({
      status: "draft",
      categories: [],
      operatorIds: [],
    });
    await expect(
      repository().create({
        slug: "nucleo-2027",
        name: "Otro",
        clubId: "gye",
        listed: true,
      })
    ).resolves.toBe("duplicate");
  });

  it("creating without the box ticked stores the evento unlisted; ticked, listed", async () => {
    await repository().create({
      slug: "cuadrangular",
      name: "Cuadrangular",
      clubId: "gye",
      listed: false,
    });
    await repository().create({
      slug: "abierto",
      name: "Abierto",
      clubId: "gye",
      listed: true,
    });
    await expect(repository().get("cuadrangular")).resolves.toMatchObject({
      listed: false,
    });
    await expect(repository().get("abierto")).resolves.toMatchObject({
      listed: true,
    });
    const listed = Object.fromEntries(
      (await repository().list()).map(e => [e.slug, e.listed])
    );
    expect(listed).toMatchObject({ cuadrangular: false, abierto: true });
  });

  it("changes the name, club and listing while not finished", async () => {
    const write = (slug: string, listed: boolean) =>
      repository().updateDetails({
        slug,
        name: "Cambiado",
        clubId: "regatas",
        listed,
      });

    await expect(write("goma-2027", false)).resolves.toBe("updated");
    await expect(write("nucleo-2026", false)).resolves.toBe("not-editable");
    await expect(repository().get("goma-2027")).resolves.toMatchObject({
      name: "Cambiado",
      clubId: "regatas",
      listed: false,
    });
    await expect(repository().get("nucleo-2026")).resolves.toMatchObject({
      listed: true,
    });
  });

  it("changes the listing in any status, a finished evento included, and nothing else", async () => {
    const list = (slug: string, listed: boolean) =>
      repository().updateListing({ slug, listed });

    await expect(list("nucleo-2026", false)).resolves.toBe("updated");
    await expect(repository().get("nucleo-2026")).resolves.toMatchObject({
      status: "finished",
      name: "Núcleo 2026",
      listed: false,
    });
    await expect(list("nucleo-2026", true)).resolves.toBe("updated");
    await expect(repository().get("nucleo-2026")).resolves.toMatchObject({
      listed: true,
    });
    await expect(list("nucleo-2027", false)).resolves.toBe("updated");
    await expect(list("no-existe", false)).resolves.toBe("not-found");
  });

  it("editing toggles the listing back and forth", async () => {
    const write = (listed: boolean) =>
      repository().updateDetails({
        slug: "nucleo-2027",
        name: "Núcleo 2027",
        clubId: "gye",
        listed,
      });
    const listedNow = async () =>
      (await repository().get("nucleo-2027"))?.listed;

    await write(false);
    expect(await listedNow()).toBe(false);
    await write(true);
    expect(await listedNow()).toBe(true);
  });

  it("adds a category last, refuses an exact duplicate name, and only in a draft", async () => {
    const add = (slug: string, name: string) =>
      repository().addCategory({
        slug,
        name,
        scoring: { bestOf: 1, targets: [21] },
      });

    await expect(add("nucleo-2027", "Mujeres")).resolves.toBe("added");
    await expect(add("nucleo-2027", "Núcleo A")).resolves.toBe("duplicate");
    await expect(add("goma-2027", "Mujeres")).resolves.toBe("not-editable");
    await expect(add("nucleo-2026", "Mujeres")).resolves.toBe("not-editable");
    expect((await categoriesOf("nucleo-2027"))?.map(c => c.name)).toEqual([
      "Núcleo A",
      "Núcleo B",
      "Mujeres",
    ]);
  });

  it("renames a category of a draft, refusing a name another category has", async () => {
    const rename = (slug: string, categoryId: number, name: string) =>
      repository().renameCategory({ slug, categoryId, name });

    await expect(rename("nucleo-2027", 11, "Mujeres")).resolves.toBe("renamed");
    await expect(rename("nucleo-2027", 11, "Núcleo A")).resolves.toBe(
      "duplicate"
    );
    await expect(rename("goma-2027", 20, "Otra")).resolves.toBe("not-editable");
    // A category of another evento is not this one's.
    await expect(rename("nucleo-2027", 20, "Otra")).resolves.toBe(
      "not-editable"
    );
  });

  it("reorders the categories of a draft while they are as read", async () => {
    const expected = [
      { id: 10, sortOrder: 1 },
      { id: 11, sortOrder: 2 },
    ];

    await expect(
      repository().reorderCategories({
        slug: "nucleo-2027",
        expected,
        order: [11, 10],
      })
    ).resolves.toBe("reordered");
    await expect(categoriesOf("nucleo-2027")).resolves.toEqual([
      { id: 11, name: "Núcleo B", sortOrder: 1 },
      { id: 10, name: "Núcleo A", sortOrder: 2 },
    ]);
    // The same move again: the order read before is stale now.
    await expect(
      repository().reorderCategories({
        slug: "nucleo-2027",
        expected,
        order: [11, 10],
      })
    ).resolves.toBe("not-editable");
    await expect(
      repository().reorderCategories({
        slug: "goma-2027",
        expected: [{ id: 20, sortOrder: 1 }],
        order: [20],
      })
    ).resolves.toBe("not-editable");
  });

  it("removes only an empty category of a draft", async () => {
    const remove = (slug: string, categoryId: number) =>
      repository().removeCategory({ slug, categoryId });

    await expect(remove("nucleo-2027", 10)).resolves.toBe("not-removable");
    await expect(remove("goma-2027", 20)).resolves.toBe("not-removable");
    await expect(remove("nucleo-2027", 11)).resolves.toBe("removed");
    expect(await categoriesOf("nucleo-2027")).toEqual([
      { id: 10, name: "Núcleo A", sortOrder: 1 },
    ]);
  });

  it("refuses to remove a category that has pairs but no matches yet", async () => {
    await proxy.env.DB.batch([
      proxy.env.DB.prepare(
        "INSERT INTO unofficial_categories (id, tournament_id, name, scoring, sort_order) VALUES (12, 1, 'Núcleo C', '{\"bestOf\":1,\"targets\":[21]}', 3)"
      ),
      proxy.env.DB.prepare(
        "INSERT INTO unofficial_pairs (id, tournament_id, category_id, player_1_id, player_2_id) VALUES (3, 1, 12, 1, 3)"
      ),
    ]);

    await expect(
      repository().removeCategory({ slug: "nucleo-2027", categoryId: 12 })
    ).resolves.toBe("not-removable");
    expect((await categoriesOf("nucleo-2027"))?.map(c => c.id)).toEqual([
      10, 11, 12,
    ]);
  });

  it("reads an evento with no categories, and refuses to reorder an empty list", async () => {
    await expect(repository().get("nucleo-2026")).resolves.toMatchObject({
      categories: [],
      hasResults: false,
    });
    await expect(
      repository().reorderCategories({
        slug: "nucleo-2027",
        expected: [],
        order: [],
      })
    ).resolves.toBe("not-editable");
    await expect(categoriesOf("nucleo-2027")).resolves.toEqual([
      { id: 10, name: "Núcleo A", sortOrder: 1 },
      { id: 11, name: "Núcleo B", sortOrder: 2 },
    ]);
  });

  it("lists categories that share a sort_order by id, and a reorder numbers them 1..n", async () => {
    await proxy.env.DB.prepare(
      "UPDATE unofficial_categories SET sort_order = 5 WHERE tournament_id = 1"
    ).run();

    await expect(categoriesOf("nucleo-2027")).resolves.toEqual([
      { id: 10, name: "Núcleo A", sortOrder: 5 },
      { id: 11, name: "Núcleo B", sortOrder: 5 },
    ]);
    await expect(
      repository().reorderCategories({
        slug: "nucleo-2027",
        expected: [
          { id: 10, sortOrder: 5 },
          { id: 11, sortOrder: 5 },
        ],
        order: [11, 10],
      })
    ).resolves.toBe("reordered");
    await expect(categoriesOf("nucleo-2027")).resolves.toEqual([
      { id: 11, name: "Núcleo B", sortOrder: 1 },
      { id: 10, name: "Núcleo A", sortOrder: 2 },
    ]);
  });

  it("changes a category's scoring with the shared batch, deleting only that category's results", async () => {
    await expect(
      repository().updateCategoryScoring({
        slug: "nucleo-2027",
        categoryId: 10,
        scoring: { bestOf: 1, targets: [15] },
        expectedResults: 1,
        updatedBy: "u1",
      })
    ).resolves.toEqual({ deleted: 1 });
    const evento = await repository().get("nucleo-2027");
    expect(evento?.categories[0]).toMatchObject({
      scoring: { bestOf: 1, targets: [15] },
      results: 0,
    });
    expect(evento?.categories[1]?.scoring).toEqual({
      bestOf: 3,
      targets: [12, 12, 7],
    });
    await expect(
      repository().updateCategoryScoring({
        slug: "goma-2027",
        categoryId: 20,
        scoring: { bestOf: 1, targets: [15] },
        expectedResults: 0,
        updatedBy: "u1",
      })
    ).resolves.toBe("not-editable");
  });
});
