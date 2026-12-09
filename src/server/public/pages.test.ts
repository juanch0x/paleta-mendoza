import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createInMemoryPublicReads,
  createInMemoryTournamentRepository,
} from "../../data/repositories/memory";
import type { ArchiveRecord, Category } from "../../data/repositories/types";
import type { ArchivedPareja } from "../../domain/archived-tournament";
import type { Player } from "../../domain/player";
import {
  buildSitemapXml,
  listOnDemandPaths,
  listPublicPlayers,
  resolveProfilePage,
  resolveStatisticsPage,
  type PublicSources,
} from "./pages";

const categories: Category[] = [
  { id: "primera", name: "Primera", sortOrder: 10 },
  { id: "segunda", name: "Segunda", sortOrder: 20 },
  { id: "tercera", name: "Tercera", sortOrder: 30 },
];

const player = (id: string, extra: Partial<Player> = {}): Player => ({
  id,
  nombreOficial: id,
  ...extra,
});

const enTercera = {
  categorias: [{ desde: "2025-01-01", categoria: "Tercera" }],
  posiciones: [
    { anio: 2025, posicion: "delantero" as const },
    { anio: 2026, posicion: "delantero" as const },
  ],
};

const players: Player[] = [
  player("ana-alfa", enTercera),
  player("bea-beta"),
  player("carla-gamma", enTercera),
  player("dora-delta"),
  // Loaded only for unofficial events: no public profile.
  player("eva-epsilon"),
];

const pareja = (id: string, jugadores: [string, string]): ArchivedPareja => ({
  id,
  categoria: "Tercera",
  nombre: jugadores.join(" / "),
  jugadores,
});

const archive = (slug: string, fecha: string): ArchiveRecord => {
  const winner = pareja("3A-1", ["ana-alfa", "bea-beta"]);
  const loser = pareja("3A-2", ["carla-gamma", "dora-delta"]);
  return {
    slug,
    nombre: slug,
    fecha: "Octubre",
    edition: "Clausura",
    hostClubName: "Club",
    clubId: "regatas",
    alcance: "Federación",
    parejas: [winner, loser],
    partidos: [
      {
        id: "1",
        categoria: "Tercera",
        fase: "final",
        fecha,
        a: { tipo: "pareja", pareja: winner },
        b: { tipo: "pareja", pareja: loser },
        sets: [
          [12, 5],
          [12, 6],
        ],
      },
    ],
  } as ArchiveRecord;
};

const archives = [
  archive("clausura-2025", "2025-10-10"),
  archive("clausura-2026", "2026-10-10"),
];

const sources: PublicSources = {
  players: { list: async () => players },
  categories: { list: async () => categories },
  archives: createInMemoryTournamentRepository(archives),
  pages: createInMemoryPublicReads({ records: archives, players, categories }),
};

describe("listPublicPlayers", () => {
  it("leaves out players without a public profile", async () => {
    const listed = (await listPublicPlayers(sources)) as Player[];
    expect(listed.map(p => p.id)).toEqual([
      "ana-alfa",
      "bea-beta",
      "carla-gamma",
      "dora-delta",
    ]);
  });
});

describe("resolveProfilePage", () => {
  it("resolves every year together at the bare profile URL", async () => {
    const page = await resolveProfilePage(sources, { id: "ana-alfa" });
    expect(page).toMatchObject({
      kind: "profile",
      player: { id: "ana-alfa" },
      view: { path: "" },
      categories,
    });
    if (page.kind === "profile")
      expect(page.view.torneos.map(t => t.slug).sort()).toEqual([
        "clausura-2025",
        "clausura-2026",
      ]);
  });

  it("resolves a single year of the player", async () => {
    const page = await resolveProfilePage(sources, {
      id: "ana-alfa",
      periodo: "2025",
    });
    expect(page.kind).toBe("profile");
    if (page.kind === "profile")
      expect(page.view.torneos.map(t => t.slug)).toEqual(["clausura-2025"]);
  });

  it("answers not found for an unknown player", async () => {
    expect(await resolveProfilePage(sources, { id: "nadie" })).toEqual({
      kind: "not-found",
    });
  });

  it("answers not found for a player without a public profile", async () => {
    expect(await resolveProfilePage(sources, { id: "eva-epsilon" })).toEqual({
      kind: "not-found",
    });
  });

  it("answers not found for a period the player did not play", async () => {
    expect(
      await resolveProfilePage(sources, { id: "ana-alfa", periodo: "1999" })
    ).toEqual({ kind: "not-found" });
  });
});

describe("resolveStatisticsPage", () => {
  const published = { published: true };

  it("shows the highest category of the latest period at /estadisticas", async () => {
    const page = await resolveStatisticsPage(sources, undefined, published);
    expect(page).toMatchObject({
      kind: "statistics",
      categorias: ["Primera", "Segunda", "Tercera"],
      categoria: "Primera",
      tables: [],
      view: { path: "" },
    });
  });

  it("shows one category and period", async () => {
    const page = await resolveStatisticsPage(
      sources,
      "tercera/2025",
      published
    );
    expect(page.kind).toBe("statistics");
    if (page.kind !== "statistics") return;
    expect(page.categoria).toBe("Tercera");
    expect(page.view.torneos.map(t => t.slug)).toEqual(["clausura-2025"]);
    expect(page.tables.map(t => t.categoria)).toEqual(["Tercera"]);
    expect(page.tables[0].filas.map(fila => fila.player.id)).toEqual([
      "ana-alfa",
      "carla-gamma",
    ]);
  });

  it("answers not found for an unknown category", async () => {
    expect(await resolveStatisticsPage(sources, "quinta", published)).toEqual({
      kind: "not-found",
    });
  });

  it("answers not found for an unknown period", async () => {
    expect(
      await resolveStatisticsPage(sources, "tercera/1999", published)
    ).toEqual({ kind: "not-found" });
  });

  it("answers not found everywhere while statistics are unpublished", async () => {
    expect(
      await resolveStatisticsPage(sources, undefined, { published: false })
    ).toEqual({ kind: "not-found" });
  });
});

describe("listOnDemandPaths", () => {
  it("lists the index, every public profile period and every statistics page", async () => {
    const paths = (await listOnDemandPaths(sources, {
      statisticsPublished: true,
    })) as string[];
    expect(paths).toContain("/jugadores/");
    expect(paths).toContain("/jugadores/ana-alfa/");
    expect(paths).toContain("/jugadores/ana-alfa/2025/");
    expect(paths).toContain("/estadisticas/");
    expect(paths).toContain("/estadisticas/primera/");
    expect(paths).toContain("/estadisticas/tercera/2025/");
    expect(paths.some(path => path.includes("eva-epsilon"))).toBe(false);
  });

  it("lists no statistics pages while they are unpublished", async () => {
    const paths = (await listOnDemandPaths(sources, {
      statisticsPublished: false,
    })) as string[];
    expect(paths.some(path => path.startsWith("/estadisticas"))).toBe(false);
  });

  it("lists only paths that resolve to a page", async () => {
    const paths = (await listOnDemandPaths(sources, {
      statisticsPublished: true,
    })) as string[];
    for (const path of paths) {
      const [section, first, ...rest] = path.split("/").filter(Boolean);
      const page =
        section === "jugadores"
          ? first === undefined
            ? { kind: "index" }
            : await resolveProfilePage(sources, {
                id: first,
                periodo: rest.join("/") || undefined,
              })
          : await resolveStatisticsPage(
              sources,
              [first, ...rest].filter(Boolean).join("/") || undefined,
              { published: true }
            );
      expect(page.kind, path).not.toBe("not-found");
    }
  });
});

describe("what each page reads", () => {
  /**
   * The sources, recording each page read. The tournament repository is
   * off limits to these pages, except who played for the player list.
   */
  const recording = () => {
    const calls: string[] = [];
    const pages = createInMemoryPublicReads({
      records: archives,
      players,
      categories,
    });
    const refuse = () => Promise.reject(new Error("not for these pages"));
    return {
      calls,
      sources: {
        ...sources,
        archives: {
          list: refuse,
          outlines: refuse,
          outlinesOf: refuse,
          records: refuse,
          playerSlugs: sources.archives.playerSlugs,
        },
        pages: {
          statistics: async request => {
            calls.push(`statistics ${request.categoria} "${request.periodo}"`);
            return pages.statistics(request);
          },
          annualFigures: async (slugs, categoria) => {
            calls.push(`annualFigures ${slugs.join(",")} ${categoria}`);
            return pages.annualFigures(slugs, categoria);
          },
          profile: async slug => {
            calls.push(`profile ${slug}`);
            return pages.profile(slug);
          },
          sitemap: async () => {
            calls.push("sitemap");
            return pages.sitemap();
          },
        },
      } satisfies PublicSources,
    };
  };

  it("the annual tables read once when the guessed period and category are the ones shown", async () => {
    const { calls, sources } = recording();
    await resolveStatisticsPage(sources, "tercera/2025", { published: true });
    await resolveStatisticsPage(sources, undefined, { published: true });
    expect(calls).toEqual([
      'statistics tercera "2025"',
      'statistics undefined ""',
    ]);
  });

  it("the annual tables ask for the figures again when the guess is not the period shown", async () => {
    const { calls, sources } = recording();
    const wrong: PublicSources = {
      ...sources,
      pages: {
        ...sources.pages,
        statistics: async request => ({
          ...(await sources.pages.statistics(request)),
          guess: { categoria: "Tercera", slugs: ["otro"], filas: [] },
        }),
      },
    };
    const page = await resolveStatisticsPage(wrong, "tercera/2025", {
      published: true,
    });
    expect(calls).toEqual([
      'statistics tercera "2025"',
      "annualFigures clausura-2025 Tercera",
    ]);
    expect(page).toEqual(
      await resolveStatisticsPage(sources, "tercera/2025", { published: true })
    );
  });

  it("a profile and the sitemap read once each, and no tournament", async () => {
    const { calls, sources } = recording();
    await resolveProfilePage(sources, { id: "ana-alfa", periodo: "2026" });
    await listOnDemandPaths(sources, { statisticsPublished: true });
    await listPublicPlayers(sources);
    expect(calls).toEqual(["profile ana-alfa", "sitemap"]);
  });

  it("an unknown period reads nothing more", async () => {
    const { calls, sources } = recording();
    await resolveStatisticsPage(sources, "tercera/1999", { published: true });
    await resolveProfilePage(sources, { id: "ana-alfa", periodo: "1999" });
    expect(calls).toEqual(['statistics tercera "1999"', "profile ana-alfa"]);
  });
});

describe("when D1 fails", () => {
  const fail = () => Promise.reject(new Error("D1_ERROR"));
  const failing: PublicSources = {
    ...sources,
    players: { list: fail },
    pages: {
      statistics: fail,
      annualFigures: fail,
      profile: fail,
      sitemap: fail,
    },
  };
  const unavailable = { kind: "unavailable" };
  let logged: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => logged.mockRestore());

  it("the player list is unavailable", async () => {
    expect(await listPublicPlayers(failing)).toEqual(unavailable);
  });

  it("a profile is unavailable, not a 404", async () => {
    expect(await resolveProfilePage(failing, { id: "ana-alfa" })).toEqual(
      unavailable
    );
  });

  it("the annual tables are unavailable, not a 404", async () => {
    expect(
      await resolveStatisticsPage(failing, "tercera", { published: true })
    ).toEqual(unavailable);
  });

  it("the sitemap paths are unavailable", async () => {
    expect(
      await listOnDemandPaths(failing, { statisticsPublished: true })
    ).toEqual(unavailable);
  });

  it("logs only the error type", async () => {
    await listPublicPlayers({
      ...sources,
      players: {
        list: () => Promise.reject(new TypeError("secret SQL detail")),
      },
    });
    expect(logged.mock.calls).toEqual([
      ["Public page data failed to load (TypeError)."],
    ]);
  });
});

describe("buildSitemapXml", () => {
  it("writes absolute, escaped URLs", () => {
    expect(
      buildSitemapXml(
        ["/jugadores/", "/jugadores/a&b/"],
        new URL("https://example.test/")
      )
    ).toBe(
      '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
        "<url><loc>https://example.test/jugadores/</loc></url>" +
        "<url><loc>https://example.test/jugadores/a&amp;b/</loc></url>" +
        "</urlset>"
    );
  });
});
