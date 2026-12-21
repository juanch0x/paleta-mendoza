import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

// Astro pages cannot be rendered in Vitest. The filtering is tested where it
// lives: `filterPlayerList` (src/domain/player-search.test.ts), the DOM
// wiring (src/components/admin/players/player-filter.dom.test.ts) and what
// each row holds (src/server/admin/players.test.ts). This pins only that the
// page hands the wiring the hooks it reads, and keeps nothing in the URL.
const page = await readFile(
  new URL("../pages/admin/jugadores/index.astro", import.meta.url),
  "utf8"
);

describe("players admin list: category and position filters", () => {
  it("draws the hooks the filter wiring reads and runs it", () => {
    for (const hook of [
      'id="player-filter"',
      'id="category-filter"',
      'id="position-filter"',
      'id="player-count"',
      'id="player-list"',
      'id="player-empty"',
      'data-category={player.categoryId ?? ""}',
      'data-position={player.posicion ?? ""}',
    ]) {
      expect(page).toContain(hook);
    }
    expect(page).toContain("setUpPlayerFilter()");
  });

  it("keys the category options by id and keeps nothing in the URL", () => {
    expect(page).toContain("({ id, name }) => ({ value: id, label: name })");
    expect(page).not.toContain("history.replaceState");
    expect(page).not.toContain("searchParams.set");
  });
});
