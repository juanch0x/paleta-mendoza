import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createInMemoryTournamentRepository } from "../../data/repositories/memory";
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
  archives: createInMemoryTournamentRepository(archives, players),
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

describe("what each page reads in full", () => {
  /** The sources, recording the slugs whose full records were read. */
  const recording = () => {
    const read: string[][] = [];
    const repository = createInMemoryTournamentRepository(archives, players);
    return {
      read,
      sources: {
        ...sources,
        archives: {
          ...repository,
          list: () => Promise.reject(new Error("list() is not for pages")),
          records: async (slugs: readonly string[]) => {
            read.push([...slugs]);
            return repository.records(slugs);
          },
        },
      } satisfies PublicSources,
    };
  };

  it("the annual tables read no tournament in full, only the shown category's figures over the period", async () => {
    const { read, sources } = recording();
    const asked: [string[], string][] = [];
    const figures: PublicSources = {
      ...sources,
      archives: {
        ...sources.archives,
        annualFigures: async (slugs, categoria) => {
          asked.push([[...slugs], categoria]);
          return sources.archives.annualFigures(slugs, categoria);
        },
      },
    };
    await resolveStatisticsPage(figures, "tercera/2025", { published: true });
    expect(read).toEqual([]);
    expect(asked).toEqual([[["clausura-2025"], "Tercera"]]);
  });

  it("a profile reads only the tournaments of the period shown", async () => {
    const { read, sources } = recording();
    await resolveProfilePage(sources, { id: "ana-alfa", periodo: "2026" });
    expect(read).toEqual([["clausura-2026"]]);
  });

  it("the player list and the sitemap read no tournament in full", async () => {
    const { read, sources } = recording();
    await listPublicPlayers(sources);
    await listOnDemandPaths(sources, { statisticsPublished: true });
    expect(read).toEqual([]);
  });

  it("an unknown period reads no tournament in full", async () => {
    const { read, sources } = recording();
    await resolveStatisticsPage(sources, "tercera/1999", { published: true });
    await resolveProfilePage(sources, { id: "ana-alfa", periodo: "1999" });
    expect(read).toEqual([]);
  });
});

describe("when D1 fails", () => {
  const failing: PublicSources = {
    ...sources,
    players: { list: () => Promise.reject(new Error("D1_ERROR")) },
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
