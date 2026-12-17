import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";

import type { LiveTournament } from "../data/live-tournament";

// The header's live dot from the database (issue 28). Astro pages cannot be
// rendered here, so `Header.astro` is checked through its source; the
// endpoint is a plain route and is called.

const inProgress = vi.hoisted(() => ({
  current: undefined as LiveTournament | undefined,
}));
vi.mock("@/server/public/tournament-sources", () => ({
  tournamentSources: async () => ({
    tournaments: { inProgress: async () => inProgress.current },
  }),
}));

const source = (path: string) =>
  readFile(new URL(path, import.meta.url), "utf8");

describe("the header's live dot", () => {
  it("no longer reads PUBLIC_TOURNAMENT_ACTIVE", async () => {
    const header = await source("../components/Header.astro");

    expect(header).not.toContain("hasActiveTournament");
    expect(header).not.toContain("tournament-availability");
    expect(header).not.toContain("PUBLIC_TOURNAMENT_ACTIVE");
  });

  it("renders its marks hidden and lets the browser show them", async () => {
    const header = await source("../components/Header.astro");

    expect(header).toMatch(/data-live-tournament-link\s+hidden/);
    expect(header).toMatch(/data-live-tournament-dot\s+hidden/);
  });

  it("asks the endpoint once per page, with no polling", async () => {
    const header = await source("../components/Header.astro");

    expect(header).toContain(
      'document.addEventListener("astro:page-load", () => void loadLiveDot());'
    );
    expect(header.match(/loadLiveDot\(/g)).toHaveLength(1);
    expect(header).not.toContain("setInterval");
    expect(header).not.toContain("setTimeout");
  });
});

describe("/api/torneo-en-juego.json", () => {
  it("renders on demand", async () => {
    const route = await import("../pages/api/torneo-en-juego.json");

    expect(route.prerender).toBe(false);
  });

  it("turns the dot on for the tournament in progress and off without one", async () => {
    const { GET } = await import("../pages/api/torneo-en-juego.json");
    const call = async () =>
      (await (GET as () => Promise<Response>)()).json() as Promise<unknown>;

    inProgress.current = {
      slug: "apertura-villa-emilia-2027",
      nombre: "Apertura · Villa Emilia",
    };
    expect(await call()).toEqual({ tournament: inProgress.current });

    inProgress.current = undefined;
    expect(await call()).toEqual({ tournament: null });
  });
});
