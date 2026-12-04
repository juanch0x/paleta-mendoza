import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { buildAdminSeedSql } from "../../db/seed";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1AdminRepository } from "./d1";

describe("D1 AdminRepository", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
    await proxy.env.DB.prepare(buildAdminSeedSql(" Owner@Example.com ")).run();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("finds an admin", async () => {
    const repository = createD1AdminRepository(proxy.env.DB);

    await expect(repository.isAdmin("owner@example.com")).resolves.toBe(true);
  });

  it("does not find an email that is not an admin", async () => {
    const repository = createD1AdminRepository(proxy.env.DB);

    await expect(repository.isAdmin("visitor@example.com")).resolves.toBe(
      false
    );
  });

  it("ignores the case and spaces of the email it is asked about", async () => {
    const repository = createD1AdminRepository(proxy.env.DB);

    await expect(repository.isAdmin("  OWNER@example.COM ")).resolves.toBe(
      true
    );
  });

  it("is false for an empty or malformed email", async () => {
    const repository = createD1AdminRepository(proxy.env.DB);

    await expect(repository.isAdmin("")).resolves.toBe(false);
    await expect(repository.isAdmin("owner")).resolves.toBe(false);
  });

  it("seeds idempotently: adding the same admin again keeps one row", async () => {
    await proxy.env.DB.prepare(buildAdminSeedSql("owner@example.com")).run();

    const row = await proxy.env.DB.prepare(
      "SELECT count(*) AS n FROM admins"
    ).first<{ n: number }>();
    expect(row?.n).toBe(1);
  });

  it("rejects a row stored without normalizing the email", async () => {
    await expect(
      proxy.env.DB.prepare(
        "INSERT INTO admins (email) VALUES ('Mixed@Example.com')"
      ).run()
    ).rejects.toThrow(/CHECK constraint failed/);
    await expect(
      proxy.env.DB.prepare("INSERT INTO admins (email) VALUES ('nobody')").run()
    ).rejects.toThrow(/CHECK constraint failed/);
  });
});
