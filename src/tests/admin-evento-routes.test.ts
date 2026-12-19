import { describe, expect, it } from "vitest";

import type { EventoAdminRepository } from "../data/repositories/types";
import { RESERVED_EVENTO_SLUGS } from "../domain/tournament-validation";
import {
  EVENTO_LIFECYCLE_ROUTE_HANDLERS,
  EVENTO_LIVE_STATUS_ROUTE_HANDLERS,
  EVENTO_OPERATORS_ROUTE_HANDLERS,
  EVENTO_PLAY_ROUTE_HANDLERS,
  eventoLifecycleRoute,
  eventoLiveStatusRoute,
  eventoOperatorsRoute,
  eventoPlayRoute,
  eventoRoute,
  eventoViewRoute,
  type EventoOperatorsRepositories,
  type EventoPlayRepositories,
  type EventoRouteRepositories,
  type EventoStatusRepositories,
} from "../server/admin/evento-route";
import type { LifecyclePageOptions } from "../server/admin/tournament-lifecycle";
import type { LiveStatusPageOptions } from "../server/admin/tournament-live-status";
import {
  EVENTO_ROUTE_HANDLERS,
  EVENTO_VIEW_ROUTE_HANDLERS,
  type EventoPageOptions,
} from "../server/admin/eventos";
import type { OperatorsPageOptions } from "../server/admin/tournament-operators";
import type {
  OperatorDirectory,
  PageResult,
  Panel,
  PlayPageOptions,
} from "../server/admin/tournaments";
import { categoryRecord, eventoRecord } from "./fake-eventos";

// Every evento page (/admin/eventos/**, issue 36), found from src/pages,
// as the tournament routes are held (admin-tournament-routes.test.ts):
// each runs its handler through its helper: `eventoRoute` for the admin's
// own screens, `eventoViewRoute` for the list and an evento's screen,
// `eventoPlayRoute` for its pairs, matches and results (issue 37, the
// federation's handlers), `eventoOperatorsRoute` for its operators
// (issue 38, the federation's handler), `eventoLifecycleRoute` for its
// start, finish and back to draft and `eventoLiveStatusRoute` for its delay
// and notice (issue 39, the federation's handlers). On the admin's own screens an
// operator, even one assigned, gets 403 on GET and POST before any
// repository is made or read; the rest by role and status is in
// operator-access-matrix.test.ts. The .astro pages cannot be rendered
// under Vitest, so their sources are read.

type Source = Record<string, string>;

const pages: Source = import.meta.glob("../pages/admin/eventos/**/*.astro", {
  query: "?raw",
  import: "default",
  eager: true,
});

const routeOf = (file: string) =>
  file
    .replace("../pages", "")
    .replace(/\.astro$/, "")
    .replace(/\/index$/, "");

const routes = Object.entries(pages).map(([file, source]) => ({
  file,
  route: routeOf(file),
  source,
}));

const operator: Panel = {
  role: "operator",
  user: { id: "u2", name: "Op", email: "op@example.com", role: "user" },
};
const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Admin", email: "admin@example.com", role: "admin" },
};

/** Repositories that record whether they were made and every call. */
function recordingRepositories() {
  const calls: string[] = [];
  const stored = eventoRecord("x", {
    operatorIds: ["u2"],
    categories: [categoryRecord(1)],
  });
  const eventos = new Proxy({} as EventoAdminRepository, {
    // Not a thenable: `await` must not take it for a promise.
    get: (_, name: string) =>
      name === "then"
        ? undefined
        : async () => {
            calls.push(name);
            return name === "get" ? stored : [];
          },
  });
  // Any other store: every method is recorded and answers nothing.
  const store = <T extends object>(made: string) => {
    calls.push(made);
    return new Proxy({} as T, {
      get: (_, name: string) =>
        name === "then"
          ? undefined
          : async () => {
              calls.push(name);
              return name === "counts" ? { total: 0, withoutResult: 0 } : [];
            },
    });
  };
  const repositories: EventoRouteRepositories &
    EventoPlayRepositories &
    EventoStatusRepositories &
    EventoOperatorsRepositories = {
    async eventos() {
      calls.push("eventos()");
      return eventos;
    },
    async clubs() {
      calls.push("clubs()");
      return { list: async () => [] };
    },
    async pairs() {
      return store("pairs()");
    },
    async matches() {
      return store("matches()");
    },
    async operators() {
      return store<OperatorDirectory>("operators()");
    },
  };
  return { repositories, calls };
}

/** The helper each evento route runs its handler through. */
function helperOf(route: string) {
  if (route in EVENTO_PLAY_ROUTE_HANDLERS) return "eventoPlayRoute";
  if (route in EVENTO_OPERATORS_ROUTE_HANDLERS) return "eventoOperatorsRoute";
  if (route in EVENTO_LIFECYCLE_ROUTE_HANDLERS) return "eventoLifecycleRoute";
  if (route in EVENTO_LIVE_STATUS_ROUTE_HANDLERS) {
    return "eventoLiveStatusRoute";
  }
  if (route in EVENTO_VIEW_ROUTE_HANDLERS) return "eventoViewRoute";
  return "eventoRoute";
}

/** The handler of a route, from the list of its helper. */
const handlerOf = (route: string) =>
  ({
    ...EVENTO_ROUTE_HANDLERS,
    ...EVENTO_VIEW_ROUTE_HANDLERS,
    ...EVENTO_PLAY_ROUTE_HANDLERS,
    ...EVENTO_OPERATORS_ROUTE_HANDLERS,
    ...EVENTO_LIFECYCLE_ROUTE_HANDLERS,
    ...EVENTO_LIVE_STATUS_ROUTE_HANDLERS,
  })[route] as (options: never) => Promise<PageResult<unknown>>;

/** The admin's own screens: an operator never gets past their gate. */
const adminOnly = (route: string) =>
  route in EVENTO_ROUTE_HANDLERS ||
  route in EVENTO_OPERATORS_ROUTE_HANDLERS ||
  route in EVENTO_LIFECYCLE_ROUTE_HANDLERS;

function run(panel: Panel, route: string, method: "GET" | "POST") {
  const { repositories, calls } = recordingRepositories();
  const path = route
    .replace("[slug]", "x")
    .replace("[category]", "1")
    .replace("[pair]", "1")
    .replace("[match]", "1");
  const context = {
    locals: { panel },
    request: new Request(`https://paleta.example.com${path}`, {
      method,
      ...(method === "POST" && {
        body: new URLSearchParams({ name: "x", clubId: "gye" }),
      }),
    }),
    params: { slug: "x", category: "1", pair: "1", match: "1" },
  };
  const handler = handlerOf(route);
  const helper = helperOf(route);
  const outcome =
    helper === "eventoPlayRoute"
      ? eventoPlayRoute(
          context,
          handler as (options: PlayPageOptions) => Promise<PageResult<unknown>>,
          repositories
        )
      : helper === "eventoLifecycleRoute"
        ? eventoLifecycleRoute(
            context,
            handler as (
              options: LifecyclePageOptions
            ) => Promise<PageResult<unknown>>,
            repositories
          )
        : helper === "eventoLiveStatusRoute"
          ? eventoLiveStatusRoute(
              context,
              handler as (
                options: LiveStatusPageOptions
              ) => Promise<PageResult<unknown>>,
              repositories
            )
          : helper === "eventoOperatorsRoute"
            ? eventoOperatorsRoute(
                context,
                handler as (
                  options: OperatorsPageOptions
                ) => Promise<PageResult<unknown>>,
                repositories
              )
            : (helper === "eventoViewRoute" ? eventoViewRoute : eventoRoute)(
                context,
                handler as (
                  options: EventoPageOptions
                ) => Promise<PageResult<unknown>>,
                repositories
              );
  return { outcome, calls };
}

describe("evento routes", () => {
  it("finds the evento pages of issues 36 to 39", () => {
    expect(routes.map(r => r.route).sort()).toEqual(
      [
        ...Object.keys(EVENTO_ROUTE_HANDLERS),
        ...Object.keys(EVENTO_VIEW_ROUTE_HANDLERS),
        ...Object.keys(EVENTO_PLAY_ROUTE_HANDLERS),
        ...Object.keys(EVENTO_OPERATORS_ROUTE_HANDLERS),
        ...Object.keys(EVENTO_LIFECYCLE_ROUTE_HANDLERS),
        ...Object.keys(EVENTO_LIVE_STATUS_ROUTE_HANDLERS),
      ].sort()
    );
    expect(routes.length).toBe(23);
  });

  it("reserves every fixed segment under /admin/eventos/ as a slug", () => {
    const fixed = new Set(
      Object.keys(pages)
        .map(file => file.replace("../pages/admin/eventos/", "").split("/")[0])
        .map(segment => segment?.replace(/\.astro$/, "") ?? "")
        .filter(segment => segment !== "index" && !segment.startsWith("["))
    );

    expect([...fixed]).toEqual(["nuevo"]);
    for (const segment of fixed) {
      expect(RESERVED_EVENTO_SLUGS).toContain(segment);
    }
  });

  describe.each(routes)("$route", ({ route, source }) => {
    const helper = helperOf(route);
    const handler = handlerOf(route);

    it(`runs its handler through ${helper}`, () => {
      expect(source).toContain(`await ${helper}(Astro, ${handler.name})`);
      expect(source).toMatch(
        /const outcome = await \w+\([^)]*\);\s*if \(outcome\.response\) return outcome\.response;/
      );
    });

    it("never links into the federation's pages", () => {
      expect(source).not.toContain("tournamentRoute");
      expect(source).not.toContain("TOURNAMENTS_PATH");
      // The shared path helpers take the evento (`at`), never a bare slug,
      // which would mean a federation tournament.
      expect(source).not.toMatch(
        /\b(?:tournamentPath|tournamentCategoryPath|newPairPath|editPairPath|matchesPath)\(slug\b/
      );
    });

    it("never builds a repository or reads the panel user itself", () => {
      expect(source).not.toContain("server/admin/database");
      expect(source).not.toMatch(/Repository\(/);
      expect(source).not.toContain("locals.panel");
    });

    it("is rendered on demand", () => {
      expect(source).toContain("export const prerender = false");
    });

    if (adminOnly(route)) {
      it.each(["GET", "POST"] as const)(
        "answers 403 on %s to an operator, even one assigned, before making any repository",
        async method => {
          const { outcome, calls } = run(operator, route, method);
          const { response, result } = await outcome;

          expect(response?.status).toBe(403);
          expect(result).toBeUndefined();
          expect(calls).toEqual([]);
          const text = await response?.text();
          expect(text).toContain(
            "Este evento no está asignado a vos, ya terminó, o esto lo hace solo el administrador."
          );
          expect(text).toContain('href="/admin/eventos"');
        }
      );
    } else {
      it("lets an assigned operator through to the handler", async () => {
        const { outcome, calls } = run(operator, route, "GET");
        const { response, result } = await outcome.catch(() => ({
          response: undefined,
          result: undefined,
        }));

        expect(response?.status === 403).toBe(false);
        expect(result ?? response ?? calls).toBeDefined();
        expect(calls).toContain("eventos()");
      });
    }

    it("lets the admin through to the handler", async () => {
      const { outcome, calls } = run(admin, route, "GET");
      const { response, result } = await outcome;

      expect(response?.status === 403).toBe(false);
      expect(result ?? response).toBeDefined();
      expect(calls).toContain("eventos()");
    });
  });
});
