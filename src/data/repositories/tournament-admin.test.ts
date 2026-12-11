import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { DEFAULT_SCORING } from "../../domain/tournament-scoring";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1TournamentAdminRepository } from "./d1";

// Each test starts from the same tables, written with plain SQL (not through
// the repository under test): tournament 1 is finished with a result, 2 in
// progress, 3 a draft without results and 4 a draft with a result.
const RESET = [
  "DELETE FROM matches",
  "DELETE FROM pairs",
  "DELETE FROM tournaments",
  "DELETE FROM players",
  "DELETE FROM clubs",
  "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/images/clubs/regatas.png'), ('villa-emilia', 'Villa Emilia', '/images/clubs/villa-emilia.png')",
  "INSERT INTO players (id, slug, name) VALUES (1, 'ana-diaz', 'Ana Díaz'), (2, 'beto-paz', 'Beto Paz'), (3, 'caro-sosa', 'Caro Sosa'), (4, 'dani-gil', 'Dani Gil')",
  "INSERT INTO tournaments (id, slug, name, club_id, status, scoring) VALUES " +
    "(1, 'clausura-regatas-2026', 'Clausura · Regatas', 'regatas', 'finished', '{\"bestOf\":3,\"targets\":[12,12,7]}'), " +
    "(2, 'apertura-villa-emilia-2027', 'Apertura · Villa Emilia', 'villa-emilia', 'in_progress', '{\"bestOf\":3,\"targets\":[12,12,7]}'), " +
    "(3, 'clausura-regatas-2027', 'Clausura · Regatas', 'regatas', 'draft', '{\"bestOf\":1,\"targets\":[15]}'), " +
    "(4, 'otono-regatas-2027', 'Otoño · Regatas', 'regatas', 'draft', '{\"bestOf\":3,\"targets\":[12,12,7]}')",
  "INSERT INTO pairs (id, tournament_id, category_id, zone, player_1_id, player_2_id) VALUES " +
    "(10, 1, 'tercera', NULL, 1, 2), (11, 1, 'tercera', NULL, 3, 4), " +
    "(40, 4, 'tercera', NULL, 1, 2), (41, 4, 'tercera', NULL, 3, 4), " +
    "(30, 3, 'tercera', NULL, 1, 2), (31, 3, 'tercera', NULL, 3, 4)",
  "INSERT INTO matches (tournament_id, category_id, stage_id, number, sets, side_a_pair_id, side_b_pair_id) VALUES " +
    "(1, 'tercera', 'final', 1, '[[12,8],[12,10]]', 10, 11), " +
    "(4, 'tercera', 'final', 1, '[[12,8],[12,10]]', 40, 41), " +
    "(3, 'tercera', 'final', 1, NULL, 30, 31)",
];

describe("D1 TournamentAdminRepository", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const repository = () => createD1TournamentAdminRepository(proxy.env.DB);

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  beforeEach(async () => {
    await proxy.env.DB.batch(RESET.map(sql => proxy.env.DB.prepare(sql)));
  });

  it("lists every tournament, newest first, with its club and status", async () => {
    await expect(repository().list()).resolves.toEqual([
      {
        slug: "otono-regatas-2027",
        name: "Otoño · Regatas",
        clubId: "regatas",
        clubName: "Regatas",
        status: "draft",
      },
      {
        slug: "clausura-regatas-2027",
        name: "Clausura · Regatas",
        clubId: "regatas",
        clubName: "Regatas",
        status: "draft",
      },
      {
        slug: "apertura-villa-emilia-2027",
        name: "Apertura · Villa Emilia",
        clubId: "villa-emilia",
        clubName: "Villa Emilia",
        status: "in_progress",
      },
      {
        slug: "clausura-regatas-2026",
        name: "Clausura · Regatas",
        clubId: "regatas",
        clubName: "Regatas",
        status: "finished",
      },
    ]);
  });

  it("reads a tournament with its scoring and whether it has results", async () => {
    await expect(repository().get("clausura-regatas-2027")).resolves.toEqual({
      slug: "clausura-regatas-2027",
      name: "Clausura · Regatas",
      clubId: "regatas",
      clubName: "Regatas",
      status: "draft",
      scoring: { bestOf: 1, targets: [15] },
      hasResults: false,
    });
    await expect(repository().get("otono-regatas-2027")).resolves.toMatchObject(
      { hasResults: true }
    );
    await expect(repository().get("no-existe")).resolves.toBeUndefined();
  });

  it("reads a stored scoring that is not valid as no scoring", async () => {
    await proxy.env.DB.prepare(
      "UPDATE tournaments SET scoring = '{\"bestOf\":3}' WHERE id = 3"
    ).run();

    await expect(
      repository().get("clausura-regatas-2027")
    ).resolves.toMatchObject({ scoring: undefined });
  });

  it("creates a draft with its scoring, and refuses a slug that exists", async () => {
    await expect(
      repository().create({
        slug: "apertura-regatas-2028",
        name: "Apertura · Regatas",
        clubId: "regatas",
        scoring: DEFAULT_SCORING,
      })
    ).resolves.toBe("created");
    await expect(repository().get("apertura-regatas-2028")).resolves.toEqual({
      slug: "apertura-regatas-2028",
      name: "Apertura · Regatas",
      clubId: "regatas",
      clubName: "Regatas",
      status: "draft",
      scoring: DEFAULT_SCORING,
      hasResults: false,
    });
    const stored = await proxy.env.DB.prepare(
      "SELECT scoring FROM tournaments WHERE slug = 'apertura-regatas-2028'"
    ).first<{ scoring: string }>();
    expect(stored?.scoring).toBe('{"bestOf":3,"targets":[12,12,7]}');

    await expect(
      repository().create({
        slug: "clausura-regatas-2026",
        name: "Otro",
        clubId: "villa-emilia",
        scoring: DEFAULT_SCORING,
      })
    ).resolves.toBe("duplicate");
    await expect(
      repository().get("clausura-regatas-2026")
    ).resolves.toMatchObject({
      name: "Clausura · Regatas",
      status: "finished",
    });
  });

  it("lists every slug", async () => {
    await expect(
      repository()
        .slugs()
        .then(slugs => slugs.sort())
    ).resolves.toEqual([
      "apertura-villa-emilia-2027",
      "clausura-regatas-2026",
      "clausura-regatas-2027",
      "otono-regatas-2027",
    ]);
  });

  it.each(["clausura-regatas-2027", "apertura-villa-emilia-2027"])(
    "changes the name and club of %s, keeping its slug",
    async slug => {
      await expect(
        repository().updateDetails({
          slug,
          name: "Nuevo nombre",
          clubId: "villa-emilia",
        })
      ).resolves.toBe("updated");
      await expect(repository().get(slug)).resolves.toMatchObject({
        slug,
        name: "Nuevo nombre",
        clubId: "villa-emilia",
        clubName: "Villa Emilia",
      });
    }
  );

  it.each(["clausura-regatas-2026", "no-existe"])(
    "does not change the name of %s (finished, or unknown)",
    async slug => {
      await expect(
        repository().updateDetails({ slug, name: "Otro", clubId: "regatas" })
      ).resolves.toBe("not-editable");
      await expect(
        repository().get("clausura-regatas-2026")
      ).resolves.toMatchObject({ name: "Clausura · Regatas" });
    }
  );

  it("changes the scoring of a draft without results", async () => {
    await expect(
      repository().updateScoring({
        slug: "clausura-regatas-2027",
        scoring: DEFAULT_SCORING,
      })
    ).resolves.toBe("updated");
    await expect(
      repository().get("clausura-regatas-2027")
    ).resolves.toMatchObject({ scoring: DEFAULT_SCORING });
  });

  it.each([
    ["a draft with a result", "otono-regatas-2027"],
    ["a tournament in progress", "apertura-villa-emilia-2027"],
    ["a finished tournament", "clausura-regatas-2026"],
    ["an unknown tournament", "no-existe"],
  ])("does not change the scoring of %s", async (_, slug) => {
    const scoring = { bestOf: 1, targets: [21] };

    await expect(repository().updateScoring({ slug, scoring })).resolves.toBe(
      "not-editable"
    );
    const rows = await proxy.env.DB.prepare(
      "SELECT scoring FROM tournaments WHERE scoring LIKE '%21%'"
    ).all();
    expect(rows.results).toEqual([]);
  });
});
