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

  it("lists players by name with their category history by date", async () => {
    const repository = createD1PlayerAdminRepository(proxy.env.DB);

    await expect(repository.list()).resolves.toEqual([
      {
        ...flores,
        categorias: [
          { desde: "2026-01-01", categoria: "Cuarta" },
          { desde: "2026-08-28", categoria: "Tercera" },
        ],
      },
      { ...astesiano, categorias: [] },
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
});
