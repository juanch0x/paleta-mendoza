import { describe, expect, it } from "vitest";

// "Cerrar sesión" lives only on the panel's home, /admin: AdminLayout
// draws it only when a page asks (`logout`), and only that page asks. So
// every other admin screen must lead back there: each one sets a back link
// (to its list, which leads to /admin). The .astro pages cannot be
// rendered under Vitest (see admin-tournament-routes.test.ts), so this
// reads their source.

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
  it("leaves Cerrar sesión out unless a page asks for it", () => {
    expect(pages[LAYOUT]).toMatch(/logout = false/);
    expect(
      Object.entries(pages)
        .filter(([, source]) => source.includes("LogoutButton"))
        .map(([file]) => file)
        .filter(file => !file.endsWith("/LogoutButton.astro"))
    ).toEqual([LAYOUT]);
  });

  it("asks for Cerrar sesión only on /admin", () => {
    expect(
      usesLayout
        .filter(([, source]) =>
          layoutTags(source).some(tag => /\blogout\b/.test(tag))
        )
        .map(([file]) => file)
    ).toEqual(["../pages/admin/index.astro"]);
  });

  it("gives every other admin screen a back link", () => {
    const admin = usesLayout.filter(
      ([file]) =>
        file !== "../pages/admin/index.astro" &&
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
