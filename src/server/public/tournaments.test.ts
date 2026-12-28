import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { PlatformProxy } from "wrangler";

import { createD1ArchivedTournamentRepository } from "../../data/repositories/d1";
import type {
  ArchiveRecord,
  TournamentSummary,
} from "../../data/repositories/types";
import { createMigratedLocalD1 } from "../../tests/local-d1";
import {
  listPublishedTournaments,
  listTournamentPaths,
  resolveTournamentData,
  resolveTournamentShell,
  type TournamentSources,
} from "./tournaments";

const tournament = (slug: string): ArchiveRecord =>
  ({
    slug,
    nombre: slug,
    fecha: "Octubre 2026",
    edition: "Clausura",
    hostClubName: "Regatas",
    clubId: "regatas",
    clubLogo: "/images/clubs/regatas.png",
    alcance: "Fase de grupos",
    parejas: [],
    partidos: [],
  }) as ArchiveRecord;

const summaryOf = (record: ArchiveRecord): TournamentSummary => ({
  slug: record.slug,
  nombre: record.nombre,
  fecha: record.fecha,
  edition: record.edition,
  hostClubName: record.hostClubName,
  clubId: record.clubId,
  clubLogo: record.clubLogo ?? "",
  inProgress: false,
});

// In repository order: newest first.
const archives = [
  tournament("clausura-villa-emilia-2026"),
  tournament("clausura-regatas-2026"),
];
const summaries = archives.map(summaryOf);
const sources: TournamentSources = {
  tournaments: {
    summaries: async () => summaries,
    summary: async slug => summaries.find(t => t.slug === slug),
    get: async slug => archives.find(t => t.slug === slug),
  },
};

describe("listPublishedTournaments", () => {
  it("lists the finished tournaments in repository order, newest first", async () => {
    expect(await listPublishedTournaments(sources)).toEqual(summaries);
  });
});

describe("resolveTournamentShell", () => {
  it("resolves the summary of a finished tournament by its slug", async () => {
    expect(
      await resolveTournamentShell(sources, "clausura-regatas-2026")
    ).toEqual({ kind: "shell", summary: summaries[1] });
  });

  it("answers not found for an unknown slug", async () => {
    expect(
      await resolveTournamentShell(sources, "apertura-nadie-2026")
    ).toEqual({ kind: "not-found" });
  });

  it("answers not found without a slug", async () => {
    expect(await resolveTournamentShell(sources, undefined)).toEqual({
      kind: "not-found",
    });
  });
});

describe("resolveTournamentData", () => {
  it("resolves a finished tournament by its slug", async () => {
    expect(
      await resolveTournamentData(sources, "clausura-regatas-2026")
    ).toEqual({ kind: "tournament", tournament: archives[1] });
  });

  it("answers not found for an unknown slug", async () => {
    expect(await resolveTournamentData(sources, "apertura-nadie-2026")).toEqual(
      { kind: "not-found" }
    );
  });

  it("answers not found without a slug", async () => {
    expect(await resolveTournamentData(sources, undefined)).toEqual({
      kind: "not-found",
    });
  });
});

describe("listTournamentPaths", () => {
  it("lists /torneos/ and every finished tournament, with a trailing slash", async () => {
    expect(await listTournamentPaths(sources)).toEqual([
      "/torneos/",
      "/torneos/clausura-villa-emilia-2026/",
      "/torneos/clausura-regatas-2026/",
    ]);
  });
});

describe("when D1 fails", () => {
  const fail = async (): Promise<never> => {
    throw new Error("D1_ERROR: no such table: tournaments");
  };
  const failing: TournamentSources = {
    tournaments: { summaries: fail, summary: fail, get: fail },
  };
  const unavailable = { kind: "unavailable" };
  let logged: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => logged.mockRestore());

  it("the tournament list is unavailable", async () => {
    expect(await listPublishedTournaments(failing)).toEqual(unavailable);
  });

  it("a tournament page shell is unavailable, not a 404", async () => {
    expect(
      await resolveTournamentShell(failing, "clausura-regatas-2026")
    ).toEqual(unavailable);
  });

  it("a tournament's data is unavailable, not a 404", async () => {
    expect(
      await resolveTournamentData(failing, "clausura-regatas-2026")
    ).toEqual(unavailable);
  });

  it("the sitemap paths are unavailable", async () => {
    expect(await listTournamentPaths(failing)).toEqual(unavailable);
  });

  it("logs the error type only, never its message", async () => {
    await listPublishedTournaments(failing);
    expect(logged).toHaveBeenCalledWith(
      "Tournament page data failed to load (Error)."
    );
  });
});

// The pages read the D1 repository, which returns the finished tournaments
// and the one in progress (issue 25): a draft answers 404 like an unknown
// slug.
describe("with the D1 repository", () => {
  let proxy: PlatformProxy<{ DB: D1Database }>;
  let d1: TournamentSources;

  beforeAll(async () => {
    proxy = await createMigratedLocalD1();
    await proxy.env.DB.batch(
      [
        "INSERT INTO clubs (id, name, logo_path) VALUES ('regatas', 'Regatas', '/images/clubs/regatas.png')",
        "INSERT INTO tournaments (id, slug, name, club_id, status) VALUES " +
          "(1, 'clausura-regatas-2026', 'Clausura · Regatas', 'regatas', 'finished'), " +
          "(2, 'apertura-regatas-2027', 'Apertura · Regatas', 'regatas', 'in_progress'), " +
          "(3, 'clausura-regatas-2027', 'Clausura · Regatas', 'regatas', 'draft')",
      ].map(sql => proxy.env.DB.prepare(sql))
    );
    d1 = { tournaments: createD1ArchivedTournamentRepository(proxy.env.DB) };
  }, 30_000);

  afterAll(async () => {
    await proxy?.dispose();
  });

  it("resolves the shell and the data of a finished tournament", async () => {
    expect(
      await resolveTournamentShell(d1, "clausura-regatas-2026")
    ).toMatchObject({
      kind: "shell",
      summary: { slug: "clausura-regatas-2026", hostClubName: "Regatas" },
    });
    expect(
      await resolveTournamentData(d1, "clausura-regatas-2026")
    ).toMatchObject({
      kind: "tournament",
      tournament: { slug: "clausura-regatas-2026" },
    });
  });

  it("resolves the shell and the data of the tournament in progress", async () => {
    expect(
      await resolveTournamentShell(d1, "apertura-regatas-2027")
    ).toMatchObject({
      kind: "shell",
      summary: { slug: "apertura-regatas-2027", inProgress: true },
    });
    expect(
      await resolveTournamentData(d1, "apertura-regatas-2027")
    ).toMatchObject({
      kind: "tournament",
      tournament: { slug: "apertura-regatas-2027" },
    });
  });

  it("answers not found once the tournament in progress goes back to draft", async () => {
    await proxy.env.DB.prepare(
      "UPDATE tournaments SET status = 'draft' WHERE id = 2"
    ).run();
    try {
      expect(await resolveTournamentShell(d1, "apertura-regatas-2027")).toEqual(
        { kind: "not-found" }
      );
      expect(await resolveTournamentData(d1, "apertura-regatas-2027")).toEqual({
        kind: "not-found",
      });
    } finally {
      await proxy.env.DB.prepare(
        "UPDATE tournaments SET status = 'in_progress' WHERE id = 2"
      ).run();
    }
  });

  it("keeps the tournament in progress out of the stats reads (list)", async () => {
    const repository = createD1ArchivedTournamentRepository(proxy.env.DB);

    expect((await repository.list()).map(t => t.slug)).toEqual([
      "clausura-regatas-2026",
    ]);
  });

  it("answers not found for a draft", async () => {
    expect(await resolveTournamentShell(d1, "clausura-regatas-2027")).toEqual({
      kind: "not-found",
    });
    expect(await resolveTournamentData(d1, "clausura-regatas-2027")).toEqual({
      kind: "not-found",
    });
  });

  it("lists the tournament in progress first, then the finished one, on /torneos and in the sitemap", async () => {
    expect(
      (await listPublishedTournaments(d1)) as { slug: string }[]
    ).toMatchObject([
      { slug: "apertura-regatas-2027", inProgress: true },
      { slug: "clausura-regatas-2026", inProgress: false },
    ]);
    expect(await listTournamentPaths(d1)).toEqual([
      "/torneos/",
      "/torneos/apertura-regatas-2027/",
      "/torneos/clausura-regatas-2026/",
    ]);
  });
});
