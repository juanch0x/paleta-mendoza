import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPlatformProxy, type PlatformProxy } from "wrangler";

import { applyMigrations } from "../tests/local-d1";

// Migration 0012 (issue 44) over the rows written before it: it is applied
// to the remote D1 before the merge, so it must keep the existing eventos
// listed and the deployed code (which never names the column) working.

const LISTED_MIGRATION = "0012_unofficial_tournaments_listed.sql";

describe("migration 0012: unofficial_tournaments.listed", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const run = (sql: string) => proxy.env.DB.prepare(sql).run();
  const listedOf = async (slug: string) =>
    (
      await proxy.env.DB.prepare(
        "SELECT listed FROM unofficial_tournaments WHERE slug = ?"
      )
        .bind(slug)
        .first<{ listed: number }>()
    )?.listed;

  beforeAll(async () => {
    proxy = await getPlatformProxy<{ DB: D1Database }>({
      persist: false,
      remoteBindings: false,
    });
    await applyMigrations(proxy.env.DB, file => file < LISTED_MIGRATION);
    await run(
      "INSERT INTO clubs (id, name, logo_path) VALUES ('gye', 'GYE', '/g.png')"
    );
    await run(
      "INSERT INTO unofficial_tournaments (id, slug, name, club_id, status) VALUES (1, 'nucleo-gye-2026', 'Núcleo GYE 2026', 'gye', 'finished'), (2, 'borrador', 'Borrador', 'gye', 'draft')"
    );
    await applyMigrations(proxy.env.DB, file => file === LISTED_MIGRATION);
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("makes every existing evento listed", async () => {
    expect(await listedOf("nucleo-gye-2026")).toBe(1);
    expect(await listedOf("borrador")).toBe(1);
  });

  it("keeps an insert that does not name the column working (the deployed code), listed", async () => {
    await run(
      "INSERT INTO unofficial_tournaments (slug, name, club_id, status) VALUES ('viejo', 'Viejo', 'gye', 'draft')"
    );
    expect(await listedOf("viejo")).toBe(1);
  });

  it("stores 0 and 1 only", async () => {
    await run(
      "INSERT INTO unofficial_tournaments (slug, name, club_id, listed) VALUES ('cuadrangular', 'Cuadrangular', 'gye', 0)"
    );
    expect(await listedOf("cuadrangular")).toBe(0);
    await expect(
      run(
        "INSERT INTO unofficial_tournaments (slug, name, club_id, listed) VALUES ('raro', 'Raro', 'gye', 2)"
      )
    ).rejects.toThrow(/CHECK constraint failed/);
    await expect(
      run(
        "INSERT INTO unofficial_tournaments (slug, name, club_id, listed) VALUES ('nulo', 'Nulo', 'gye', NULL)"
      )
    ).rejects.toThrow(/NOT NULL constraint failed/);
  });
});
