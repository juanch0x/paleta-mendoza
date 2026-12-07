import { describe, expect, it } from "vitest";

import {
  assertArchivedPlayersInRegistry,
  buildAdminSeedSql,
  buildClubSeedSql,
  buildPlayerSeedSql,
  buildPlayerSeedStatements,
  PLAYER_SEED_ROWS_PER_STATEMENT,
  playerImportRefusal,
} from "./seed";

describe("buildAdminSeedSql", () => {
  it("inserts the email trimmed and lowercase and skips an existing admin", () => {
    expect(buildAdminSeedSql("  Owner@Example.com ")).toBe(
      "INSERT INTO admins (email) VALUES ('owner@example.com')\n" +
        "ON CONFLICT (email) DO NOTHING;\n"
    );
  });

  it("escapes single quotes", () => {
    expect(buildAdminSeedSql("o'brien@example.com")).toContain(
      "'o''brien@example.com'"
    );
  });

  it("refuses something that is not an email", () => {
    expect(() => buildAdminSeedSql("")).toThrow();
    expect(() => buildAdminSeedSql("owner")).toThrow();
    expect(() => buildAdminSeedSql("a b@example.com")).toThrow();
  });
});

describe("buildClubSeedSql", () => {
  it("inserts each club and skips slugs that already exist", () => {
    const sql = buildClubSeedSql([
      { id: "regatas", name: "Regatas", logoPath: "/images/clubs/regatas.png" },
    ]);

    expect(sql).toBe(
      "INSERT INTO clubs (id, name, logo_path) VALUES\n" +
        "  ('regatas', 'Regatas', '/images/clubs/regatas.png')\n" +
        "ON CONFLICT (id) DO NOTHING;\n"
    );
  });

  it("escapes single quotes in values", () => {
    const sql = buildClubSeedSql([
      { id: "o-higgins", name: "O'Higgins", logoPath: "/o.png" },
    ]);

    expect(sql).toContain("'O''Higgins'");
  });

  it("returns no SQL when there are no clubs", () => {
    expect(buildClubSeedSql([])).toBe("");
  });
});

const CATEGORIES = [
  { id: "primera", name: "Primera", sortOrder: 10 },
  { id: "tercera", name: "Tercera", sortOrder: 30 },
];

describe("buildPlayerSeedSql", () => {
  it("inserts players, then category and position rows found by slug, skipping conflicts", () => {
    const sql = buildPlayerSeedSql(
      [
        {
          id: "ana-prueba",
          nombreOficial: "Ana Prueba",
          categorias: [{ desde: "2026-01-01", categoria: "Tercera" }],
          posiciones: [{ anio: 2026, posicion: "zaguero" }],
        },
      ],
      CATEGORIES
    );

    expect(sql).toBe(
      "INSERT INTO players (slug, name, club_id) VALUES\n" +
        "  ('ana-prueba', 'Ana Prueba', NULL)\n" +
        "ON CONFLICT (slug) DO NOTHING;\n" +
        "\n" +
        "INSERT INTO player_categories (player_id, since, category_id) VALUES\n" +
        "  ((SELECT id FROM players WHERE slug = 'ana-prueba'), '2026-01-01', 'tercera')\n" +
        "ON CONFLICT (player_id, since) DO NOTHING;\n" +
        "\n" +
        "INSERT INTO player_positions (player_id, year, position) VALUES\n" +
        "  ((SELECT id FROM players WHERE slug = 'ana-prueba'), 2026, 'zaguero')\n" +
        "ON CONFLICT (player_id, year) DO NOTHING;\n"
    );
  });

  it("does not import aliases", () => {
    const sql = buildPlayerSeedSql(
      [{ id: "ana-prueba", nombreOficial: "Ana Prueba", alias: ["Anita"] }],
      CATEGORIES
    );

    expect(sql).not.toContain("Anita");
  });

  it("escapes single quotes in names", () => {
    const sql = buildPlayerSeedSql(
      [{ id: "juan-o-brien", nombreOficial: "Juan O'Brien" }],
      CATEGORIES
    );

    expect(sql).toContain("'Juan O''Brien'");
  });

  it("fails, naming the player's file, when a category has no categories row", () => {
    expect(() =>
      buildPlayerSeedSql(
        [
          {
            id: "ana-prueba",
            nombreOficial: "Ana Prueba",
            categorias: [{ desde: "2026-01-01", categoria: "Quinta" }],
          },
        ],
        CATEGORIES
      )
    ).toThrow(
      'src/data/jugadores/ana-prueba.json: the category "Quinta" has no row in categories.'
    );
  });

  it("splits large imports into statements within D1's limits", () => {
    const players = Array.from(
      { length: 2 * PLAYER_SEED_ROWS_PER_STATEMENT + 1 },
      (_, i) => ({
        id: `jugador-${i}`,
        nombreOficial: `Jugador ${"Muy Largo ".repeat(20)}${i}`,
        categorias: [{ desde: "2026-01-01", categoria: "Primera" }],
        posiciones: [{ anio: 2026, posicion: "delantero" as const }],
      })
    );

    const statements = buildPlayerSeedStatements(players, CATEGORIES);

    expect(statements).toHaveLength(9);
    for (const statement of statements) {
      expect(new TextEncoder().encode(statement).length).toBeLessThan(100_000);
      expect(statement).not.toContain("?");
    }
  });

  it("returns no SQL when there are no players", () => {
    expect(buildPlayerSeedSql([], CATEGORIES)).toBe("");
  });
});

describe("playerImportRefusal", () => {
  it("allows the import into an empty players table", () => {
    expect(playerImportRefusal(0, false)).toBeUndefined();
  });

  it("refuses the import when players already has rows, explaining why", () => {
    const refusal = playerImportRefusal(84, false);

    expect(refusal).toContain("players already has 84 rows");
    expect(refusal).toContain("one-time");
    expect(refusal).toContain("--allow-existing");
  });

  it("allows a re-run over existing rows only with --allow-existing", () => {
    expect(playerImportRefusal(84, true)).toBeUndefined();
  });
});

describe("assertArchivedPlayersInRegistry", () => {
  const players = [
    { id: "ana", nombreOficial: "Ana" },
    { id: "beto", nombreOficial: "Beto" },
  ];

  it("accepts archives whose pairs reference registry players", () => {
    expect(() =>
      assertArchivedPlayersInRegistry(players, [
        {
          slug: "torneo",
          parejas: [{ id: "3A-1", jugadores: ["ana", "beto"] }],
        },
      ])
    ).not.toThrow();
  });

  it("fails, naming the archive and pair, when a player is missing from the registry", () => {
    expect(() =>
      assertArchivedPlayersInRegistry(players, [
        {
          slug: "clausura-prueba-2026",
          parejas: [{ id: "3A-3", jugadores: ["ana", "nadie-inventado"] }],
        },
      ])
    ).toThrow(
      "Archived pairs reference players missing from the registry: clausura-prueba-2026 pair 3A-3: nadie-inventado."
    );
  });
});
