import { describe, expect, it } from "vitest";

// Where "Cerrar sesión" lives: in the panel's sidebar (wide screens) and on
// "Más" (phones, one tap away in the bottom bar of every screen), and
// nowhere else. The two screens the menu itself opens at the top, /admin and
// /admin/mas, have no back link; every other one sets one (to its list, or
// to /admin). This reads the pages' source; admin-shell.test.ts renders the
// menu.

type Source = Record<string, string>;

const pages: Source = import.meta.glob(
  ["../pages/**/*.astro", "../components/admin/**/*.astro"],
  { query: "?raw", import: "default", eager: true }
);

const LAYOUT = "../components/admin/AdminLayout.astro";

/** The opening tag that starts `rest`, up to its `>` outside `{...}` and quotes. */
function openingTag(rest: string): string {
  let depth = 0;
  let quote: string | undefined;
  for (let i = 0; i < rest.length; i++) {
    const char = rest[i];
    if (quote) {
      if (char === quote) quote = undefined;
    } else if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === "{") depth++;
    else if (char === "}") depth--;
    else if (char === ">" && depth === 0) return rest.slice(0, i + 1);
  }
  return rest;
}

/** Each `<AdminLayout ...>` opening tag of a source, attributes and all. */
const layoutTags = (source: string) =>
  source.split("<AdminLayout").slice(1).map(openingTag);

const usesLayout = Object.entries(pages).filter(
  ([file, source]) => file !== LAYOUT && source.includes("<AdminLayout")
);

describe("Cerrar sesión and the back links", () => {
  it("draws Cerrar sesión only in the sidebar and on Más", () => {
    expect(
      Object.entries(pages)
        .filter(([, source]) => source.includes("<LogoutButton"))
        .map(([file]) => file)
        .sort()
    ).toEqual([
      "../components/admin/shell/PanelSidebar.astro",
      "../pages/admin/mas.astro",
    ]);
  });

  it("gives every admin screen a back link, except the menu's own two", () => {
    const topLevel = ["../pages/admin/index.astro", "../pages/admin/mas.astro"];
    const admin = usesLayout.filter(
      ([file]) =>
        !topLevel.includes(file) &&
        (file.startsWith("../pages/admin/") ||
          file.startsWith("../components/admin/"))
    );

    expect(admin.length).toBeGreaterThan(20);
    for (const [file, source] of admin) {
      for (const tag of layoutTags(source)) {
        expect(tag, file).toMatch(/\bbackHref=/);
      }
    }
  });
});
