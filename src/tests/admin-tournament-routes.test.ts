import { describe, expect, it } from "vitest";

import type {
  MatchAdminRepository,
  PairAdminRepository,
  TournamentAdminRecord,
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
import { tournamentRecord } from "./fake-tournaments";

// Every tournament page (/admin/torneos/**) and endpoint
// (/api/admin/torneos/**), found from src/pages. The middleware lets
// operators into the Torneos section, so each route must refuse what the
// permission helper refuses (issue 26): a tournament the operator is not
// assigned to, a finished one, and the admin's own actions.
//
// The .astro pages cannot be rendered here (Astro's container needs the
// Cloudflare adapter's Vite setup, which does not run under Vitest). So the
// pattern that could go wrong is removed instead of policed: every route
// runs its handler through `tournamentRoute`, which returns the 403 before
// the route does anything else and builds the repositories itself. This
// test holds each route to that helper and its handler, and runs every
// handler through the helper as an operator, posting to it directly.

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

/** The routes of the admin's own actions: never an operator's. */
const ADMIN_ONLY_ROUTES = [
  "/admin/torneos/nuevo",
  "/admin/torneos/[slug]/editar",
  "/admin/torneos/[slug]/puntuacion",
  "/admin/torneos/[slug]/empezar",
  "/admin/torneos/[slug]/terminar",
  "/admin/torneos/[slug]/volver-a-borrador",
  "/admin/torneos/[slug]/operadores",
];

const OPERATOR_ID = "u2";
const operator: Panel = {
  role: "operator",
  user: {
    id: OPERATOR_ID,
    name: "Operador",
    email: "operador@example.com",
    role: "user",
  },
};

/**
 * Repositories whose methods record every call. `get` answers `stored`
 * (the tournament `x`, or nothing); every other method throws, as it must
 * never be reached by a refused user.
 */
function recordingRepositories(stored?: TournamentAdminRecord) {
  const calls: string[] = [];
  const record = (name: string) => async (): Promise<never> => {
    calls.push(name);
    throw new Error(`${name} must not be called for a refused user`);
  };
  const tournaments: TournamentAdminRepository = {
    list: record("list"),
    listAssignedTo: record("listAssignedTo"),
    slugs: record("slugs"),
    async get(slug) {
      calls.push("get");
      return slug === stored?.slug ? stored : undefined;
    },
    create: record("create"),
    updateDetails: record("updateDetails"),
    updateScoring: record("updateScoring"),
    assignOperator: record("assignOperator"),
    removeOperator: record("removeOperator"),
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
      return tournaments;
    },
    async clubs() {
      return { list: record("clubs.list") };
    },
    async pairs() {
      return pairs;
    },
    async matches() {
      return matches;
    },
    async operators() {
      calls.push("operators()");
      return { list: record("operators.list") };
    },
  };
  return { repositories, calls };
}

/** A filled-in form that every handler would accept if it got that far. */
const FORM = {
  name: "x",
  clubId: "regatas",
  categoryId: "tercera",
  player1: "Ana Díaz",
  player2: "Beto Paz",
  stageId: "final",
  accion: "asignar",
  operador: OPERATOR_ID,
  confirmar: "si",
  setA1: "12",
  setB1: "0",
};

/** Runs `route` as the operator, on GET or POST, for the tournament `x`. */
function asOperator(
  route: string,
  method: string,
  stored?: TournamentAdminRecord,
  slug = "x"
) {
  const { repositories, calls } = recordingRepositories(stored);
  const handler: (
    options: TournamentPageOptions
  ) => Promise<PageResult<unknown>> =
    TOURNAMENT_ROUTE_HANDLERS[route as keyof typeof TOURNAMENT_ROUTE_HANDLERS];
  const path = route
    .replace("[slug]", slug)
    .replace("[pair]", "1")
    .replace("[match]", "1")
    .replace("[category]", "tercera");
  const outcome = tournamentRoute(
    {
      locals: { panel: operator },
      request: new Request(`https://paleta.example.com${path}`, {
        method,
        ...(method === "POST" && { body: new URLSearchParams(FORM) }),
      }),
      params: { slug, pair: "1", match: "1", category: "tercera" },
    },
    handler,
    repositories
  );
  return { outcome, calls };
}

const writes = (calls: readonly string[]) =>
  calls.filter(call =>
    /(create|update|delete|save|clear|assign|remove|start|finish|returnToDraft)/i.test(
      call
    )
  );

describe("tournament routes", () => {
  it("finds the tournament pages of issues 21 to 26", () => {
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
        "/admin/torneos/[slug]/operadores",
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

  it("lists the admin-only routes among the routes", () => {
    for (const route of ADMIN_ONLY_ROUTES) {
      expect(Object.keys(TOURNAMENT_ROUTE_HANDLERS)).toContain(route);
    }
  });

  describe.each(routes)("$route", ({ route, source, isPage }) => {
    const handler = TOURNAMENT_ROUTE_HANDLERS[
      route as keyof typeof TOURNAMENT_ROUTE_HANDLERS
    ] as { name: string };
    const context = isPage ? "Astro" : "context";
    const oneTournament = route.includes("[slug]");
    const adminOnly = ADMIN_ONLY_ROUTES.includes(route);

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

    if (!oneTournament) return;

    it.each(["GET", "POST"])(
      "answers 403 on %s to an operator not assigned to the tournament, reading only the tournament and writing nothing",
      async method => {
        const { outcome, calls } = asOperator(
          route,
          method,
          tournamentRecord("x", { operatorIds: ["otro-operador"] })
        );
        const { response, result } = await outcome;

        expect(response?.status).toBe(403);
        expect(result).toBeUndefined();
        // At most the one read that holds the assignment; never a second.
        expect(calls.filter(call => call !== "get")).toEqual([]);
      }
    );

    it.each(["GET", "POST"])(
      "answers 403 on %s to an assigned operator once the tournament finished, writing nothing",
      async method => {
        const { outcome, calls } = asOperator(
          route,
          method,
          tournamentRecord("x", {
            status: "finished",
            operatorIds: [OPERATOR_ID],
          })
        );

        expect((await outcome).response?.status).toBe(403);
        expect(calls.filter(call => call !== "get")).toEqual([]);
        expect(writes(calls)).toEqual([]);
      }
    );

    it.each(["GET", "POST"])(
      "answers the same 403 on %s for a slug that does not exist, so a draft cannot be probed",
      async method => {
        const { outcome } = asOperator(route, method, undefined, "no-existe");

        expect((await outcome).response?.status).toBe(403);
      }
    );

    if (adminOnly) {
      it.each([
        ["GET", "draft"],
        ["POST", "draft"],
        ["GET", "in_progress"],
        ["POST", "in_progress"],
      ] as const)(
        "answers 403 on %s to an assigned operator in %s, before reading anything",
        async (method, status) => {
          const { outcome, calls } = asOperator(
            route,
            method,
            tournamentRecord("x", { status, operatorIds: [OPERATOR_ID] })
          );

          expect((await outcome).response?.status).toBe(403);
          expect(calls).toEqual([]);
        }
      );
    }
  });

  it.each(["GET", "POST"])(
    "answers 403 on %s of /admin/torneos/nuevo to an operator before reading anything",
    async method => {
      const { outcome, calls } = asOperator("/admin/torneos/nuevo", method);

      expect((await outcome).response?.status).toBe(403);
      expect(calls).toEqual([]);
    }
  );
});
