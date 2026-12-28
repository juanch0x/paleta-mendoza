import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { CLUB_LOGO_PATHS, CLUB_LOGOS } from "./club-logos";
import { clubs } from "./clubs";

describe("CLUB_LOGO_PATHS", () => {
  it("lists exactly the logo files in public/images/clubs", () => {
    const files = readdirSync(
      new URL("../../public/images/clubs/", import.meta.url)
    )
      .filter(file => !file.startsWith("."))
      .map(file => `/images/clubs/${file}`)
      .sort();

    expect([...CLUB_LOGO_PATHS].sort()).toEqual(files);
  });

  it("includes the logo of every club in src/data/clubs.ts", () => {
    for (const club of Object.values(clubs)) {
      expect(CLUB_LOGO_PATHS).toContain(club.logo);
    }
  });

  it("gives every logo a label, and no two logos the same one", () => {
    const labels = CLUB_LOGOS.map(logo => logo.label.trim());

    expect(labels.every(Boolean)).toBe(true);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
