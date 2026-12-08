import { describe, expect, it } from "vitest";

import { buildAdminSeedSql, buildClubSeedSql } from "./seed";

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
