import { describe, expect, it } from "vitest";

import type {
  Category,
  EventoAdminRecord,
  MatchAdminEntry,
} from "../../data/repositories/types";
import {
  categoryRecord,
  eventoRecord,
  fakeEventos,
} from "../../tests/fake-eventos";
import { fakeMatches, storedMatch } from "../../tests/fake-matches";
import { fakePairs, storedPair } from "../../tests/fake-pairs";
import {
  eventoLifecycleRoute,
  eventoLiveStatusRoute,
  type EventoStatusRepositories,
} from "./evento-route";
import { eventoPage } from "./eventos";
import {
  finishTournamentPage,
  returnToDraftPage,
  startTournamentPage,
  type LifecyclePageOptions,
} from "./tournament-lifecycle";
import { tournamentLiveStatusPage } from "./tournament-live-status";
import type { PageResult, Panel } from "./tournaments";

// The evento lifecycle and its delay and notice (issue 39): the federation
// handlers of issues 25 and 27, run through the evento routes over the
// evento's store. No one-in-progress rule; the finish checks read each
// category's scoring; a repeated POST lands with the transition's notice.

const ORIGIN = "https://paleta.example.com";
const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};
const operator: Panel = {
  role: "operator",
  user: { id: "op", name: "Op", email: "op@example.com", role: "user" },
};

/** Category A: to 21 in one set. Category B: best of 3 to 12, 12, 7. */
const A = categoryRecord(100, {
  name: "Núcleo A",
  scoring: { bestOf: 1, targets: [21] },
  pairs: 2,
  matches: 1,
});
const B = categoryRecord(101, {
  name: "Núcleo B",
  scoring: { bestOf: 3, targets: [12, 12, 7] },
  pairs: 2,
  matches: 1,
});
const CATEGORIES: Category[] = [
  { id: "100", name: "Núcleo A", sortOrder: 1 },
  { id: "101", name: "Núcleo B", sortOrder: 2 },
];

/** Both finals, A's to 21 and B's best of 3, each with `sets`. */
const finals = (
  setsA: MatchAdminEntry["sets"],
  setsB: MatchAdminEntry["sets"]
) => [
  storedMatch(1, {
    categoryId: "100",
    stageId: "final",
    zone: null,
    sideA: { pairId: 10, name: "Ana Díaz / Beto Paz" },
    sideB: { pairId: 11, name: "Caro Sosa / Dani Gil" },
    sets: setsA,
  }),
  storedMatch(2, {
    categoryId: "101",
    stageId: "final",
    zone: null,
    scheduledAt: "2027-02-13T20:00",
    sideA: { pairId: 20, name: "Eva Ruiz / Ana Díaz" },
    sideB: { pairId: 21, name: "Dani Gil / Beto Paz" },
    sets: setsB,
  }),
];

function setup(
  evento: Partial<EventoAdminRecord>,
  matches: MatchAdminEntry[] = finals(null, null)
) {
  const eventos = fakeEventos([
    eventoRecord("x", { categories: [A, B], operatorIds: ["op"], ...evento }),
  ]);
  const pairs = fakePairs([
    storedPair(10, "ana-diaz", "beto-paz", { categoryId: "100" }),
    storedPair(11, "caro-sosa", "dani-gil", { categoryId: "100" }),
    storedPair(20, "eva-ruiz", "ana-diaz", { categoryId: "101" }),
    storedPair(21, "dani-gil", "beto-paz", { categoryId: "101" }),
  ]);
  const store = fakeMatches(matches);
  const repositories: EventoStatusRepositories = {
    eventos: async () => eventos.repository,
    pairs: async () => ({
      ...pairs.repository,
      categories: async () => CATEGORIES,
    }),
    matches: async () => store.repository,
  };
  const context = (
    panel: Panel,
    path: string,
    form?: Record<string, string>
  ) => ({
    locals: { panel },
    request: new Request(`${ORIGIN}/admin/eventos/x/${path}`, {
      method: form ? "POST" : "GET",
      ...(form && { body: new URLSearchParams(form) }),
    }),
    params: { slug: "x" },
  });
  const lifecycle = (
    handler: (o: LifecyclePageOptions) => Promise<PageResult<unknown>>,
    path: string,
    { panel = admin, post = false } = {}
  ) =>
    eventoLifecycleRoute(
      context(panel, path, post ? {} : undefined),
      handler,
      repositories
    );
  const liveStatus = (panel: Panel, form?: Record<string, string>) =>
    eventoLiveStatusRoute(
      context(panel, "demora", form),
      tournamentLiveStatusPage,
      repositories
    );
  return {
    eventos,
    lifecycle,
    liveStatus,
    stored: () => eventos.rows.get("x")!,
  };
}

const locationOf = async (
  outcome: Promise<{ response?: Response; result?: unknown }>
) => {
  const { response } = await outcome;
  expect(response?.status).toBe(303);
  return response?.headers.get("Location");
};

describe("starting an evento (issue 39)", () => {
  it("asks first, in evento words, and writes nothing on GET", async () => {
    const { lifecycle, eventos } = setup({});
    const { result } = await lifecycle(startTournamentPage, "empezar");
    expect(result).toMatchObject({
      kind: "render",
      status: 200,
      view: { step: "confirm", transition: "start" },
    });
    expect(eventos.calls).toEqual(["get"]);
  });

  it("starts it with no one-in-progress check, and a repeated POST lands with the same notice", async () => {
    const { lifecycle, eventos, stored } = setup({});
    await expect(
      locationOf(lifecycle(startTournamentPage, "empezar", { post: true }))
    ).resolves.toBe("/admin/eventos/x?empezado=1");
    expect(stored().status).toBe("in_progress");

    await expect(
      locationOf(lifecycle(startTournamentPage, "empezar", { post: true }))
    ).resolves.toBe("/admin/eventos/x?empezado=1");
    expect(eventos.calls.filter(call => call.startsWith("start"))).toEqual([
      "start x",
    ]);
    // The store has no `inProgress`: an evento never asks for one.
    expect(eventos.calls).not.toContain("inProgress");
  });

  it("refuses an evento whose category scoring cannot be read", async () => {
    const { lifecycle, eventos } = setup({
      categories: [A, { ...B, scoring: undefined }],
    });
    const { result } = await lifecycle(startTournamentPage, "empezar", {
      post: true,
    });
    expect(result).toMatchObject({
      status: 409,
      view: {
        step: "refused",
        reason: expect.stringContaining("una categoría del evento"),
      },
    });
    expect(eventos.calls).not.toContain("start x");
  });

  it("answers 403 to an operator, even one assigned, writing nothing", async () => {
    const { lifecycle, eventos } = setup({});
    const { response } = await lifecycle(startTournamentPage, "empezar", {
      panel: operator,
      post: true,
    });
    expect(response?.status).toBe(403);
    expect(eventos.calls).toEqual([]);
  });
});

describe("finishing an evento (issue 39)", () => {
  it("lists what is missing, in evento words, with links in Eventos, and writes nothing", async () => {
    const { lifecycle, eventos } = setup(
      { status: "in_progress" },
      finals([[21, 3]], null)
    );
    const { result } = await lifecycle(finishTournamentPage, "terminar", {
      post: true,
    });
    expect(result).toMatchObject({
      status: 409,
      view: {
        step: "refused",
        reason: "Antes de terminar el evento hay que resolver esto:",
        problems: [
          {
            text: expect.stringContaining("Falta el resultado: Núcleo B"),
            href: "/admin/eventos/x/partidos/2/resultado",
          },
        ],
      },
    });
    expect(eventos.calls).not.toContain("finish x");
  });

  it("reads each result with its category's scoring", async () => {
    // A's result is best of 3, as B's: incomplete under A's to-21 scoring.
    const { lifecycle } = setup(
      { status: "in_progress" },
      finals(
        [
          [12, 3],
          [12, 4],
        ],
        [
          [12, 3],
          [12, 4],
        ]
      )
    );
    const { result } = await lifecycle(finishTournamentPage, "terminar", {
      post: true,
    });
    expect(result).toMatchObject({
      status: 409,
      view: {
        problems: [
          {
            text: expect.stringContaining(
              "El resultado no está completo: Núcleo A"
            ),
          },
        ],
      },
    });
  });

  it("finishes an evento whose results pass their own categories' scorings, clearing the delay and notice, and a repeated POST lands with the same notice", async () => {
    const { lifecycle, eventos, stored } = setup(
      {
        status: "in_progress",
        delayMinutes: 15,
        notice: "Hola",
        noticeUpdatedAt: "2026-12-18T18:00:00.000Z",
      },
      finals(
        [[21, 3]],
        [
          [12, 3],
          [12, 4],
        ]
      )
    );
    await expect(
      locationOf(lifecycle(finishTournamentPage, "terminar", { post: true }))
    ).resolves.toBe("/admin/eventos/x?terminado=1");
    expect(stored()).toMatchObject({
      status: "finished",
      delayMinutes: null,
      notice: null,
      noticeUpdatedAt: null,
    });
    await expect(
      locationOf(lifecycle(finishTournamentPage, "terminar", { post: true }))
    ).resolves.toBe("/admin/eventos/x?terminado=1");
    expect(eventos.calls.filter(call => call.startsWith("finish"))).toEqual([
      "finish x",
    ]);
  });
});

describe("an evento back to draft (issue 39)", () => {
  it("goes back to draft, keeping its operators and clearing the delay and notice, and a repeated POST lands with the same notice", async () => {
    const { lifecycle, stored } = setup({
      status: "in_progress",
      delayMinutes: 15,
      notice: "Hola",
      noticeUpdatedAt: "2026-12-18T18:00:00.000Z",
    });
    for (let i = 0; i < 2; i++) {
      await expect(
        locationOf(
          lifecycle(returnToDraftPage, "volver-a-borrador", { post: true })
        )
      ).resolves.toBe("/admin/eventos/x?borrador=1");
    }
    expect(stored()).toMatchObject({
      status: "draft",
      operatorIds: ["op"],
      delayMinutes: null,
      notice: null,
    });
  });
});

describe("the delay and notice of an evento (issue 39)", () => {
  const form = { demora: "20", aviso: "La cancha 2 está sin luz" };

  it("lets an assigned operator set them while in progress, stored on the evento", async () => {
    const { liveStatus, stored } = setup({ status: "in_progress" });
    await expect(locationOf(liveStatus(operator, form))).resolves.toBe(
      "/admin/eventos/x?demora-guardada=1"
    );
    expect(stored()).toMatchObject({
      delayMinutes: 20,
      notice: "La cancha 2 está sin luz",
      noticeUpdatedAt: expect.any(String),
    });
  });

  it("clears the notice and keeps the delay", async () => {
    const { liveStatus, stored } = setup({
      status: "in_progress",
      delayMinutes: 20,
      notice: "Hola",
      noticeUpdatedAt: "2026-12-18T18:00:00.000Z",
    });
    await expect(
      locationOf(liveStatus(operator, { accion: "borrar-aviso" }))
    ).resolves.toBe("/admin/eventos/x?aviso-borrado=1");
    expect(stored()).toMatchObject({ delayMinutes: 20, notice: null });
  });

  it("refuses them on a draft, saying why in evento words", async () => {
    const { liveStatus, eventos } = setup({});
    const { result } = await liveStatus(admin, form);
    expect(result).toMatchObject({
      status: 409,
      view: { refused: "El evento no está en juego." },
    });
    expect(eventos.calls).not.toContain("updateLiveStatus x");
  });

  it("answers 403 to an operator not assigned", async () => {
    const { liveStatus, eventos } = setup({
      status: "in_progress",
      operatorIds: ["otro"],
    });
    const { response } = await liveStatus(operator, form);
    expect(response?.status).toBe(403);
    expect(eventos.calls).toEqual(["get"]);
  });
});

describe("the evento screen's lifecycle (issue 39)", () => {
  const screen = async (panel: Panel, evento: Partial<EventoAdminRecord>) => {
    const eventos = fakeEventos([
      eventoRecord("x", { categories: [A, B], operatorIds: ["op"], ...evento }),
    ]);
    const result = await eventoPage({
      panel,
      request: new Request(`${ORIGIN}/admin/eventos/x`),
      slug: "x",
      eventos: eventos.repository,
      clubs: { list: async () => [] },
    });
    if (result.kind !== "render" || "failure" in result.view) {
      throw new Error("no view");
    }
    return result.view;
  };

  it("gives the admin the start step on a draft, with its counts from the evento read", async () => {
    const view = await screen(admin, {});
    expect(view.forward).toMatchObject({
      label: "Empezar evento",
      href: "/admin/eventos/x/empezar",
      state: { state: "enabled" },
    });
    expect(view.backward).toBeUndefined();
    expect(view.liveStatus).toBeUndefined();
  });

  it("disables the start with its reason while no match is loaded", async () => {
    const view = await screen(admin, {
      categories: [
        { ...A, matches: 0 },
        { ...B, matches: 0 },
      ],
    });
    expect(view.forward).toMatchObject({
      state: { state: "disabled", reason: "Falta cargar partidos" },
    });
  });

  it("gives the admin finish, back to draft and the delay while in progress", async () => {
    const view = await screen(admin, { status: "in_progress" });
    expect(view.forward).toMatchObject({
      label: "Terminar evento",
      hint: "Queda cerrado con sus resultados.",
      href: "/admin/eventos/x/terminar",
    });
    expect(view.backward).toEqual([
      expect.objectContaining({
        label: "Pasar a borrador",
        href: "/admin/eventos/x/volver-a-borrador",
      }),
    ]);
    expect(view.liveStatus).toMatchObject({ href: "/admin/eventos/x/demora" });
  });

  it("gives an assigned operator the delay row, and no step forward or back", async () => {
    const view = await screen(operator, { status: "in_progress" });
    expect(view.liveStatus).toMatchObject({ href: "/admin/eventos/x/demora" });
    expect(view.forward).toBeUndefined();
    expect(view.backward).toBeUndefined();
  });
});
