import { readFile } from "node:fs/promises";
import type { APIContext } from "astro";
import { describe, expect, it } from "vitest";

import { PUBLIC_CACHE_CONTROL } from "../server/public/cache";

// The public routes that read players from D1 (issue 09). Astro pages cannot
// be imported here, so their source is checked.
const PUBLIC_ROUTES = [
  "../pages/jugadores/index.astro",
  "../pages/jugadores/[id]/[...periodo].astro",
  "../pages/estadisticas/[...slug].astro",
  "../pages/jugadores/registro.json.ts",
  "../pages/sitemap-jugadores.xml.ts",
];

const source = (path: string) =>
  readFile(new URL(path, import.meta.url), "utf8");

describe("public routes that read D1", () => {
  it.each(PUBLIC_ROUTES)(
    "%s renders on demand with the public cache policy",
    async path => {
      const page = await source(path);
      expect(page).toContain("export const prerender = false;");
      expect(page).toContain("setPublicCache(");
      expect(page).toContain("publicSources()");
      expect(page).not.toContain("jsonPlayerRepository");
    }
  );

  it("the diagnostics page renders on demand from D1 and is never cached", async () => {
    const page = await source("../pages/torneo/diagnostico.astro");
    expect(page).toContain("export const prerender = false;");
    expect(page).toContain('"Cache-Control", "no-store"');
    expect(page).not.toContain("jsonPlayerRepository");
  });

  it("caches public responses for one minute", () => {
    expect(PUBLIC_CACHE_CONTROL).toBe("public, max-age=60");
  });
});

describe("robots.txt", () => {
  it("lists the static and the on-demand sitemaps", async () => {
    const { GET } = await import("../pages/robots.txt");
    const response = await GET({
      site: new URL("https://example.test/"),
    } as APIContext);
    const text = await response.text();
    expect(text).toContain("Sitemap: https://example.test/sitemap-index.xml");
    expect(text).toContain(
      "Sitemap: https://example.test/sitemap-jugadores.xml"
    );
  });
});
