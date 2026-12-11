import { describe, expect, it } from "vitest";

import type { TournamentAdminRepository } from "../data/repositories/types";
import {
  TOURNAMENT_ROUTE_HANDLERS,
  type Panel,
} from "../server/admin/tournaments";

// Every tournament page (/admin/torneos/**) and endpoint
// (/api/admin/torneos/**), found from src/pages. The middleware lets
// operators into the Torneos section, so each route must refuse what the
// permission helper refuses: until issue 26, everything for an operator.
//
// The .astro pages cannot be rendered here (Astro's container needs the
// Cloudflare adapter's Vite setup, which does not run under Vitest), so each
// route is held to its handler in TOURNAMENT_ROUTE_HANDLERS: the route must
// be listed, its source must call that handler with `Astro.locals.panel`,
// and the handler, called as an operator, must answer `forbidden` before it
// reads or writes anything. A new route that skips the check fails here.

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

/** The route pattern of a page file, as Astro routes it. */
const routeOf = (file: string) =>
  file
    .replace("../pages", "")
    .replace(/\.(astro|ts|js)$/, "")
    .replace(/\/index$/, "");

const routes = Object.entries({ ...pages, ...endpoints }).map(
  ([file, source]) => ({ file, route: routeOf(file), source })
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

/** A repository that records every call and holds no tournament. */
function recordingRepository() {
  const calls: string[] = [];
  const record = (name: string) => async (): Promise<never> => {
    calls.push(name);
    throw new Error(`${name} must not be called for a refused user`);
  };
  const repository: TournamentAdminRepository = {
    list: record("list"),
    slugs: record("slugs"),
    get: record("get"),
    create: record("create"),
    updateDetails: record("updateDetails"),
    updateScoring: record("updateScoring"),
  };
  return { repository, calls };
}

describe("tournament routes", () => {
  it("finds the tournament pages of issue 21", () => {
    expect(routes.map(r => r.route)).toEqual(
      expect.arrayContaining([
        "/admin/torneos",
        "/admin/torneos/nuevo",
        "/admin/torneos/[slug]",
        "/admin/torneos/[slug]/editar",
        "/admin/torneos/[slug]/puntuacion",
      ])
    );
  });

  it("lists every route found in src/pages with its handler, and nothing else", () => {
    expect(routes.map(r => r.route).sort()).toEqual(
      Object.keys(TOURNAMENT_ROUTE_HANDLERS).sort()
    );
  });

  describe.each(routes)("$route", ({ route, source }) => {
    const handler =
      TOURNAMENT_ROUTE_HANDLERS[
        route as keyof typeof TOURNAMENT_ROUTE_HANDLERS
      ];

    it("calls its handler with the panel user, and refuses when it says so", () => {
      expect(source).toContain(`${handler.name}(`);
      expect(source).toMatch(/panel:\s*Astro\.locals\.panel/);
      expect(source).toContain('result.kind === "forbidden"');
      expect(source).toContain("refuseAdminRequest");
    });

    it("does not read Astro.locals.admin", () => {
      expect(source).not.toContain("locals.admin");
    });

    it("is rendered on demand", () => {
      expect(source).toContain("export const prerender = false");
    });

    it.each(["GET", "POST"])(
      "refuses an operator on %s before anything is read or written",
      async method => {
        const { repository, calls } = recordingRepository();
        const clubCalls: string[] = [];

        const result = await handler({
          panel: operator,
          request: new Request(`https://paleta.example.com${route}`, {
            method,
            ...(method === "POST" && {
              body: new URLSearchParams({ name: "x", clubId: "regatas" }),
            }),
          }),
          slug: "x",
          tournaments: repository,
          clubs: {
            async list() {
              clubCalls.push("list");
              return [];
            },
          },
        });

        expect(result).toEqual({ kind: "forbidden" });
        expect(calls).toEqual([]);
        expect(clubCalls).toEqual([]);
      }
    );
  });
});
