import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1PlayerHistoryRepository } from "./d1";

// Each test starts from the same tables, written with plain SQL (not through
// the repository under test): two players, the first with two category
// entries and one position, and a row of the second player that no change
// to the first may touch.

describe("D1 PlayerHistoryRepository", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  beforeEach(async () => {
    const db = proxy.env.DB;
    await db.batch([
      db.prepare("DELETE FROM player_positions"),
      db.prepare("DELETE FROM player_categories"),
      db.prepare("DELETE FROM players"),
      db.prepare(
        "INSERT INTO players (id, slug, name, club_id) VALUES (1, 'agustin-flores', 'Agustín Flores', NULL), (2, 'alma-astesiano', 'Alma Astesiano', NULL)"
      ),
      db.prepare(
        "INSERT INTO player_categories (player_id, since, category_id) VALUES (1, '2026-08-28', 'tercera'), (1, '2026-01-01', 'cuarta'), (2, '2026-01-01', 'cuarta')"
      ),
      db.prepare(
        "INSERT INTO player_positions (player_id, year, position) VALUES (1, 2026, 'zaguero'), (2, 2026, 'delantero')"
      ),
    ]);
  });

  const repository = () => createD1PlayerHistoryRepository(proxy.env.DB);
  const otherPlayer = {
    categories: [{ since: "2026-01-01", categoryId: "cuarta" }],
    positions: [{ year: 2026, position: "delantero" }],
  };

  it("reads a player's history by date and positions by year", async () => {
    await expect(repository().get("agustin-flores")).resolves.toEqual({
      categories: [
        { since: "2026-01-01", categoryId: "cuarta" },
        { since: "2026-08-28", categoryId: "tercera" },
      ],
      positions: [{ year: 2026, position: "zaguero" }],
    });
    await expect(repository().get("no-existe")).resolves.toBeUndefined();
  });

  it("adds a category entry, and refuses a date the player already has", async () => {
    const history = repository();

    await expect(
      history.addCategory("agustin-flores", {
        since: "2027-01-01",
        categoryId: "segunda",
      })
    ).resolves.toBe("added");
    await expect(
      history.addCategory("agustin-flores", {
        since: "2026-01-01",
        categoryId: "primera",
      })
    ).resolves.toBe("duplicate");

    expect((await history.get("agustin-flores"))?.categories).toEqual([
      { since: "2026-01-01", categoryId: "cuarta" },
      { since: "2026-08-28", categoryId: "tercera" },
      { since: "2027-01-01", categoryId: "segunda" },
    ]);
    await expect(history.get("alma-astesiano")).resolves.toEqual(otherPlayer);
  });

  it("changes an entry's date and category, and refuses another entry's date", async () => {
    const history = repository();

    await expect(
      history.updateCategory("agustin-flores", "2026-08-28", {
        since: "2026-09-15",
        categoryId: "segunda",
      })
    ).resolves.toBe("updated");
    await expect(
      history.updateCategory("agustin-flores", "2026-09-15", {
        since: "2026-01-01",
        categoryId: "segunda",
      })
    ).resolves.toBe("duplicate");

    expect((await history.get("agustin-flores"))?.categories).toEqual([
      { since: "2026-01-01", categoryId: "cuarta" },
      { since: "2026-09-15", categoryId: "segunda" },
    ]);
    await expect(history.get("alma-astesiano")).resolves.toEqual(otherPlayer);
  });

  it("deletes one entry of one player", async () => {
    const history = repository();

    await expect(
      history.deleteCategory("agustin-flores", "2026-01-01")
    ).resolves.toBe("deleted");
    await expect(
      history.deleteCategory("agustin-flores", "2026-01-01")
    ).resolves.toBe("not-found");

    expect((await history.get("agustin-flores"))?.categories).toEqual([
      { since: "2026-08-28", categoryId: "tercera" },
    ]);
    await expect(history.get("alma-astesiano")).resolves.toEqual(otherPlayer);
  });

  it("adds, changes and deletes a position", async () => {
    const history = repository();

    await expect(
      history.addPosition("agustin-flores", {
        year: 2027,
        position: "delantero",
      })
    ).resolves.toBe("added");
    await expect(
      history.addPosition("agustin-flores", {
        year: 2026,
        position: "delantero",
      })
    ).resolves.toBe("duplicate");
    await expect(
      history.updatePosition("agustin-flores", {
        year: 2026,
        position: "delantero",
      })
    ).resolves.toBe("updated");
    await expect(
      history.updatePosition("agustin-flores", {
        year: 2030,
        position: "delantero",
      })
    ).resolves.toBe("not-found");
    await expect(history.deletePosition("agustin-flores", 2027)).resolves.toBe(
      "deleted"
    );
    await expect(history.deletePosition("agustin-flores", 2027)).resolves.toBe(
      "not-found"
    );

    expect((await history.get("agustin-flores"))?.positions).toEqual([
      { year: 2026, position: "delantero" },
    ]);
    await expect(history.get("alma-astesiano")).resolves.toEqual(otherPlayer);
  });

  it("answers not-found for every change to an unknown player", async () => {
    const history = repository();
    const entry = { since: "2027-01-01", categoryId: "tercera" };
    const position = { year: 2027, position: "zaguero" as const };

    await expect(history.addCategory("no-existe", entry)).resolves.toBe(
      "not-found"
    );
    await expect(
      history.updateCategory("no-existe", "2026-01-01", entry)
    ).resolves.toBe("not-found");
    await expect(
      history.deleteCategory("no-existe", "2026-01-01")
    ).resolves.toBe("not-found");
    await expect(history.addPosition("no-existe", position)).resolves.toBe(
      "not-found"
    );
    await expect(history.updatePosition("no-existe", position)).resolves.toBe(
      "not-found"
    );
    await expect(history.deletePosition("no-existe", 2026)).resolves.toBe(
      "not-found"
    );
  });
});
