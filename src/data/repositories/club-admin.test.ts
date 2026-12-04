import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1ClubAdminRepository } from "./d1";

// Each test starts from the same table: only `regatas`, inserted with plain
// SQL (not through the repository under test). Tests do not depend on order.

describe("D1 ClubAdminRepository", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  const regatas = {
    id: "regatas",
    name: "Regatas",
    logoPath: "/images/clubs/regatas.png",
  };
  const villaEmilia = {
    id: "villa-emilia",
    name: "Villa Emilia",
    logoPath: "/images/clubs/villa-emilia.png",
  };

  beforeEach(async () => {
    await proxy.env.DB.batch([
      proxy.env.DB.prepare("DELETE FROM clubs"),
      proxy.env.DB.prepare(
        "INSERT INTO clubs (id, name, logo_path) VALUES (?, ?, ?)"
      ).bind(regatas.id, regatas.name, regatas.logoPath),
    ]);
  });

  it("reads a club by id, and nothing for an unknown id", async () => {
    const repository = createD1ClubAdminRepository(proxy.env.DB);

    await expect(repository.get("regatas")).resolves.toEqual(regatas);
    await expect(repository.get("no-existe")).resolves.toBeUndefined();
  });

  it("creates a club and lists it by id", async () => {
    const repository = createD1ClubAdminRepository(proxy.env.DB);

    await expect(repository.create(villaEmilia)).resolves.toBe("created");
    await expect(repository.get("villa-emilia")).resolves.toEqual(villaEmilia);
    await expect(repository.list()).resolves.toEqual([regatas, villaEmilia]);
  });

  it("reports a duplicate slug without changing the stored club", async () => {
    const repository = createD1ClubAdminRepository(proxy.env.DB);

    await expect(
      repository.create({ ...regatas, name: "Otro nombre" })
    ).resolves.toBe("duplicate");
    await expect(repository.list()).resolves.toEqual([regatas]);
  });

  it("updates the name and logo of a club", async () => {
    const repository = createD1ClubAdminRepository(proxy.env.DB);
    const changed = {
      ...regatas,
      name: "Regatas Mendoza",
      logoPath: "/images/clubs/villa-emilia.png",
    };

    await expect(repository.update(changed)).resolves.toBe("updated");
    await expect(repository.list()).resolves.toEqual([changed]);
  });

  it("reports an update of a club that does not exist, creating nothing", async () => {
    const repository = createD1ClubAdminRepository(proxy.env.DB);

    await expect(
      repository.update({ ...regatas, id: "no-existe" })
    ).resolves.toBe("not-found");
    await expect(repository.list()).resolves.toEqual([regatas]);
  });
});
