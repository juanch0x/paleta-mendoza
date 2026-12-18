import { describe, expect, it } from "vitest";

import type { EventoAdminRepository } from "../data/repositories/types";
import { RESERVED_EVENTO_SLUGS } from "../domain/tournament-validation";
import {
  eventoRoute,
  type EventoRouteRepositories,
} from "../server/admin/evento-route";
import {
  EVENTO_ROUTE_HANDLERS,
  type EventoPageOptions,
} from "../server/admin/eventos";
import type { PageResult, Panel } from "../server/admin/tournaments";
import { categoryRecord, eventoRecord } from "./fake-eventos";

// Every evento page (/admin/eventos/**, issue 36), found from src/pages,
// as the tournament routes are held (admin-tournament-routes.test.ts):
// each runs its handler through `eventoRoute`, and an operator gets 403 on
// GET and POST before any repository is made or read. The .astro pages
// cannot be rendered under Vitest, so their sources are read.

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
  const repositories: EventoRouteRepositories = {
    async eventos() {
      calls.push("eventos()");
      return eventos;
    },
    async clubs() {
      calls.push("clubs()");
      return { list: async () => [] };
    },
  };
  return { repositories, calls };
}

function run(panel: Panel, route: string, method: "GET" | "POST") {
  const { repositories, calls } = recordingRepositories();
  const handler = EVENTO_ROUTE_HANDLERS[
    route as keyof typeof EVENTO_ROUTE_HANDLERS
  ] as (options: EventoPageOptions) => Promise<PageResult<unknown>>;
  const path = route.replace("[slug]", "x").replace("[category]", "1");
  const outcome = eventoRoute(
    {
      locals: { panel },
      request: new Request(`https://paleta.example.com${path}`, {
        method,
        ...(method === "POST" && {
          body: new URLSearchParams({ name: "x", clubId: "gye" }),
        }),
      }),
      params: { slug: "x", category: "1" },
    },
    handler,
    repositories
  );
  return { outcome, calls };
}

describe("evento routes", () => {
  it("finds the evento pages of issue 36", () => {
    expect(routes.map(r => r.route).sort()).toEqual(
      Object.keys(EVENTO_ROUTE_HANDLERS).sort()
    );
    expect(routes.length).toBe(10);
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
    const handler = EVENTO_ROUTE_HANDLERS[
      route as keyof typeof EVENTO_ROUTE_HANDLERS
    ] as { name: string };

    it("runs its handler through eventoRoute and returns its response first", () => {
      expect(source).toContain(`await eventoRoute(Astro, ${handler.name})`);
      expect(source).toMatch(
        /const outcome = await eventoRoute\([^)]*\);\s*if \(outcome\.response\) return outcome\.response;/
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

    it("draws at most one filled (primary) button besides the ways back", () => {
      // A filled "Volver…" only ever stands alone, in a failure or refusal.
      const primaries = [
        ...source.matchAll(/<Button(?![^>]*variant="secondary")[^>]*>([^<]*)/g),
      ]
        .map(match => (match[1] ?? "").trim())
        .filter(label => !label.startsWith("Volver"));
      expect(primaries.length).toBeLessThanOrEqual(1);
    });

    it.each(["GET", "POST"] as const)(
      "answers 403 on %s to an operator, even one assigned, before making any repository",
      async method => {
        const { outcome, calls } = run(operator, route, method);
        const { response, result } = await outcome;

        expect(response?.status).toBe(403);
        expect(result).toBeUndefined();
        expect(calls).toEqual([]);
        await expect(response?.text()).resolves.toContain(
          "Esta sección es solo para el administrador."
        );
      }
    );

    it("lets the admin through to the handler", async () => {
      const { outcome, calls } = run(admin, route, "GET");
      const { response, result } = await outcome;

      expect(response?.status === 403).toBe(false);
      expect(result ?? response).toBeDefined();
      expect(calls).toContain("eventos()");
    });
  });
});
