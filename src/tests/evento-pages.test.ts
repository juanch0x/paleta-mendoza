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

describe("/eventos and the menu link (issue 35)", () => {
  it("is wired on demand to listEventosPage over the evento repository", async () => {
    const page = await source("../pages/eventos/index.astro");
    expect(page).toContain("export const prerender = false;");
    expect(page).toContain("listEventosPage(await eventoSources())");
    expect(page).not.toContain("tournamentSources");
    expect(page).toContain("trailingSlashRedirect(Astro.url)");
    expect(page).toContain("return failedPage();");
    expect(page).toContain("setPublicCache(Astro.response.headers)");
    expect(page).toContain("href={evento.href}");
    expect(page).toContain("Todavía no hay eventos.");
  });

  it("the header has one fixed Eventos link, desktop and mobile alike", async () => {
    const header = await source("../components/Header.astro");
    expect(header).not.toContain("@/data/events");
    expect(header).not.toMatch(/\b(enMenu|nombreMenu|menuEvents)\b/);
    expect(header.match(/href="\/eventos\/"/g)).toHaveLength(1);
    expect(header).toContain('isActive("/eventos")');
  });

  it("the eventos sitemap lists /eventos/ and the public eventos, apart from the tournament one", async () => {
    const sitemap = await source("../pages/sitemap-eventos.xml.ts");
    expect(sitemap).toContain("export const prerender = false;");
    expect(sitemap).toContain(
      'listTournamentPaths(await eventoSources(), "/eventos/")'
    );
    expect(sitemap).not.toContain("tournamentSources");
    expect(await source("../pages/sitemap-torneos.xml.ts")).not.toContain(
      "eventoSources"
    );
    expect(await source("../pages/robots.txt.ts")).toContain(
      '"sitemap-eventos.xml"'
    );
  });
});

// Issue 44. The noindex decision itself (`eventoRobots`) is tested as data
// over both evento adapters in src/server/public/eventos.test.ts, and the
// JSON's X-Robots-Tag on real responses there. Only the wiring into the
// .astro templates is checked here, as source: rendering them through the
// Astro container fails under this Vitest (Vite 8 dep pre-bundling,
// "Cannot read properties of undefined (reading 'add')", tried 2026-12-22).
describe("unlisted eventos (issue 44)", () => {
  it.each(PAGES)(
    "%s passes the evento's robots directive to the layout",
    async path => {
      const page = await source(path);
      expect(page).toContain("robots={eventoRobots(summary)}");
    }
  );

  it("the layout writes the robots meta only when given a directive", async () => {
    const layout = await source("../layouts/Layout.astro");
    expect(layout).toContain(
      '{robots && <meta name="robots" content={robots} />}'
    );
  });

  it.each([
    "../pages/admin/eventos/nuevo.astro",
    "../pages/admin/eventos/[slug]/editar.astro",
  ])(
    "%s has the labeled checkbox with its hint, posted without JavaScript",
    async path => {
      const page = await source(path);
      expect(page).toContain("<CheckboxField");
      expect(page).toContain('label="Mostrar en la lista de eventos"');
      expect(page).toContain("hint={UNLISTED_HINT}");
      expect(page).toContain('<form method="post"');
    }
  );

  it("the checkbox's whole label is a target at least 44px tall", async () => {
    const field = await source("../components/admin/CheckboxField.astro");
    expect(field).toContain('type="checkbox"');
    expect(field).toMatch(/<label\s+for=\{id\}\s+class="flex min-h-11 /);
    expect(field).toContain("size-7");
    expect(field).toContain("aria-describedby={hintId}");
  });

  it("the admin list shows the unlisted mark", async () => {
    const page = await source("../pages/admin/eventos/index.astro");
    expect(page).toContain("{evento.unlistedLabel}");
  });
});
