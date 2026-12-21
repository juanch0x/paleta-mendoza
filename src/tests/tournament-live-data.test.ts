import { readdir } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("tournament live data sources", () => {
  it("keeps test files outside Astro's page routes", async () => {
    const entries = await readdir("src/pages/torneo", { withFileTypes: true });

    expect(
      entries.filter(entry => entry.isFile()).map(entry => entry.name)
    ).toEqual(["[...rest].ts"]);
  });
});
