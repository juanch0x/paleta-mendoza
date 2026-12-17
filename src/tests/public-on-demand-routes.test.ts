import { readdir, readFile } from "node:fs/promises";
import type { APIContext } from "astro";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  LIVE_CACHE_CONTROL,
  PUBLIC_CACHE_CONTROL,
} from "../server/public/cache";
import type { PublicSources } from "../server/public/pages";
import { failedPage, notFoundPage } from "../server/public/responses";

// D1 failing on every read: the data routes must answer an uncached 503.
const failingSources = vi.hoisted(
  (): PublicSources => ({
    players: { list: () => Promise.reject(new Error("D1_ERROR: detail")) },
    categories: { list: () => Promise.reject(new Error("D1_ERROR: detail")) },
    archives: {
      list: async () => [],
      playerSlugs: async () => [],
    },
    pages: {
      statistics: () => Promise.reject(new Error("D1_ERROR: detail")),
      annualFigures: () => Promise.reject(new Error("D1_ERROR: detail")),
      profile: () => Promise.reject(new Error("D1_ERROR: detail")),
      sitemap: () => Promise.reject(new Error("D1_ERROR: detail")),
    },
  })
);
vi.mock("@/server/public/sources", () => ({
  publicSources: async () => failingSources,
}));

// The public pages that read players from D1 (issue 09). Astro pages cannot
// be imported here, so their source is checked.
const PUBLIC_PAGES = [
  "../pages/jugadores/index.astro",
  "../pages/jugadores/[id]/[...periodo].astro",
  "../pages/estadisticas/[...slug].astro",
];
const PUBLIC_DATA_ROUTES = [
  "../pages/jugadores/registro.json.ts",
  "../pages/sitemap-jugadores.xml.ts",
];

const source = (path: string) =>
  readFile(new URL(path, import.meta.url), "utf8");

describe("public routes that read D1", () => {
  it.each([...PUBLIC_PAGES, ...PUBLIC_DATA_ROUTES])(
    "%s renders on demand with the public cache policy",
    async path => {
      const page = await source(path);
      expect(page).toContain("export const prerender = false;");
      expect(page).toContain("setPublicCache(");
      expect(page).toContain("publicSources()");
    }
  );

  it.each(PUBLIC_PAGES)(
    "%s redirects the no-slash URL and answers the error page when D1 fails",
    async path => {
      const page = await source(path);
      expect(page).toContain("trailingSlashRedirect(Astro.url)");
      expect(page).toContain("Astro.redirect(slashed, 301)");
      expect(page).toContain("return failedPage();");
    }
  );

  it("reads the finished tournaments from D1, with no archive JSON left", async () => {
    const sources = await source("../server/public/sources.ts");
    expect(sources).toContain(
      "archives: createD1ArchivedTournamentRepository("
    );
    const files = await readdir(new URL("../", import.meta.url), {
      recursive: true,
    });
    expect(files.filter(file => file.startsWith("data/torneos"))).toEqual([]);
  });

  it("the diagnostics page renders on demand from D1 and is never cached", async () => {
    const page = await source("../pages/torneo/diagnostico.astro");
    expect(page).toContain("export const prerender = false;");
    expect(page).toContain('"Cache-Control", "no-store"');
  });

  it("caches public responses for one minute", () => {
    expect(PUBLIC_CACHE_CONTROL).toBe("public, max-age=60");
  });

  it("caches the tournament in progress for ten seconds only, page and JSON", async () => {
    expect(LIVE_CACHE_CONTROL).toBe("public, max-age=10");
    expect(await source("../pages/torneos/[slug].astro")).toContain(
      "setPublicCache(Astro.response.headers, summary.inProgress);"
    );
  });

  it("the error page renders on demand, uncached, with no error detail", async () => {
    const page = await source("../pages/500.astro");
    expect(page).toContain("export const prerender = false;");
    expect(page).toContain("setNoStore(Astro.response.headers)");
    expect(page).toContain("No pudimos cargar esta página");
    expect(page).not.toContain("Astro.props.error");
  });

  it("empty 404 and 500 page responses, so Astro serves its error pages", () => {
    expect(notFoundPage().status).toBe(404);
    expect(notFoundPage().body).toBeNull();
    expect(failedPage().status).toBe(500);
    expect(failedPage().body).toBeNull();
  });

  it("redirects erik-castro to the trailing-slash URL of eric-castro", async () => {
    const config = await source("../../astro.config.ts");
    expect(config).toContain(
      '"/jugadores/erik-castro": "/jugadores/eric-castro/"'
    );
  });
});

describe("data routes when D1 fails", () => {
  let logged: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => logged.mockRestore());

  const context = {
    site: new URL("https://example.test/"),
    url: new URL("https://example.test/"),
  } as APIContext;

  it.each([
    ["registro.json", () => import("../pages/jugadores/registro.json")],
    ["sitemap-jugadores.xml", () => import("../pages/sitemap-jugadores.xml")],
  ])("%s answers an uncached 503 with no error detail", async (_, route) => {
    const { GET } = await route();
    const response = await GET(context);
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).not.toContain("D1_ERROR");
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
    expect(text).toContain("Disallow: /api/");
    expect(text).toContain(
      "Sitemap: https://example.test/sitemap-jugadores.xml"
    );
  });
});
