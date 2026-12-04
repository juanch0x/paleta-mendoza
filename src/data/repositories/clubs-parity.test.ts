import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { buildClubSeedSql } from "../../db/seed";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1ClubRepository } from "./d1";
import { listStaticClubs, staticClubRepository } from "./static";

async function countClubs(db: D1Database) {
  const row = await db
    .prepare("SELECT count(*) AS n FROM clubs")
    .first<{ n: number }>();
  return row?.n;
}

describe("ClubRepository parity", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
    await proxy.env.DB.prepare(buildClubSeedSql(listStaticClubs())).run();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("returns the same clubs from clubs.ts and from a seeded D1", async () => {
    const fromModule = await staticClubRepository.list();
    const fromD1 = await createD1ClubRepository(proxy.env.DB).list();

    expect(fromModule).toHaveLength(4);
    expect(fromD1).toEqual(fromModule);
  });

  it("seeds idempotently: running the seed again keeps four clubs", async () => {
    await proxy.env.DB.prepare(buildClubSeedSql(listStaticClubs())).run();

    expect(await countClubs(proxy.env.DB)).toBe(4);
  });

  it("does not overwrite a club edited after the seed", async () => {
    await proxy.env.DB.prepare(
      "UPDATE clubs SET name = 'Regatas Mendoza' WHERE id = 'regatas'"
    ).run();
    await proxy.env.DB.prepare(buildClubSeedSql(listStaticClubs())).run();

    const regatas = (await createD1ClubRepository(proxy.env.DB).list()).find(
      club => club.id === "regatas"
    );
    expect(regatas?.name).toBe("Regatas Mendoza");
  });
});
