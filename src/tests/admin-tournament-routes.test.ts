import { describe, expect, it } from "vitest";

import type {
  MatchAdminRepository,
  PairAdminRepository,
  TournamentAdminRepository,
} from "../data/repositories/types";
import {
  RESERVED_TOURNAMENT_SECTIONS,
  RESERVED_TOURNAMENT_SLUGS,
} from "../domain/tournament-validation";
import {
  tournamentRoute,
  type RouteRepositories,
} from "../server/admin/tournament-route";
import {
  TOURNAMENT_ROUTE_HANDLERS,
  type PageResult,
  type Panel,
  type TournamentPageOptions,
} from "../server/admin/tournaments";

// Every tournament page (/admin/torneos/**) and endpoint
// (/api/admin/torneos/**), found from src/pages. The middleware lets
// operators into the Torneos section, so each route must refuse what the
// permission helper refuses: until issue 26, everything for an operator.
//
// The .astro pages cannot be rendered here (Astro's container needs the
// Cloudflare adapter's Vite setup, which does not run under Vitest). So the
// pattern that could go wrong is removed instead of policed: every route
// runs its handler through `tournamentRoute`, which returns the 403 before
// the route does anything else and builds the repositories itself. This
// test holds each route to that helper and its handler, and runs every
// handler through the helper as an operator.

type Source = Record<string, string>;

const pages: Source = import.meta.glob("../pages/admin/torneos/**/*.astro", {
  query: "?raw",
  import: "default",
  eager: true,
});
const endpoints: Source = import.meta.glob(
  "../pages/api/admin/torneos/**/*.{ts,js}",
  { query: "?raw", import: "default", eager: true }
);

/** The categories the migrations seed, as SQL. */
const CATEGORY_SEED = Object.values(
  import.meta.glob<string>("../../drizzle/0003_seed_categories.sql", {
    query: "?raw",
    import: "default",
    eager: true,
  })
).join("\n");

/** The route pattern of a page file, as Astro routes it. */
const routeOf = (file: string) =>
  file
    .replace("../pages", "")
    .replace(/\.(astro|ts|js)$/, "")
    .replace(/\/index$/, "");

const routes = Object.entries({ ...pages, ...endpoints }).map(
  ([file, source]) => ({
    file,
    route: routeOf(file),
    source,
    isPage: file.endsWith(".astro"),
  })
);

const operator: Panel = {
  role: "operator",
  user: {
    id: "u2",
    name: "Operador",
    email: "operador@example.com",
    role: "user",
  },
};

/** Repositories whose factories and methods record every call. */
function recordingRepositories() {
  const calls: string[] = [];
  const record = (name: string) => async (): Promise<never> => {
    calls.push(name);
    throw new Error(`${name} must not be called for a refused user`);
  };
  const tournaments: TournamentAdminRepository = {
    list: record("list"),
    slugs: record("slugs"),
    get: record("get"),
    create: record("create"),
    updateDetails: record("updateDetails"),
    updateScoring: record("updateScoring"),
    inProgress: record("inProgress"),
    start: record("start"),
    finish: record("finish"),
    returnToDraft: record("returnToDraft"),
  };
  const pairs: PairAdminRepository = {
    list: record("pairs.list"),
    categoryCounts: record("pairs.categoryCounts"),
    players: record("pairs.players"),
    categories: record("pairs.categories"),
    create: record("pairs.create"),
    update: record("pairs.update"),
  };
  const matches: MatchAdminRepository = {
    list: record("matches.list"),
    counts: record("matches.counts"),
    stages: record("matches.stages"),
    pairOptions: record("matches.pairOptions"),
    create: record("matches.create"),
    update: record("matches.update"),
    delete: record("matches.delete"),
    get: record("matches.get"),
    facts: record("matches.facts"),
    saveResult: record("matches.saveResult"),
    clearResult: record("matches.clearResult"),
  };
  const repositories: RouteRepositories = {
    async tournaments() {
      calls.push("tournaments()");
      return tournaments;
    },
    async clubs() {
      calls.push("clubs()");
      return { list: record("clubs.list") };
    },
    async pairs() {
      calls.push("pairs()");
      return pairs;
    },
    async matches() {
      calls.push("matches()");
      return matches;
    },
  };
  return { repositories, calls };
}

describe("tournament routes", () => {
  it("finds the tournament pages of issues 21 to 25", () => {
    expect(routes.map(r => r.route)).toEqual(
      expect.arrayContaining([
        "/admin/torneos",
        "/admin/torneos/nuevo",
        "/admin/torneos/[slug]",
        "/admin/torneos/[slug]/editar",
        "/admin/torneos/[slug]/puntuacion",
        "/admin/torneos/[slug]/parejas/nueva",
        "/admin/torneos/[slug]/parejas/[pair]",
        "/admin/torneos/[slug]/[category]",
        "/admin/torneos/[slug]/partidos",
        "/admin/torneos/[slug]/partidos/nuevo",
        "/admin/torneos/[slug]/partidos/[match]",
        "/admin/torneos/[slug]/partidos/[match]/borrar",
        "/admin/torneos/[slug]/partidos/[match]/resultado",
        "/admin/torneos/[slug]/empezar",
        "/admin/torneos/[slug]/terminar",
        "/admin/torneos/[slug]/volver-a-borrador",
      ])
    );
  });

  it("lists every route found in src/pages with its handler, and nothing else", () => {
    expect(routes.map(r => r.route).sort()).toEqual(
      Object.keys(TOURNAMENT_ROUTE_HANDLERS).sort()
    );
  });

  it("reserves every fixed segment under /admin/torneos/ as a slug", () => {
    const fixed = new Set(
      Object.keys(pages)
        .map(file => file.replace("../pages/admin/torneos/", "").split("/")[0])
        .map(segment => segment.replace(/\.astro$/, ""))
        .filter(segment => segment !== "index" && !segment.startsWith("["))
    );

    expect(fixed.size).toBeGreaterThan(0);
    for (const segment of fixed) {
      expect(RESERVED_TOURNAMENT_SLUGS).toContain(segment);
    }
  });

  it("reserves every fixed segment under a tournament against category slugs", () => {
    const fixed = new Set(
      Object.keys(pages)
        .filter(file => file.startsWith("../pages/admin/torneos/[slug]/"))
        .map(
          file =>
            file.replace("../pages/admin/torneos/[slug]/", "").split("/")[0]
        )
        .map(segment => segment.replace(/\.astro$/, ""))
        .filter(segment => segment !== "index" && !segment.startsWith("["))
    );

    expect(fixed.size).toBeGreaterThan(0);
    for (const segment of fixed) {
      expect(RESERVED_TOURNAMENT_SECTIONS).toContain(segment);
    }
  });

  it("gives no seeded category a reserved segment as its slug", () => {
    const ids = [...CATEGORY_SEED.matchAll(/\('([a-z0-9-]+)',/g)].map(
      match => match[1]
    );

    expect(ids).toEqual(["primera", "segunda", "tercera", "cuarta"]);
    for (const id of ids) {
      expect(RESERVED_TOURNAMENT_SECTIONS).not.toContain(id);
    }
  });

  describe.each(routes)("$route", ({ route, source, isPage }) => {
    // Widened to one signature: each handler's view type differs.
    const handler: (
      options: TournamentPageOptions
    ) => Promise<PageResult<unknown>> =
      TOURNAMENT_ROUTE_HANDLERS[
        route as keyof typeof TOURNAMENT_ROUTE_HANDLERS
      ];
    const context = isPage ? "Astro" : "context";

    it("runs its handler through tournamentRoute and returns its response first", () => {
      expect(source).toContain(
        `await tournamentRoute(${context}, ${handler.name})`
      );
      expect(source).toMatch(
        /const outcome = await tournamentRoute\([^)]*\);\s*if \(outcome\.response\) return outcome\.response;/
      );
    });

    it("never builds a repository or reads the panel user itself", () => {
      expect(source).not.toContain("server/admin/database");
      expect(source).not.toMatch(/Repository\(/);
      expect(source).not.toContain("locals.panel");
      expect(source).not.toContain("locals.admin");
    });

    it("is rendered on demand", () => {
      expect(source).toContain("export const prerender = false");
    });

    it.each(["GET", "POST"])(
      "refuses an operator on %s with a 403 before any repository exists",
      async method => {
        const { repositories, calls } = recordingRepositories();
        const path = route
          .replace("[slug]", "x")
          .replace("[pair]", "1")
          .replace("[match]", "1")
          .replace("[category]", "tercera");

        const outcome = await tournamentRoute(
          {
            locals: { panel: operator },
            request: new Request(`https://paleta.example.com${path}`, {
              method,
              ...(method === "POST" && {
                body: new URLSearchParams({
                  name: "x",
                  clubId: "regatas",
                  categoryId: "tercera",
                  player1: "Ana Díaz",
                  player2: "Beto Paz",
                }),
              }),
            }),
            params: { slug: "x", pair: "1", match: "1" },
          },
          handler,
          repositories
        );

        expect(outcome.response?.status).toBe(403);
        expect(outcome.result).toBeUndefined();
        expect(calls).toEqual([]);
      }
    );
  });
});
