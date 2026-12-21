import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

// The evento pages render on demand from D1 (issue 34), at the URLs printed
// on the QR codes. Astro pages cannot be rendered here (Vitest 3, Astro 7),
// so their source is checked.

const source = (path: string) =>
  readFile(new URL(path, import.meta.url), "utf8");

const PAGES = [
  ["../pages/eventos/[slug].astro", "general"],
  ["../pages/eventos/[slug]/agenda.astro", "agenda"],
] as const;

describe("evento pages", () => {
  it.each(PAGES)(
    "%s is a light D1 shell around the endpoint island",
    async (path, view) => {
      const page = await source(path);
      expect(page).toContain("export const prerender = false;");
      expect(page).not.toContain("getStaticPaths");
      expect(page).not.toContain("@/data/events");
      expect(page).toContain("resolveTournamentShell(");
      expect(page).toContain("await eventoSources()");
      expect(page).toContain(
        "setPublicCache(Astro.response.headers, summary.inProgress)"
      );
      expect(page).toContain("src={eventoDataPath(summary.slug)}");
      expect(page).toContain(`evento={{ view: "${view}", identity }}`);
    }
  );

  it.each(PAGES)(
    "%s redirects the no-slash URL, and answers 404 for a draft or an unknown slug",
    async path => {
      const page = await source(path);
      expect(page).toContain("trailingSlashRedirect(Astro.url)");
      expect(page).toContain("Astro.redirect(slashed, 301)");
      expect(page).toContain(
        'if (page.kind === "not-found") return notFoundPage();'
      );
      expect(page).toContain("return failedPage();");
    }
  );

  it("the endpoint serves eventos through the torneo response", async () => {
    const route = await source("../pages/api/eventos/[slug].json.ts");
    expect(route).toContain("export const prerender = false;");
    expect(route).toContain(
      "tournamentDataResponse(await eventoSources(), params.slug)"
    );
  });

  it("eventos are read from their own repository, never the federation one", async () => {
    const sources = await source("../server/public/evento-sources.ts");
    expect(sources).toContain("createD1EventoRepository(");
    expect(sources).not.toContain("createD1ArchivedTournamentRepository");
  });
});
