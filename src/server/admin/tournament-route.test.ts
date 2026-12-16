import { describe, expect, it } from "vitest";

import type {
  MatchAdminRepository,
  PairAdminRepository,
  TournamentAdminRepository,
} from "../../data/repositories/types";
import {
  tournamentRoute,
  type RouteContext,
  type RouteRepositories,
} from "./tournament-route";
import type { PageResult, Panel, TournamentPageOptions } from "./tournaments";

const ORIGIN = "https://paleta.example.com";

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};
const operator: Panel = {
  role: "operator",
  user: { id: "u2", name: "Op", email: "operador@example.com", role: "user" },
};

const tournaments = {} as TournamentAdminRepository;
const clubs = { list: async () => [] };
const pairs = {} as PairAdminRepository;
const matches = {} as MatchAdminRepository;

function repositories() {
  const made: string[] = [];
  const value: RouteRepositories = {
    async tournaments() {
      made.push("tournaments");
      return tournaments;
    },
    async clubs() {
      made.push("clubs");
      return clubs;
    },
    async pairs() {
      made.push("pairs");
      return pairs;
    },
    async matches() {
      made.push("matches");
      return matches;
    },
    async operators() {
      made.push("operators");
      return { list: async () => [] };
    },
  };
  return { value, made };
}

const context = (
  panel: Panel | undefined,
  path = "/admin/torneos/x"
): RouteContext => ({
  locals: { panel },
  request: new Request(`${ORIGIN}${path}`),
  params: { slug: "x", pair: "7", match: "9" },
});

const answering =
  (result: PageResult<string>) =>
  async (options: TournamentPageOptions): Promise<PageResult<string>> => {
    calls.push(options);
    return result;
  };
let calls: TournamentPageOptions[] = [];

describe("tournamentRoute", () => {
  it("hands the admin's result to the page, with the panel, slug and repositories", async () => {
    calls = [];
    const repos = repositories();

    const outcome = await tournamentRoute(
      context(admin),
      answering({ kind: "render", status: 200, view: "vista" }),
      repos.value
    );

    expect(outcome).toEqual({
      result: { kind: "render", status: 200, view: "vista" },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      panel: admin,
      slug: "x",
      pairId: "7",
      matchId: "9",
      clubs,
    });
    expect(calls[0]?.tournaments).toBe(tournaments);
    expect(calls[0]?.pairs).toBe(pairs);
    expect(calls[0]?.matches).toBe(matches);
  });

  it("turns a redirect into a 303 the page returns as is", async () => {
    const outcome = await tournamentRoute(
      context(admin),
      answering({ kind: "redirect", location: "/admin/torneos/x?guardado=1" }),
      repositories().value
    );

    expect(outcome.response?.status).toBe(303);
    expect(outcome.response?.headers.get("Location")).toBe(
      "/admin/torneos/x?guardado=1"
    );
  });

  it("turns the handler's forbidden into the admin-only 403 page", async () => {
    const outcome = await tournamentRoute(
      context(admin),
      answering({ kind: "forbidden" }),
      repositories().value
    );

    expect(outcome.result).toBeUndefined();
    expect(outcome.response?.status).toBe(403);
    await expect(outcome.response?.text()).resolves.toContain(
      "Esta sección es solo para el administrador."
    );
  });

  it.each([
    ["no panel user", undefined],
    [
      "a user whose role has no panel",
      {
        role: "operator",
        user: { id: "u3", name: "X", email: "x@example.com", role: "otro" },
      } satisfies Panel,
    ],
  ])(
    "refuses %s before making a repository or calling the handler",
    async (_, panel) => {
      calls = [];
      const repos = repositories();

      const outcome = await tournamentRoute(
        context(panel),
        answering({ kind: "render", status: 200, view: "vista" }),
        repos.value
      );

      expect(outcome.response?.status).toBe(403);
      expect(repos.made).toEqual([]);
      expect(calls).toEqual([]);
    }
  );

  it("lets an operator through to the handler, which decides on the tournament (issue 26)", async () => {
    calls = [];
    const repos = repositories();

    const outcome = await tournamentRoute(
      context(operator),
      answering({ kind: "render", status: 200, view: "vista" }),
      repos.value
    );

    expect(outcome.result).toEqual({
      kind: "render",
      status: 200,
      view: "vista",
    });
    expect(calls[0]?.panel).toBe(operator);
    // The operator accounts are loaded only if the handler asks for them.
    expect(repos.made).not.toContain("operators");
  });

  it("tells an operator refused by the handler that the tournament is not theirs, with a way back", async () => {
    const outcome = await tournamentRoute(
      context(operator),
      answering({ kind: "forbidden" }),
      repositories().value
    );

    expect(outcome.response?.status).toBe(403);
    const html = (await outcome.response?.text()) ?? "";
    expect(html).toContain("Este torneo no está asignado a vos");
    expect(html).toContain('href="/admin/torneos"');
  });

  it("answers an operator's refused endpoint under /api/admin/torneos with a JSON 403", async () => {
    const outcome = await tournamentRoute(
      context(operator, "/api/admin/torneos/x"),
      answering({ kind: "forbidden" }),
      repositories().value
    );

    expect(outcome.response?.status).toBe(403);
    await expect(outcome.response?.json()).resolves.toEqual({
      error: "No tenés acceso a esto",
    });
  });
});
