import { describe, expect, it } from "vitest";

import { buildClubSeedSql } from "./seed";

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
