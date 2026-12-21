import { access, readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

// Issue 41: the Sheets pages under /torneo are gone. Every tournament lives
// at /torneos/<slug>/ on D1, and old /torneo links land on /torneos/.

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false
  );

const redirectOf = async (pathname: string, method = "GET") => {
  const { ALL } = await import("../pages/torneo/[...rest]");
  let target: { path: string; status?: number } | undefined;
  const response = await ALL({
    request: new Request(`https://example.test${pathname}`, { method }),
    redirect: (path: string, status?: number) => {
      target = { path, status };
      return new Response(null, { status, headers: { Location: path } });
    },
  } as unknown as Parameters<typeof ALL>[0]);
  return { target, response };
};

describe("/torneo after its removal", () => {
  it("renders on demand, so the Worker answers the redirect", async () => {
    const route = await import("../pages/torneo/[...rest]");
    expect(route.prerender).toBe(false);
  });

  it.each([
    "/torneo",
    "/torneo/",
    "/torneo/agenda/",
    "/torneo/export/",
    "/torneo/diagnostico/",
  ])("redirects %s to /torneos/ with a 301", async pathname => {
    const { target, response } = await redirectOf(pathname);
    expect(target).toEqual({ path: "/torneos/", status: 301 });
    expect(response.status).toBe(301);
  });

  it("redirects a non-GET request too", async () => {
    const { target } = await redirectOf("/torneo/", "POST");
    expect(target).toEqual({ path: "/torneos/", status: 301 });
  });

  it.each([
    "src/pages/torneo.astro",
    "src/pages/torneo/agenda.astro",
    "src/pages/torneo/export.astro",
    "src/pages/torneo/diagnostico.astro",
    "src/pages/api/torneo-diagnostico.ts",
    "src/server/torneo-diagnostico.ts",
    "src/data/tournament-diagnostics.ts",
    "src/data/tournament-export.ts",
    "src/data/tournament-availability.ts",
    "src/data/active-tournament-config.ts",
    "src/components/tournament/TournamentExport.tsx",
    "src/components/tournament/TournamentExportPdf.tsx",
  ])("%s is deleted", async path => {
    expect(await exists(path)).toBe(false);
  });

  it.each(["src/pages/index.astro", "src/pages/torneos/index.astro"])(
    "%s has no /torneo card",
    async path => {
      const page = await readFile(path, "utf8");
      expect(page).not.toMatch(/href="\/torneo\//);
      expect(page).not.toContain("hasActiveTournament");
      expect(page).not.toContain("activeTournamentConfig");
    }
  );

  it("the header links only to /torneos", async () => {
    const header = await readFile("src/components/Header.astro", "utf8");
    expect(header).not.toMatch(/href="\/torneo\//);
  });

  it("cannot enter the sitemap: the redirect route is on demand and the config lists no /torneo page", async () => {
    // @astrojs/sitemap lists prerendered pages and `customPages` only.
    const route = await readFile("src/pages/torneo/[...rest].ts", "utf8");
    expect(route).toContain("export const prerender = false;");

    const config = await readFile("astro.config.ts", "utf8");
    expect(config).not.toContain("customPages");
    expect(config).not.toMatch(/["'`]\/torneo(\/|["'`])/);
  });

  it("/torneos still lists the published tournaments from D1", async () => {
    // The order (the tournament in progress first) is pinned in
    // src/server/public/tournaments.test.ts and the repository test.
    const page = await readFile("src/pages/torneos/index.astro", "utf8");
    expect(page).toContain("export const prerender = false;");
    expect(page).toContain(
      "await listPublishedTournaments(await tournamentSources())"
    );
    expect(page).toContain("tournaments.map(torneo =>");
    expect(page).toContain("href={`/torneos/${torneo.slug}/`}");
    expect(page).toContain('torneo.inProgress ? "En curso" : torneo.fecha');
  });
});
