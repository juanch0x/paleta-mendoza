import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { categorySlug } from "../../domain/categories";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1CategoryRepository } from "./d1";
import { staticCategoryRepository } from "./static";

describe("CategoryRepository", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("migrations insert Primera to Cuarta with sort_order 10, 20, 30, 40", async () => {
    const fromD1 = await createD1CategoryRepository(proxy.env.DB).list();

    expect(fromD1).toEqual([
      { id: "primera", name: "Primera", sortOrder: 10 },
      { id: "segunda", name: "Segunda", sortOrder: 20 },
      { id: "tercera", name: "Tercera", sortOrder: 30 },
      { id: "cuarta", name: "Cuarta", sortOrder: 40 },
    ]);
  });

  it("returns the same categories from code and from a migrated D1", async () => {
    const fromCode = await staticCategoryRepository.list();
    const fromD1 = await createD1CategoryRepository(proxy.env.DB).list();

    expect(fromCode).toHaveLength(4);
    expect(fromD1).toEqual(fromCode);
  });

  it("each category id equals categorySlug(name)", async () => {
    const all = [
      ...(await staticCategoryRepository.list()),
      ...(await createD1CategoryRepository(proxy.env.DB).list()),
    ];

    for (const category of all) {
      expect(category.id).toBe(categorySlug(category.name));
    }
  });

  it("lists a category inserted later by its sort_order, not by insert order", async () => {
    await proxy.env.DB.prepare(
      "INSERT INTO categories (id, name, sort_order) VALUES ('elite', 'Elite', 0)"
    ).run();

    const ids = (await createD1CategoryRepository(proxy.env.DB).list()).map(
      category => category.id
    );

    expect(ids).toEqual(["elite", "primera", "segunda", "tercera", "cuarta"]);
  });

  it("refuses a second category with the same sort_order", async () => {
    await expect(
      proxy.env.DB.prepare(
        "INSERT INTO categories (id, name, sort_order) VALUES ('quinta', 'Quinta', 40)"
      ).run()
    ).rejects.toThrow(/UNIQUE constraint failed: categories.sort_order/);
  });

  it("refuses a second category with the same name", async () => {
    await expect(
      proxy.env.DB.prepare(
        "INSERT INTO categories (id, name, sort_order) VALUES ('primera-2', 'Primera', 50)"
      ).run()
    ).rejects.toThrow(/UNIQUE constraint failed: categories.name/);
  });
});
