import { beforeAll, describe, expect, it, vi } from "vitest";

import type {
  EventoAdminRecord,
  TournamentAdminRecord,
} from "../data/repositories/types";
import type { TournamentKind } from "../domain/tournament-kind";
// First: the federation's handlers module, so its route map is built
// before the evento modules that import it in a cycle.
import {
  TOURNAMENT_ROUTE_HANDLERS,
  type OperatorDirectory,
  type PageResult,
  type Panel,
  type PlayPageOptions,
  type TournamentPageOptions,
} from "../server/admin/tournaments";
import {
  EVENTO_OPERATORS_ROUTE_HANDLERS,
  EVENTO_PLAY_ROUTE_HANDLERS,
  eventoOperatorsRoute,
  eventoPlayRoute,
  eventoRoute,
  eventoViewRoute,
  type EventoOperatorsRepositories,
  type EventoPlayRepositories,
  type EventoRouteRepositories,
} from "../server/admin/evento-route";
import {
  EVENTO_ROUTE_HANDLERS,
  EVENTO_VIEW_ROUTE_HANDLERS,
  type EventoPageOptions,
} from "../server/admin/eventos";
import type { OperatorsPageOptions } from "../server/admin/tournament-operators";
import {
  tournamentRoute,
  type RouteContext,
  type RouteOutcome,
  type RouteRepositories,
} from "../server/admin/tournament-route";
import { categoryRecord, eventoRecord } from "./fake-eventos";
import { tournamentRecord } from "./fake-tournaments";

// Who may open what, for both kinds of tournament (issue 26 for the
// federation, issue 38 for eventos): every route of each kind, on GET and
// on POST, by role (the admin; an operator assigned to the tournament, one
// not assigned, and a deactivated one, whom the middleware leaves without
// a panel) and by status. The same rules for both kinds:
//
// - the admin is never refused;
// - an operator opens the list of their kind (only their own are in it);
// - an assigned operator works on a draft or a tournament in progress
//   (pairs, matches, results), except the pair edits in progress (409);
// - an operator never reaches the admin's own screens, and gets 403 on a
//   tournament not assigned to them or finished, writing nothing.
//
// The stores answer the tournament `x` to `get` and throw on any other
// call: a call past the permission checks shows as "through".

const OPERATOR_ID = "u2";

// The stores throw past the checks, and the handlers log each failure.
beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Admin", email: "admin@example.com", role: "admin" },
};
const operator: Panel = {
  role: "operator",
  user: { id: OPERATOR_ID, name: "Op", email: "op@example.com", role: "user" },
};

type Who =
  | "admin"
  | "assigned operator"
  | "unassigned operator"
  | "deactivated operator";
type TournamentStatus = TournamentAdminRecord["status"];
/**
 * The exact answer of a route: the response's status (403, 303 for a
 * redirect), the rendered status (200, 409, 503), 404 for not found, or
 * 500 when the handler reached a store (they throw here) and nothing
 * caught it.
 */
type Status = number;
/**
 * What a case must answer: an exact status, or `allowed`: past every
 * permission check (neither 403 nor 404), its exact status pinned by the
 * snapshot of the whole matrix.
 */
type Expected = 403 | 409 | "allowed";

const WHO: readonly Who[] = [
  "admin",
  "assigned operator",
  "unassigned operator",
  "deactivated operator",
];
const STATUSES: readonly TournamentStatus[] = [
  "draft",
  "in_progress",
  "finished",
];

/** A filled-in form that every handler would accept if it got that far. */
const FORM = {
  name: "x",
  clubId: "regatas",
  categoryId: "1",
  player1: "Ana Díaz",
  player2: "Beto Paz",
  stageId: "final",
  accion: "asignar",
  operador: OPERATOR_ID,
  confirmar: "si",
  setA1: "21",
  setB1: "0",
};

/** A store whose `get` answers `stored` and whose other methods throw. */
function recordingStore<T extends object>(
  calls: string[],
  name: string,
  get?: (slug: string) => unknown
): T {
  return new Proxy({} as T, {
    // Not a thenable: `await` must not take it for a promise.
    get: (_, method: string) => {
      if (method === "then") return undefined;
      return async (...args: unknown[]) => {
        calls.push(`${name}.${method}`);
        if (method === "get" && get) return get(args[0] as string);
        throw new Error(`${name}.${method} reached`);
      };
    },
  });
}

/** How one kind runs one of its routes, and how its routes divide. */
type KindSetup = {
  kind: TournamentKind;
  /** Every route of the kind, by pattern. */
  routes: readonly string[];
  /** The list of the kind: both roles open it. */
  list: string;
  /** The routes of the admin's own actions: never an operator's. */
  adminOnly: readonly string[];
  /** The routes that create or edit a pair. */
  pairEdits: readonly string[];
  /** Routes only for a tournament in progress (the delay and notice). */
  inProgressOnly: readonly string[];
  run(
    panel: Panel | undefined,
    route: string,
    method: "GET" | "POST",
    status: TournamentStatus | undefined,
    assigned: boolean
  ): { outcome: Promise<RouteOutcome<unknown>>; calls: string[] };
};

/** The route context for `route` with the tournament `slug`. */
function contextFor(
  panel: Panel | undefined,
  route: string,
  method: "GET" | "POST",
  slug: string,
  category: string
): RouteContext {
  const path = route
    .replace("[slug]", slug)
    .replace("[category]", category)
    .replace("[pair]", "1")
    .replace("[match]", "1");
  return {
    locals: panel ? { panel } : {},
    request: new Request(`https://paleta.example.com${path}`, {
      method,
      ...(method === "POST" && { body: new URLSearchParams(FORM) }),
    }),
    params: { slug, category, pair: "1", match: "1" },
  };
}

const federation: KindSetup = {
  kind: "federation",
  routes: Object.keys(TOURNAMENT_ROUTE_HANDLERS),
  list: "/admin/torneos",
  adminOnly: [
    "/admin/torneos/nuevo",
    "/admin/torneos/[slug]/editar",
    "/admin/torneos/[slug]/puntuacion",
    "/admin/torneos/[slug]/empezar",
    "/admin/torneos/[slug]/terminar",
    "/admin/torneos/[slug]/volver-a-borrador",
    "/admin/torneos/[slug]/operadores",
    "/admin/torneos/[slug]/configuracion",
  ],
  pairEdits: [
    "/admin/torneos/[slug]/parejas/nueva",
    "/admin/torneos/[slug]/parejas/[pair]",
  ],
  inProgressOnly: ["/admin/torneos/[slug]/demora"],
  run(panel, route, method, status, assigned) {
    const calls: string[] = [];
    const stored =
      status &&
      tournamentRecord("x", {
        status,
        operatorIds: assigned ? [OPERATOR_ID] : ["otro"],
      });
    const repositories: RouteRepositories = {
      tournaments: async () =>
        recordingStore(calls, "tournaments", slug =>
          slug === stored?.slug ? stored : undefined
        ),
      clubs: async () => recordingStore(calls, "clubs"),
      pairs: async () => recordingStore(calls, "pairs"),
      matches: async () => recordingStore(calls, "matches"),
      operators: async () =>
        recordingStore<OperatorDirectory>(calls, "operators"),
    };
    const handler = TOURNAMENT_ROUTE_HANDLERS[
      route as keyof typeof TOURNAMENT_ROUTE_HANDLERS
    ] as (options: TournamentPageOptions) => Promise<PageResult<unknown>>;
    return {
      outcome: tournamentRoute(
        contextFor(panel, route, method, "x", "tercera"),
        handler,
        repositories
      ),
      calls,
    };
  },
};

const evento: KindSetup = {
  kind: "evento",
  routes: [
    ...Object.keys(EVENTO_ROUTE_HANDLERS),
    ...Object.keys(EVENTO_VIEW_ROUTE_HANDLERS),
    ...Object.keys(EVENTO_PLAY_ROUTE_HANDLERS),
    ...Object.keys(EVENTO_OPERATORS_ROUTE_HANDLERS),
  ],
  list: "/admin/eventos",
  // Literal paths, not the handler registries: moving a handler from
  // `eventoRoute` to a route open to operators must fail this test.
  adminOnly: [
    "/admin/eventos/nuevo",
    "/admin/eventos/[slug]/editar",
    "/admin/eventos/[slug]/operadores",
    "/admin/eventos/[slug]/categorias/nueva",
    "/admin/eventos/[slug]/categorias/[category]",
    "/admin/eventos/[slug]/categorias/[category]/nombre",
    "/admin/eventos/[slug]/categorias/[category]/puntuacion",
    "/admin/eventos/[slug]/categorias/[category]/mover",
    "/admin/eventos/[slug]/categorias/[category]/quitar",
  ],
  pairEdits: [
    "/admin/eventos/[slug]/parejas/nueva",
    "/admin/eventos/[slug]/parejas/[pair]",
  ],
  inProgressOnly: [],
  run(panel, route, method, status, assigned) {
    const calls: string[] = [];
    const stored: EventoAdminRecord | undefined =
      status &&
      eventoRecord("x", {
        status,
        operatorIds: assigned ? [OPERATOR_ID] : ["otro"],
        categories: [categoryRecord(1)],
      });
    const repositories: EventoRouteRepositories &
      EventoPlayRepositories &
      EventoOperatorsRepositories = {
      eventos: async () =>
        recordingStore(calls, "eventos", slug =>
          slug === stored?.slug ? stored : undefined
        ),
      clubs: async () => recordingStore(calls, "clubs"),
      pairs: async () => recordingStore(calls, "pairs"),
      matches: async () => recordingStore(calls, "matches"),
      operators: async () =>
        recordingStore<OperatorDirectory>(calls, "operators"),
    };
    const context = contextFor(panel, route, method, "x", "1");
    let outcome: Promise<RouteOutcome<unknown>>;
    if (route in EVENTO_PLAY_ROUTE_HANDLERS) {
      outcome = eventoPlayRoute(
        context,
        EVENTO_PLAY_ROUTE_HANDLERS[
          route as keyof typeof EVENTO_PLAY_ROUTE_HANDLERS
        ] as (options: PlayPageOptions) => Promise<PageResult<unknown>>,
        repositories
      );
    } else if (route in EVENTO_OPERATORS_ROUTE_HANDLERS) {
      outcome = eventoOperatorsRoute(
        context,
        EVENTO_OPERATORS_ROUTE_HANDLERS[
          route as keyof typeof EVENTO_OPERATORS_ROUTE_HANDLERS
        ] as (options: OperatorsPageOptions) => Promise<PageResult<unknown>>,
        repositories
      );
    } else if (route in EVENTO_VIEW_ROUTE_HANDLERS) {
      outcome = eventoViewRoute(
        context,
        EVENTO_VIEW_ROUTE_HANDLERS[
          route as keyof typeof EVENTO_VIEW_ROUTE_HANDLERS
        ] as (options: EventoPageOptions) => Promise<PageResult<unknown>>,
        repositories
      );
    } else {
      outcome = eventoRoute(
        context,
        EVENTO_ROUTE_HANDLERS[route as keyof typeof EVENTO_ROUTE_HANDLERS] as (
          options: EventoPageOptions
        ) => Promise<PageResult<unknown>>,
        repositories
      );
    }
    return { outcome, calls };
  },
};

/** What `who` must get on `route` of a tournament in `status`. */
function expected(
  setup: KindSetup,
  route: string,
  who: Who,
  status: TournamentStatus
): Expected {
  // The admin may get a "not now" (409) by status, never a 403.
  if (who === "admin") return "allowed";
  if (who === "deactivated operator") return 403;
  if (route === setup.list) return "allowed";
  if (who === "unassigned operator") return 403;
  if (setup.adminOnly.includes(route)) return 403;
  if (status === "finished") return 403;
  // "Not now", on the form and on its post alike.
  if (status === "in_progress" && setup.pairEdits.includes(route)) return 409;
  if (status === "draft" && setup.inProgressOnly.includes(route)) return 409;
  return "allowed";
}

/** The exact answer of a route run. */
async function answerOf(
  outcome: Promise<RouteOutcome<unknown>>
): Promise<Status> {
  const settled = await outcome.then(
    value => value,
    // A store method reached (they throw here), uncaught: a 500.
    () => undefined
  );
  if (!settled) return 500;
  if (settled.response) return settled.response.status;
  if (settled.result.kind === "not-found") return 404;
  return settled.result.status;
}

const panelOf = (who: Who): Panel | undefined =>
  who === "admin"
    ? admin
    : who === "deactivated operator"
      ? undefined
      : operator;

describe.each([federation, evento])(
  "$kind routes by role and status",
  setup => {
    const MATRIX = setup.routes.flatMap(route =>
      (["GET", "POST"] as const).flatMap(method =>
        WHO.flatMap(who =>
          STATUSES.map(status => [route, method, who, status] as const)
        )
      )
    );

    it("covers every route of the kind", () => {
      expect(new Set(setup.routes).size).toBe(setup.routes.length);
      expect(setup.routes).toContain(setup.list);
      for (const route of [...setup.adminOnly, ...setup.pairEdits]) {
        expect(setup.routes).toContain(route);
      }
    });

    it("pins the exact status of every case", async () => {
      const table: string[] = [];
      for (const [route, method, who, status] of MATRIX) {
        const { outcome } = setup.run(
          panelOf(who),
          route,
          method,
          status,
          who === "assigned operator" || who === "deactivated operator"
        );
        table.push(
          `${method} ${route} · ${who} · ${status} → ${await answerOf(outcome)}`
        );
      }
      expect(table).toMatchSnapshot();
    });

    it.each(MATRIX)(
      "%s %s as the %s in %s",
      async (route, method, who, status) => {
        const { outcome, calls } = setup.run(
          panelOf(who),
          route,
          method,
          status,
          // A deactivated operator's assignment stays (issue 26), for history.
          who === "assigned operator" || who === "deactivated operator"
        );
        const answer = await answerOf(outcome);

        const want = expected(setup, route, who, status);
        if (want === "allowed") {
          expect(answer).not.toBe(403);
          expect(answer).not.toBe(404);
          return;
        }
        expect(answer).toBe(want);
        if (answer === 403 && who !== "deactivated operator") {
          // An operator is sent back to their own list of this kind.
          const text = await (await outcome).response?.text();
          expect(text).toContain(
            setup.kind === "evento"
              ? "Este evento no está asignado a vos"
              : "Este torneo no está asignado a vos"
          );
        }
        // Refused: at most the one read that holds the assignment, never a
        // write; the admin's own screens and a user without a panel read
        // nothing at all.
        const read = calls.filter(call => !call.endsWith(".get"));
        expect(read).toEqual([]);
        if (who === "deactivated operator" || setup.adminOnly.includes(route)) {
          if (answer === 403) expect(calls).toEqual([]);
        }
      }
    );

    it.each(
      setup.routes
        .filter(route => route.includes("[slug]"))
        .flatMap(route =>
          (["GET", "POST"] as const).map(m => [route, m] as const)
        )
    )(
      "%s on %s: an unknown slug is the operator's same 403 and the admin's 404",
      async (route, method) => {
        const asOperator = setup.run(operator, route, method, undefined, true);
        expect(await answerOf(asOperator.outcome)).toBe(403);
        expect(asOperator.calls.filter(c => !c.endsWith(".get"))).toEqual([]);

        const asAdmin = setup.run(admin, route, method, undefined, true);
        expect(await answerOf(asAdmin.outcome)).toBe(404);
      }
    );
  }
);
