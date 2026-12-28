import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../tests/local-d1";

describe("players, player_categories and player_positions (migrated local D1)", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  const run = (sql: string) => proxy.env.DB.prepare(sql).run();

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
    await run(
      "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/r.png')"
    );
    await run(
      "INSERT INTO players (id, slug, name, club_id) VALUES (1, 'ana-prueba', 'Ana Prueba', 'regatas')"
    );
    await run(
      "INSERT INTO player_categories (player_id, since, category_id) VALUES (1, '2026-01-01', 'tercera')"
    );
    await run(
      "INSERT INTO player_positions (player_id, year, position) VALUES (1, 2026, 'zaguero')"
    );
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("refuses a second player with the same slug", async () => {
    await expect(
      run("INSERT INTO players (slug, name) VALUES ('ana-prueba', 'Otra Ana')")
    ).rejects.toThrow(/UNIQUE constraint failed: players.slug/);
  });

  it("refuses a since that is not a YYYY-MM-DD calendar date", async () => {
    for (const since of [
      "2026-1-01",
      "01/01/2026",
      "2026-13-01",
      "2026-02-30",
    ]) {
      await expect(
        run(
          `INSERT INTO player_categories (player_id, since, category_id) VALUES (1, '${since}', 'segunda')`
        )
      ).rejects.toThrow(
        /CHECK constraint failed: player_categories_since_date/
      );
    }
  });

  it("refuses two category entries for a player on the same since", async () => {
    await expect(
      run(
        "INSERT INTO player_categories (player_id, since, category_id) VALUES (1, '2026-01-01', 'segunda')"
      )
    ).rejects.toThrow(/UNIQUE constraint failed/);
  });

  it("refuses a category or player that does not exist", async () => {
    await expect(
      run(
        "INSERT INTO player_categories (player_id, since, category_id) VALUES (1, '2026-08-01', 'quinta')"
      )
    ).rejects.toThrow(/FOREIGN KEY constraint failed/);
    await expect(
      run(
        "INSERT INTO player_positions (player_id, year, position) VALUES (99, 2026, 'zaguero')"
      )
    ).rejects.toThrow(/FOREIGN KEY constraint failed/);
  });

  it("refuses a position other than delantero or zaguero", async () => {
    await expect(
      run(
        "INSERT INTO player_positions (player_id, year, position) VALUES (1, 2027, 'forward')"
      )
    ).rejects.toThrow(/CHECK constraint failed: player_positions_position/);
  });

  it("refuses two positions for a player in the same year", async () => {
    await expect(
      run(
        "INSERT INTO player_positions (player_id, year, position) VALUES (1, 2026, 'delantero')"
      )
    ).rejects.toThrow(/UNIQUE constraint failed/);
  });

  it("restricts deleting a player, category or club that rows reference", async () => {
    for (const sql of [
      "DELETE FROM players WHERE id = 1",
      "DELETE FROM categories WHERE id = 'tercera'",
      "DELETE FROM clubs WHERE id = 'regatas'",
    ]) {
      await expect(run(sql)).rejects.toThrow(/FOREIGN KEY constraint failed/);
    }
  });
});
