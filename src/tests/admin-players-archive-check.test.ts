import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

// `playerListPage` decides what the banner holds (tested in
// src/server/admin/players.test.ts); this pins that the list page runs the
// check on D1 and renders both outcomes.
describe("players admin list: archive player check", () => {
  it("runs the archive player check and renders the banner or the failure notice", async () => {
    const page = await readFile(
      new URL("../pages/admin/jugadores/index.astro", import.meta.url),
      "utf8"
    );

    expect(page).toContain(
      "archiveCheck: async () => listArchivePlayerProblems(await publicSources())"
    );
    expect(page).toContain('view.archiveCheck?.kind === "problems"');
    expect(page).toContain('id="archive-problems"');
    expect(page).toContain(
      "Estos jugadores jugaron un torneo en una categoría inferior a su"
    );
    expect(page).toContain('view.archiveCheck?.kind === "failed"');
    expect(page).toContain('id="archive-check-failed"');
  });
});
