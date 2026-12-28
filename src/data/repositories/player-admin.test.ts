import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1PlayerAdminRepository } from "./d1";

// Each test starts from the same tables, written with plain SQL (not through
// the repository under test): the club `regatas`, and two players, one of
// them with a category history. Tests do not depend on order.

describe("D1 PlayerAdminRepository", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  const flores = {
    slug: "agustin-flores",
    name: "Agustín Flores",
    clubId: "regatas",
  };
  const astesiano = {
    slug: "alma-astesiano",
    name: "Alma Astesiano",
    clubId: null,
  };

  beforeEach(async () => {
    const db = proxy.env.DB;
    await db.batch([
      db.prepare("DELETE FROM player_positions"),
      db.prepare("DELETE FROM player_categories"),
      db.prepare("DELETE FROM players"),
      db.prepare("DELETE FROM clubs"),
      db.prepare(
        "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/images/clubs/regatas.png')"
      ),
      db.prepare(
        "INSERT INTO players (id, slug, name, club_id) VALUES (1, 'agustin-flores', 'Agustín Flores', 'regatas'), (2, 'alma-astesiano', 'Alma Astesiano', NULL)"
      ),
      db.prepare(
        "INSERT INTO player_categories (player_id, since, category_id) VALUES (1, '2026-08-28', 'tercera'), (1, '2026-01-01', 'cuarta')"
      ),
    ]);
  });

  it("lists players by name with their category history by date and positions by year", async () => {
    await proxy.env.DB.prepare(
      "INSERT INTO player_positions (player_id, year, position) VALUES (1, 2026, 'delantero'), (1, 2025, 'zaguero')"
    ).run();
    const repository = createD1PlayerAdminRepository(proxy.env.DB);

    await expect(repository.list()).resolves.toEqual([
      {
        ...flores,
        categorias: [
          { desde: "2026-01-01", categoria: "Cuarta" },
          { desde: "2026-08-28", categoria: "Tercera" },
        ],
        posiciones: [
          { anio: 2025, posicion: "zaguero" },
          { anio: 2026, posicion: "delantero" },
        ],
      },
      { ...astesiano, categorias: [], posiciones: [] },
    ]);
  });

  it("reads a player by slug, and nothing for an unknown slug", async () => {
    const repository = createD1PlayerAdminRepository(proxy.env.DB);

    await expect(repository.get("agustin-flores")).resolves.toEqual(flores);
    await expect(repository.get("no-existe")).resolves.toBeUndefined();
  });

  it("creates a player, with or without a club", async () => {
    const repository = createD1PlayerAdminRepository(proxy.env.DB);
    const nuevo = { slug: "ana-diaz", name: "Ana Díaz", clubId: null };

    await expect(repository.create(nuevo)).resolves.toBe("created");
    await expect(repository.get("ana-diaz")).resolves.toEqual(nuevo);
  });

  it("reports a taken slug without changing the stored player", async () => {
    const repository = createD1PlayerAdminRepository(proxy.env.DB);

    await expect(
      repository.create({ ...flores, name: "Otro nombre", clubId: null })
    ).resolves.toBe("duplicate");
    await expect(repository.get("agustin-flores")).resolves.toEqual(flores);
  });

  it("keeps one player when two creates of the same slug race", async () => {
    const repository = createD1PlayerAdminRepository(proxy.env.DB);
    const nuevo = { slug: "ana-diaz", name: "Ana Díaz", clubId: null };

    const outcomes = await Promise.all([
      repository.create(nuevo),
      repository.create({ ...nuevo, name: "ANA DIAZ" }),
    ]);

    expect(outcomes.sort()).toEqual(["created", "duplicate"]);
    const count = await proxy.env.DB.prepare(
      "SELECT count(*) AS n FROM players WHERE slug = 'ana-diaz'"
    ).first<{ n: number }>();
    expect(count?.n).toBe(1);
  });

  it("updates the name and club but never the slug", async () => {
    const repository = createD1PlayerAdminRepository(proxy.env.DB);

    await expect(
      repository.update({
        slug: "agustin-flores",
        name: "Agustín Flores Díaz",
        clubId: null,
      })
    ).resolves.toBe("updated");
    await expect(repository.get("agustin-flores")).resolves.toEqual({
      slug: "agustin-flores",
      name: "Agustín Flores Díaz",
      clubId: null,
    });
  });

  it("reports an update of a player that does not exist, creating nothing", async () => {
    const repository = createD1PlayerAdminRepository(proxy.env.DB);

    await expect(
      repository.update({ slug: "no-existe", name: "Nadie", clubId: null })
    ).resolves.toBe("not-found");
    await expect(repository.list()).resolves.toHaveLength(2);
  });

  it("refuses a club that does not exist (foreign key)", async () => {
    const repository = createD1PlayerAdminRepository(proxy.env.DB);

    await expect(
      repository.create({
        slug: "ana-diaz",
        name: "Ana Díaz",
        clubId: "no-existe",
      })
    ).rejects.toThrow();
  });
  describe("category history and positions", () => {
    beforeEach(async () => {
      const db = proxy.env.DB;
      await db.batch([
        db.prepare(
          "INSERT INTO player_positions (player_id, year, position) VALUES (1, 2025, 'zaguero'), (2, 2026, 'delantero')"
        ),
        // A row of the other player, which no change to Flores may touch.
        db.prepare(
          "INSERT INTO player_categories (player_id, since, category_id) VALUES (2, '2026-01-01', 'cuarta')"
        ),
      ]);
    });

    const repository = () => createD1PlayerAdminRepository(proxy.env.DB);
    const otherPlayer = {
      categories: [{ since: "2026-01-01", categoryId: "cuarta" }],
      positions: [{ year: 2026, position: "delantero" }],
    };

    it("reads a player's rows by date and by year, and nothing for an unknown player", async () => {
      await expect(repository().official("agustin-flores")).resolves.toEqual({
        categories: [
          { since: "2026-01-01", categoryId: "cuarta" },
          { since: "2026-08-28", categoryId: "tercera" },
        ],
        positions: [{ year: 2025, position: "zaguero" }],
      });
      await expect(repository().official("no-existe")).resolves.toBeUndefined();
    });

    it("saves the player and inserts a category row and this year's position in one batch", async () => {
      await expect(
        repository().update(flores, {
          category: {
            kind: "insert",
            row: { since: "2026-12-01", categoryId: "segunda" },
          },
          position: {
            kind: "upsert",
            row: { year: 2026, position: "delantero" },
          },
        })
      ).resolves.toBe("updated");

      await expect(repository().official("agustin-flores")).resolves.toEqual({
        categories: [
          { since: "2026-01-01", categoryId: "cuarta" },
          { since: "2026-08-28", categoryId: "tercera" },
          { since: "2026-12-01", categoryId: "segunda" },
        ],
        positions: [
          { year: 2025, position: "zaguero" },
          { year: 2026, position: "delantero" },
        ],
      });
      await expect(repository().official("alma-astesiano")).resolves.toEqual(
        otherPlayer
      );
    });

    it("changes the category of the latest row, deletes it, and overwrites or deletes a position row", async () => {
      await repository().update(flores, {
        category: {
          kind: "update",
          since: "2026-08-28",
          categoryId: "segunda",
        },
        position: {
          kind: "upsert",
          row: { year: 2025, position: "delantero" },
        },
      });
      expect(await repository().official("agustin-flores")).toEqual({
        categories: [
          { since: "2026-01-01", categoryId: "cuarta" },
          { since: "2026-08-28", categoryId: "segunda" },
        ],
        positions: [{ year: 2025, position: "delantero" }],
      });

      await repository().update(flores, {
        category: { kind: "delete", since: "2026-08-28" },
        position: { kind: "delete", year: 2025 },
      });
      expect(await repository().official("agustin-flores")).toEqual({
        categories: [{ since: "2026-01-01", categoryId: "cuarta" }],
        positions: [],
      });
      await expect(repository().official("alma-astesiano")).resolves.toEqual(
        otherPlayer
      );
    });

    it("writes nothing at all when one statement of the batch fails", async () => {
      // 2026-08-28 is already a row of Flores (another save inserted it):
      // the insert clashes with it.
      await expect(
        repository().update(
          { ...flores, name: "Nombre nuevo" },
          {
            category: {
              kind: "insert",
              row: { since: "2026-08-28", categoryId: "segunda" },
            },
          }
        )
      ).rejects.toThrow();
      await expect(repository().get("agustin-flores")).resolves.toEqual(flores);
    });

    it("creates a player with their first category and position rows", async () => {
      const nuevo = { slug: "ana-diaz", name: "Ana Díaz", clubId: null };

      await expect(
        repository().create(nuevo, {
          category: {
            kind: "insert",
            row: { since: "2026-03-01", categoryId: "cuarta" },
          },
          position: {
            kind: "upsert",
            row: { year: 2026, position: "zaguero" },
          },
        })
      ).resolves.toBe("created");

      await expect(repository().official("ana-diaz")).resolves.toEqual({
        categories: [{ since: "2026-03-01", categoryId: "cuarta" }],
        positions: [{ year: 2026, position: "zaguero" }],
      });
    });

    const firstRows = {
      category: {
        kind: "insert",
        row: { since: "2026-12-01", categoryId: "primera" },
      },
      position: { kind: "upsert", row: { year: 2026, position: "delantero" } },
    } as const;

    it("leaves the rows of an existing player alone when the slug is taken", async () => {
      await expect(
        repository().create({ ...astesiano, name: "Otra Alma" }, firstRows)
      ).resolves.toBe("duplicate");
      await expect(repository().official("alma-astesiano")).resolves.toEqual(
        otherPlayer
      );
    });

    it("writes no rows to an existing player without any when the slug is taken", async () => {
      await proxy.env.DB.prepare(
        "INSERT INTO players (slug, name) VALUES ('ana-diaz', 'Ana Díaz')"
      ).run();

      await expect(
        repository().create(
          { slug: "ana-diaz", name: "ANA DIAZ", clubId: null },
          firstRows
        )
      ).resolves.toBe("duplicate");
      await expect(repository().official("ana-diaz")).resolves.toEqual({
        categories: [],
        positions: [],
      });
    });

    it("removes the new player and fails when their first rows cannot be written", async () => {
      await expect(
        repository().create(
          { slug: "ana-diaz", name: "Ana Díaz", clubId: null },
          {
            category: {
              kind: "insert",
              row: { since: "2026-12-01", categoryId: "no-existe" },
            },
          }
        )
      ).rejects.toThrow();
      await expect(repository().get("ana-diaz")).resolves.toBeUndefined();
    });

    it("fails and writes nothing when the latest category row it changes is gone or no longer the latest", async () => {
      const save = (since: string) =>
        repository().update(
          { ...flores, name: "Nombre nuevo" },
          {
            category: { kind: "update", since, categoryId: "segunda" },
          }
        );

      // No row on that date (another save changed it).
      await expect(save("2026-08-27")).rejects.toThrow();
      // A row, but a later one exists.
      await expect(save("2026-01-01")).rejects.toThrow();
      await expect(
        repository().update(flores, {
          category: { kind: "delete", since: "2026-01-01" },
        })
      ).rejects.toThrow();

      await expect(repository().get("agustin-flores")).resolves.toEqual(flores);
      await expect(repository().official("agustin-flores")).resolves.toEqual({
        categories: [
          { since: "2026-01-01", categoryId: "cuarta" },
          { since: "2026-08-28", categoryId: "tercera" },
        ],
        positions: [{ year: 2025, position: "zaguero" }],
      });
    });

    it("fails and writes nothing when the position row it deletes is gone", async () => {
      await expect(
        repository().update(
          { ...flores, name: "Nombre nuevo" },
          { position: { kind: "delete", year: 2026 } }
        )
      ).rejects.toThrow();
      await expect(repository().get("agustin-flores")).resolves.toEqual(flores);
    });
  });
});
