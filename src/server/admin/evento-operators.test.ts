import { describe, expect, it } from "vitest";

import type { OperatorAccountSummary } from "../../domain/tournament-operators";
import {
  categoryRecord,
  eventoRecord,
  fakeEventos,
} from "../../tests/fake-eventos";
import { fakeMatches } from "../../tests/fake-matches";
import { fakePairs } from "../../tests/fake-pairs";
import { eventoOperatorsRoute, eventoPlayRoute } from "./evento-route";
import { tournamentOperatorsPage } from "./tournament-operators";
import { editPairPage, newPairPage } from "./tournament-pairs";
import type { Panel } from "./tournaments";

// An evento's operators (issue 38): the federation's screen and handler
// (issue 26) over the evento's assignments, run through the evento route
// as the page runs it. And the one status rule an operator meets on an
// evento's pairs: none in progress (409), while the admin still edits them.

const ORIGIN = "https://paleta.example.com";

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};
const operator: Panel = {
  role: "operator",
  user: { id: "op-1", name: "Uno", email: "op1@example.com", role: "user" },
};

const ACCOUNTS: OperatorAccountSummary[] = [
  { id: "op-1", name: "Operadora Uno", active: true },
  { id: "op-2", name: "Operador Dos", active: true },
  { id: "op-3", name: "Operadora Tres", active: false },
];

function setup(status: "draft" | "in_progress" | "finished" = "draft") {
  const db = fakeEventos([
    eventoRecord("nucleo", { status, categories: [categoryRecord(1)] }),
  ]);
  const run = (
    panel: Panel,
    method: "GET" | "POST",
    fields: Record<string, string> = {},
    query = ""
  ) =>
    eventoOperatorsRoute(
      {
        locals: { panel },
        request: new Request(
          `${ORIGIN}/admin/eventos/nucleo/operadores${query}`,
          {
            method,
            ...(method === "POST" && { body: new URLSearchParams(fields) }),
          }
        ),
        params: { slug: "nucleo" },
      },
      tournamentOperatorsPage,
      {
        eventos: async () => db.repository,
        operators: async () => ({ list: async () => ACCOUNTS }),
      }
    );
  const assign = (operador: string) =>
    run(admin, "POST", { accion: "asignar", operador });
  const remove = (operador: string) =>
    run(admin, "POST", { accion: "quitar", operador });
  return { db, run, assign, remove };
}

describe("the evento operators screen (issue 38)", () => {
  it("lets the admin assign two operators and remove one, landing back on the evento's screen with a notice", async () => {
    const { db, assign, remove } = setup();

    const first = await assign("op-1");
    expect(first.response?.status).toBe(303);
    expect(first.response?.headers.get("Location")).toBe(
      "/admin/eventos/nucleo/operadores?operador-asignado=1"
    );
    await assign("op-2");
    expect(db.rows.get("nucleo")?.operatorIds).toEqual(["op-1", "op-2"]);

    const removed = await remove("op-1");
    expect(removed.response?.headers.get("Location")).toBe(
      "/admin/eventos/nucleo/operadores?operador-quitado=1"
    );
    expect(db.rows.get("nucleo")?.operatorIds).toEqual(["op-2"]);
  });

  it("offers only the active operators not yet assigned", async () => {
    const { assign, run } = setup();
    await assign("op-1");

    const { result } = await run(admin, "GET");

    expect(result).toMatchObject({
      kind: "render",
      status: 200,
      view: {
        tournamentName: "Evento nucleo",
        operators: {
          assigned: [{ id: "op-1", name: "Operadora Uno" }],
          choices: [{ value: "op-2", label: "Operador Dos" }],
          action: "/admin/eventos/nucleo/operadores",
        },
      },
    });
  });

  /** Follows a redirect to the screen and returns the notice it shows. */
  async function noticeAfter(
    run: ReturnType<typeof setup>["run"],
    location: string | null | undefined
  ) {
    const query = location?.slice(location.indexOf("?")) ?? "";
    const { result } = await run(admin, "GET", {}, query);
    return result?.kind === "render" && !("failure" in result.view)
      ? result.view.notice
      : undefined;
  }

  it("says an operator assigned twice already was, writing one row", async () => {
    const { db, run, assign } = setup();
    await assign("op-1");

    const { response } = await assign("op-1");

    const location = response?.headers.get("Location");
    expect(response?.status).toBe(303);
    expect(location).toBe(
      "/admin/eventos/nucleo/operadores?operador-ya-asignado=1"
    );
    expect(await noticeAfter(run, location)).toBe("operator-already");
    expect(db.rows.get("nucleo")?.operatorIds).toEqual(["op-1"]);
    expect(db.calls.filter(call => call === "assignOperator")).toHaveLength(1);
  });

  it("treats removing someone not assigned as done, writing nothing", async () => {
    const { db, run, assign, remove } = setup();
    await assign("op-1");

    const { response } = await remove("op-2");

    const location = response?.headers.get("Location");
    expect(response?.status).toBe(303);
    expect(location).toBe(
      "/admin/eventos/nucleo/operadores?operador-quitado=1"
    );
    expect(await noticeAfter(run, location)).toBe("operator-removed");
    expect(db.calls).not.toContain("removeOperator");
    expect(db.rows.get("nucleo")?.operatorIds).toEqual(["op-1"]);
  });

  it("removes the last operator, leaving the list empty", async () => {
    const { db, run, assign, remove } = setup();
    await assign("op-1");

    const { response } = await remove("op-1");

    const location = response?.headers.get("Location");
    expect(location).toBe(
      "/admin/eventos/nucleo/operadores?operador-quitado=1"
    );
    expect(await noticeAfter(run, location)).toBe("operator-removed");
    expect(db.rows.get("nucleo")?.operatorIds).toEqual([]);
    const { result } = await run(admin, "GET");
    expect(result).toMatchObject({
      view: {
        operators: {
          assigned: [],
          choices: [
            { value: "op-2", label: "Operador Dos" },
            { value: "op-1", label: "Operadora Uno" },
          ],
        },
      },
    });
  });

  it("refuses a deactivated user, with the notice and writing nothing", async () => {
    const { db, run, assign } = setup();

    const { response } = await assign("op-3");

    const location = response?.headers.get("Location");
    expect(response?.status).toBe(303);
    expect(await noticeAfter(run, location)).toBe("operator-unavailable");
    expect(db.calls).not.toContain("assignOperator");
    expect(db.rows.get("nucleo")?.operatorIds).toEqual([]);
  });

  it("refuses a deactivated operator, writing nothing", async () => {
    const { db, assign } = setup();

    const { response } = await assign("op-3");

    expect(response?.headers.get("Location")).toBe(
      "/admin/eventos/nucleo/operadores?operador-no-disponible=1"
    );
    expect(db.calls).not.toContain("assignOperator");
  });

  it("changes nothing once the evento finished, sending the admin to its screen", async () => {
    const { db, assign, run } = setup("finished");

    for (const outcome of [await assign("op-1"), await run(admin, "GET")]) {
      expect(outcome.response?.status).toBe(303);
      expect(outcome.response?.headers.get("Location")).toBe(
        "/admin/eventos/nucleo"
      );
    }
    expect(db.calls).not.toContain("assignOperator");
  });

  it.each(["GET", "POST"] as const)(
    "answers 403 on %s to an operator, even one assigned, before making any repository",
    async method => {
      const { db, run } = setup();
      db.rows.get("nucleo")!.operatorIds = ["op-1"];

      const { response } = await run(operator, method, {
        accion: "asignar",
        operador: "op-2",
      });

      expect(response?.status).toBe(403);
      expect(db.calls).toEqual([]);
    }
  );

  it("tells the admin about an unknown evento with a 404", async () => {
    const db = fakeEventos();
    const { result } = await eventoOperatorsRoute(
      {
        locals: { panel: admin },
        request: new Request(`${ORIGIN}/admin/eventos/no-existe/operadores`),
        params: { slug: "no-existe" },
      },
      tournamentOperatorsPage,
      {
        eventos: async () => db.repository,
        operators: async () => ({ list: async () => ACCOUNTS }),
      }
    );

    expect(result).toEqual({ kind: "not-found" });
  });
});

describe("an evento's pairs in progress (issue 38)", () => {
  function runPair(
    panel: Panel,
    route: "new" | "edit",
    method: "GET" | "POST"
  ) {
    const db = fakeEventos([
      eventoRecord("nucleo", {
        status: "in_progress",
        operatorIds: ["op-1"],
        categories: [categoryRecord(1)],
      }),
    ]);
    const pairs = fakePairs();
    const path =
      route === "new"
        ? "/admin/eventos/nucleo/parejas/nueva"
        : "/admin/eventos/nucleo/parejas/1";
    const outcome = eventoPlayRoute(
      {
        locals: { panel },
        request: new Request(`${ORIGIN}${path}`, {
          method,
          ...(method === "POST" && {
            body: new URLSearchParams({
              categoryId: "1",
              player1: "Ana Díaz",
              player2: "Beto Paz",
            }),
          }),
        }),
        params: { slug: "nucleo", pair: "1", category: "1" },
      },
      route === "new" ? newPairPage : editPairPage,
      {
        eventos: async () => db.repository,
        pairs: async () => pairs.repository,
        matches: async () => fakeMatches().repository,
      }
    );
    return { outcome, pairs };
  }

  it.each([
    ["new", "GET"],
    ["new", "POST"],
    ["edit", "GET"],
    ["edit", "POST"],
  ] as const)(
    "refuses the assigned operator's %s pair on %s with 409 and the evento's reason, writing nothing",
    async (route, method) => {
      const { outcome, pairs } = runPair(operator, route, method);
      const { result } = await outcome;

      expect(result).toMatchObject({ kind: "render", status: 409 });
      expect(JSON.stringify(result)).toContain(
        "Las parejas no se cambian con el evento en juego"
      );
      expect(pairs.calls.filter(call => /create|update/.test(call))).toEqual(
        []
      );
    }
  );

  it("lets the admin still open the new pair form", async () => {
    const { outcome } = runPair(admin, "new", "GET");
    const { result } = await outcome;

    expect(result).toMatchObject({ kind: "render", status: 200 });
  });
});
