import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlatformProxy } from "wrangler";

import { createMigratedLocalD1 } from "../../tests/local-d1";
import { createD1PlayerRepository } from "./d1";

// Fixtures are written with plain SQL (not through the repository under
// test). Rows are inserted out of order on purpose: the repository orders
// players by name, category history by date and positions by year.

describe("D1 PlayerRepository", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
    const db = proxy.env.DB;
    await db.batch([
      db.prepare(
        "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/images/clubs/regatas.png')"
      ),
      db.prepare(
        "INSERT INTO players (id, slug, name, club_id) VALUES " +
          "(1, 'zoe-zarate', 'Zoe Zárate', NULL), " +
          "(2, 'angel-ortiz', 'Ángel Ortiz', 'regatas'), " +
          "(3, 'bruno-diaz', 'Bruno Díaz', NULL)"
      ),
      db.prepare(
        "INSERT INTO player_categories (player_id, since, category_id) VALUES " +
          "(2, '2026-08-28', 'tercera'), (2, '2026-01-01', 'cuarta'), " +
          "(1, '2026-01-01', 'primera')"
      ),
      db.prepare(
        "INSERT INTO player_positions (player_id, year, position) VALUES " +
          "(2, 2026, 'zaguero'), (2, 2025, 'delantero'), (1, 2026, 'delantero')"
      ),
    ]);
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("lists every player by name, with the slug as id and the history in order", async () => {
    await expect(
      createD1PlayerRepository(proxy.env.DB).list()
    ).resolves.toEqual([
      {
        id: "angel-ortiz",
        nombreOficial: "Ángel Ortiz",
        categorias: [
          { desde: "2026-01-01", categoria: "Cuarta" },
          { desde: "2026-08-28", categoria: "Tercera" },
        ],
        posiciones: [
          { anio: 2025, posicion: "delantero" },
          { anio: 2026, posicion: "zaguero" },
        ],
      },
      { id: "bruno-diaz", nombreOficial: "Bruno Díaz" },
      {
        id: "zoe-zarate",
        nombreOficial: "Zoe Zárate",
        categorias: [{ desde: "2026-01-01", categoria: "Primera" }],
        posiciones: [{ anio: 2026, posicion: "delantero" }],
      },
    ]);
  });
});
