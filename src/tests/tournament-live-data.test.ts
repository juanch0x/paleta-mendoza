import { readdir, readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const tournamentComponents = [
  "src/components/tournament/ActiveTournament.tsx",
  "src/components/tournament/TournamentAgenda.tsx",
];

describe("tournament live data sources", () => {
  it("uses the configured CSVs in development too, without a mock-data escape hatch", async () => {
    const sources = await Promise.all(
      [...tournamentComponents, ".env.example"].map(path =>
        readFile(path, "utf8")
      )
    );

    expect(sources.join("\n")).not.toContain("mock-active-tournament");
    expect(sources.join("\n")).not.toContain("PUBLIC_TOURNAMENT_MOCK");
    expect(sources.join("\n")).not.toContain("PUBLIC_TOURNAMENT_STATUS_MOCK");
  });

  it("keeps test files outside Astro's page routes", async () => {
    const entries = await readdir("src/pages/torneo", { withFileTypes: true });

    expect(
      entries.filter(entry => entry.isFile()).map(entry => entry.name)
    ).toEqual(["[...rest].ts"]);
  });
});
