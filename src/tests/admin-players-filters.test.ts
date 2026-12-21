import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

// Astro pages cannot be rendered in Vitest, so this pins the page source:
// `filterPlayerList` decides who matches (src/domain/player-search.test.ts)
// and `playerListPage` what each row and the category options hold
// (src/server/admin/players.test.ts).
const page = await readFile(
  new URL("../pages/admin/jugadores/index.astro", import.meta.url),
  "utf8"
);

describe("players admin list: category and position filters", () => {
  it("offers labeled category and position selects with Todas and Sin cargar", () => {
    expect(page).toContain('id="category-filter"');
    expect(page).toContain('label="Categoría"');
    expect(page).toContain('id="position-filter"');
    expect(page).toContain('label="Posición"');
    expect(page).toContain('const ALL = { value: "", label: "Todas" };');
    expect(page).toContain(
      'const NONE = { value: NOT_LOADED, label: "Sin cargar" };'
    );
    // Labeled, 44px+ tall selects.
    expect(page).toContain(
      'import SelectField from "@/components/admin/SelectField.astro";'
    );
  });

  it("takes the category options from the database", () => {
    expect(page).toContain("categories: await categoryRepository(),");
    expect(page).toContain(
      "...view.categories.map(name => ({ value: name, label: name })),"
    );
  });

  it("shows each player's position next to the category", () => {
    expect(page).toContain('data-category={player.categoria ?? ""}');
    expect(page).toContain('data-position={player.posicion ?? ""}');
    expect(page).toContain("· Posición:");
    expect(page).toContain("? POSITION_LABELS[player.posicion]");
  });

  it("combines name, category and position in the browser", () => {
    expect(page).toContain("filterPlayerList(items, {");
    expect(page).toContain("query: input.value,");
    expect(page).toContain("categoria: category.value,");
    expect(page).toContain("posicion: position.value,");
    expect(page).toContain('category.addEventListener("change", apply);');
    expect(page).toContain('position.addEventListener("change", apply);');
    // Nothing goes into the URL.
    expect(page).not.toContain("history.replaceState");
    expect(page).not.toContain("searchParams.set");
  });

  it("says so when no player matches the filters", () => {
    expect(page).toContain("No hay jugadores con esos filtros.");
  });
});
