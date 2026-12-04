import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1ClubAdminRepository } from "./d1";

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

  it("creates a club and reads it back", async () => {
    const repository = createD1ClubAdminRepository(proxy.env.DB);

    await expect(repository.create(regatas)).resolves.toBe("created");
    await expect(repository.get("regatas")).resolves.toEqual(regatas);
    await expect(repository.list()).resolves.toEqual([regatas]);
  });

  it("reports a duplicate slug without changing the stored club", async () => {
    const repository = createD1ClubAdminRepository(proxy.env.DB);

    await expect(
      repository.create({ ...regatas, name: "Otro nombre" })
    ).resolves.toBe("duplicate");
    await expect(repository.get("regatas")).resolves.toEqual(regatas);
  });

  it("updates the name and logo of a club", async () => {
    const repository = createD1ClubAdminRepository(proxy.env.DB);
    const changed = {
      ...regatas,
      name: "Regatas Mendoza",
      logoPath: "/images/clubs/villa-emilia.png",
    };

    await expect(repository.update(changed)).resolves.toBe("updated");
    await expect(repository.get("regatas")).resolves.toEqual(changed);
  });

  it("reports an update of a club that does not exist", async () => {
    const repository = createD1ClubAdminRepository(proxy.env.DB);

    await expect(
      repository.update({ ...regatas, id: "no-existe" })
    ).resolves.toBe("not-found");
    await expect(repository.get("no-existe")).resolves.toBeUndefined();
  });
});
