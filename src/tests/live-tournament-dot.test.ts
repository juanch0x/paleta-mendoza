import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";

import type { LiveTournament } from "../data/live-tournament";

// The header's live dot from the database (issue 28). Its browser behavior
// is tested in src/components/live-dot.dom.test.ts; here, the header's
// source and the endpoint route.

const inProgress = vi.hoisted(() => ({
  current: undefined as LiveTournament | undefined,
}));
vi.mock("@/server/public/tournament-sources", () => ({
  tournamentSources: async () => ({
    tournaments: { inProgress: async () => inProgress.current },
  }),
}));

describe("the header's live dot", () => {
  it("no longer reads PUBLIC_TOURNAMENT_ACTIVE", async () => {
    const header = await readFile(
      new URL("../components/Header.astro", import.meta.url),
      "utf8"
    );

    expect(header).not.toContain("hasActiveTournament");
    expect(header).not.toContain("tournament-availability");
    expect(header).not.toContain("PUBLIC_TOURNAMENT_ACTIVE");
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
