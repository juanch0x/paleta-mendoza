import { describe, expect, it } from "vitest";

import {
  PAIR_MESSAGES,
  PLAYER_NOT_LISTED,
  resultsMoveWarning,
} from "../../domain/pair-validation";
import type {
  PairAdminEntry,
  TournamentAdminRecord,
  TournamentAdminRepository,
} from "../../data/repositories/types";
import { fakeMatches } from "../../tests/fake-matches";
import { FAKE_CATEGORIES, fakePairs, storedPair } from "../../tests/fake-pairs";
import { PERMISSION_REASONS } from "../access/permissions";
import {
  editPairPage,
  newPairPage,
  CONFIRM_RESULTS_FIELD,
  PAIR_FAILURES,
  categoriesSummary,
  categoryPairs,
  tournamentCategoryPage,
  type PairPageView,
} from "./tournament-pairs";
import { tournamentPage, type Panel, type PageResult } from "./tournaments";

const ORIGIN = "https://paleta.example.com";

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};
const operator: Panel = {
  role: "operator",
  user: { id: "u2", name: "Op", email: "operador@example.com", role: "user" },
};

const tournament = (
  overrides: Partial<TournamentAdminRecord> = {}
): TournamentAdminRecord => ({
  slug: "t",
  name: "Torneo",
  clubId: "regatas",
  clubName: "Regatas",
  status: "draft",
  scoring: { bestOf: 3, targets: [12, 12, 7] },
  hasResults: false,
  operatorIds: [],
  delayMinutes: null,
  notice: null,
  noticeUpdatedAt: null,
  ...overrides,
});

function setup(
  pairs: PairAdminEntry[] = [],
  record: TournamentAdminRecord = tournament()
) {
  const store = fakePairs(pairs);
  const tournamentCalls: string[] = [];
  const tournaments = {
    async get(slug: string) {
      tournamentCalls.push(`get ${slug}`);
      return slug === record.slug ? record : undefined;
    },
  } as TournamentAdminRepository;
  const logs: string[] = [];
  const options = (request: Request, pairId?: string) => ({
    panel: admin,
    request,
    slug: "t",
    pairId,
    tournaments,
    clubs: { list: async () => [] },
    pairs: store.repository,
    matches: fakeMatches().repository,
    log: (message: string) => logs.push(message),
  });
  return { store, options, tournamentCalls, logs };
}

const get = (path: string) => new Request(`${ORIGIN}${path}`);
const post = (path: string, fields: Record<string, string>) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    body: new URLSearchParams(fields),
  });
const writes = (calls: string[]) =>
  calls.filter(call => /^(create|update)/.test(call));

/** The form view of a result, or a failure. */
function formOf(result: PageResult<PairPageView>) {
  if (result.kind !== "render" || !("step" in result.view))
    throw new Error(`expected a pair page, got ${JSON.stringify(result)}`);
  if (result.view.step !== "form") throw new Error("expected the form");
  return result.view;
}

const NEW = "/admin/torneos/t/parejas/nueva";
const pairFields = (
  player1: string,
  player2: string,
  overrides: Record<string, string> = {}
) => ({ categoryId: "tercera", player1, player2, zone: "", ...overrides });

describe("categoriesSummary", () => {
  it("lists every category, highest first, with its pair count and a link to its page", () => {
    expect(
      categoriesSummary("t", FAKE_CATEGORIES, [
        { categoryId: "tercera", count: 8 },
        { categoryId: "primera", count: 1 },
      ])
    ).toEqual([
      {
        id: "primera",
        name: "Primera",
        countLabel: "1 pareja",
        href: "/admin/torneos/t/primera",
      },
      {
        id: "segunda",
        name: "Segunda",
        countLabel: "sin parejas",
        href: "/admin/torneos/t/segunda",
      },
      {
        id: "tercera",
        name: "Tercera",
        countLabel: "8 parejas",
        href: "/admin/torneos/t/tercera",
      },
      {
        id: "cuarta",
        name: "Cuarta",
        countLabel: "sin parejas",
        href: "/admin/torneos/t/cuarta",
      },
    ]);
  });
});

describe("categoryPairs", () => {
  const enabled = {
    add: { state: "enabled" },
    edit: { state: "enabled" },
  } as const;

  it("groups the category's pairs by zone (no zone last), by name, with registry names", () => {
    const section = categoryPairs(
      tournament(),
      "tercera",
      [
        storedPair(1, "eva-ruiz", "dani-gil", { zone: "B" }),
        storedPair(2, "caro-sosa", "beto-paz", { zone: "A" }),
        storedPair(3, "ana-diaz", "beto-paz", { categoryId: "primera" }),
        storedPair(4, "ana-diaz", "eva-ruiz"),
      ],
      enabled
    );

    expect(section.add).toEqual({
      kind: "link",
      href: "/admin/torneos/t/parejas/nueva?categoria=tercera",
    });
    expect(section.count).toBe(3);
    expect(
      section.zones.map(zone => [
        zone.heading,
        zone.rows.map(row => [row.value, row.edit]),
      ])
    ).toEqual([
      [
        "Zona A",
        [
          [
            "Caro Sosa / Beto Paz",
            { kind: "link", href: "/admin/torneos/t/parejas/2" },
          ],
        ],
      ],
      [
        "Zona B",
        [
          [
            "Eva Ruiz / Dani Gil",
            { kind: "link", href: "/admin/torneos/t/parejas/1" },
          ],
        ],
      ],
      [
        "Sin zona",
        [
          [
            "Ana Díaz / Eva Ruiz",
            { kind: "link", href: "/admin/torneos/t/parejas/4" },
          ],
        ],
      ],
    ]);
  });

  it("has no zone headings when no pair of the category has a zone", () => {
    const section = categoryPairs(
      tournament(),
      "tercera",
      [storedPair(1, "ana-diaz", "beto-paz")],
      enabled
    );

    expect(section.zones).toHaveLength(1);
    expect(section.zones[0].heading).toBeUndefined();
  });

  it("shows no Agregar pareja and no Editar in a finished tournament, without the admin's role", () => {
    const section = categoryPairs(
      tournament({ status: "finished" }),
      "tercera",
      [storedPair(1, "ana-diaz", "beto-paz")],
      {
        add: { state: "disabled", reason: PERMISSION_REASONS.finished },
        edit: { state: "disabled", reason: PERMISSION_REASONS.finished },
      }
    );

    expect(section.add).toEqual({ kind: "none" });
    expect(section.zones[0].rows[0].edit).toEqual({ kind: "none" });
  });

  it("keeps Agregar pareja and Editar for the admin in a finished tournament (issue 30)", () => {
    const section = categoryPairs(
      tournament({ status: "finished" }),
      "tercera",
      [storedPair(1, "ana-diaz", "beto-paz")],
      enabled,
      "admin"
    );

    expect(section.add.kind).toBe("link");
    expect(section.zones[0].rows[0].edit.kind).toBe("link");
  });
});

describe("the tournament screen (summary)", () => {
  it("shows the Categorías card from the counts only, reading no pair", async () => {
    const { store, options } = setup([
      storedPair(1, "ana-diaz", "beto-paz"),
      storedPair(2, "caro-sosa", "dani-gil"),
    ]);

    const result = await tournamentPage(options(get("/admin/torneos/t")));

    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the screen");
    expect(result.view.categories.map(c => [c.name, c.countLabel])).toEqual([
      ["Primera", "sin parejas"],
      ["Segunda", "sin parejas"],
      ["Tercera", "2 parejas"],
      ["Cuarta", "sin parejas"],
    ]);
    expect(store.calls).toEqual(["categoryCounts t", "categories"]);
  });

  it("answers 503 with a way to retry when the counts cannot be read", async () => {
    const { store, options, logs } = setup();
    store.state.fails = true;

    await expect(
      tournamentPage(options(get("/admin/torneos/t")))
    ).resolves.toEqual({
      kind: "render",
      status: 503,
      view: { failure: "load" },
    });
    expect(logs.join()).not.toContain("network");
  });
});

describe("tournamentCategoryPage", () => {
  const page = (
    path: string,
    categoryId: string,
    pairs: PairAdminEntry[] = [],
    record?: TournamentAdminRecord
  ) => {
    const { store, options } = setup(pairs, record);
    return {
      store,
      result: tournamentCategoryPage({ ...options(get(path)), categoryId }),
    };
  };

  it("lists only that category's pairs, reading only them", async () => {
    const { store, result } = page("/admin/torneos/t/tercera", "tercera", [
      storedPair(1, "ana-diaz", "beto-paz"),
      storedPair(2, "caro-sosa", "dani-gil", { categoryId: "primera" }),
    ]);

    const view = await result;
    if (view.kind !== "render" || "failure" in view.view)
      throw new Error("expected the page");
    expect(view.view.category).toEqual({ id: "tercera", name: "Tercera" });
    expect(view.view.pairs.zones[0].rows.map(row => row.value)).toEqual([
      "Ana Díaz / Beto Paz",
    ]);
    expect(store.calls).toEqual(["categories", "list t tercera"]);
  });

  it("after adding a pair, offers to add another in that category", async () => {
    const view = await page(
      "/admin/torneos/t/tercera?pareja=agregada",
      "tercera"
    ).result;

    expect(view).toMatchObject({
      kind: "render",
      view: {
        notice: "pair-added",
        addAnother: "/admin/torneos/t/parejas/nueva?categoria=tercera",
      },
    });
  });

  it("shows the admin a finished tournament with its note at the top and its controls (issue 30)", async () => {
    const view = await page(
      "/admin/torneos/viejo/tercera",
      "tercera",
      [storedPair(1, "ana-diaz", "beto-paz")],
      tournament({ status: "finished" })
    ).result;

    if (view.kind !== "render" || "failure" in view.view)
      throw new Error("expected the page");
    expect(view.view.lockNotice).toBeUndefined();
    expect(view.view.finishedNote).toBe(PERMISSION_REASONS.finishedCorrections);
    expect(view.view.pairs.add.kind).toBe("link");
    expect(view.view.pairs.zones[0].rows[0].edit.kind).toBe("link");
  });

  it.each(["quinta", "parejas", ""])(
    "answers 404 for the category %j",
    async categoryId => {
      await expect(
        page(`/admin/torneos/t/${categoryId}`, categoryId).result
      ).resolves.toEqual({ kind: "not-found" });
    }
  );

  it("answers 503 when the pairs cannot be read", async () => {
    const { store, options } = setup();
    store.state.fails = true;

    await expect(
      tournamentCategoryPage({
        ...options(get("/admin/torneos/t/tercera")),
        categoryId: "tercera",
      })
    ).resolves.toEqual({
      kind: "render",
      status: 503,
      view: { failure: "load" },
    });
  });

  it("is forbidden for an operator not assigned to the tournament, after reading only the tournament", async () => {
    const { store, options, tournamentCalls } = setup(
      [],
      tournament({ operatorIds: ["otro"] })
    );

    await expect(
      tournamentCategoryPage({
        ...options(get("/admin/torneos/t/tercera")),
        categoryId: "tercera",
        panel: operator,
      })
    ).resolves.toEqual({ kind: "forbidden" });
    expect(store.calls).toEqual([]);
    expect(tournamentCalls).toEqual(["get t"]);
  });

  it("shows an assigned operator the pairs in progress with 'Agregar pareja' disabled and the reason once, and no 'Editar'", async () => {
    const { options } = setup(
      [storedPair(1, "ana-diaz", "beto-paz")],
      tournament({ status: "in_progress", operatorIds: ["u2"] })
    );

    const result = await tournamentCategoryPage({
      ...options(get("/admin/torneos/t/tercera")),
      categoryId: "tercera",
      panel: operator,
    });

    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the category page");
    expect(result.view.pairs.add).toEqual({
      kind: "disabled",
      reason: PERMISSION_REASONS.pairsInProgress,
    });
    expect(result.view.pairs.zones[0]?.rows.map(row => row.edit)).toEqual([
      { kind: "none" },
    ]);
    expect(result.view.pairsLock).toBe(
      "Las parejas no se cambian con el torneo en juego"
    );
    expect(result.view.lockNotice).toBeUndefined();
  });

  it("keeps the admin's pair links in progress (the exception), with no pairs notice", async () => {
    const { options } = setup(
      [storedPair(1, "ana-diaz", "beto-paz")],
      tournament({ status: "in_progress" })
    );

    const result = await tournamentCategoryPage({
      ...options(get("/admin/torneos/t/tercera")),
      categoryId: "tercera",
    });

    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the category page");
    expect(result.view.pairs.add.kind).toBe("link");
    expect(result.view.pairs.zones[0]?.rows[0]?.edit.kind).toBe("link");
    expect(result.view.pairsLock).toBeUndefined();
  });
});

describe("newPairPage", () => {
  it("asks for the category first, with how many pairs each has", async () => {
    const { options } = setup([storedPair(1, "ana-diaz", "beto-paz")]);

    const result = await newPairPage(options(get(NEW)));

    expect(result).toMatchObject({
      kind: "render",
      status: 200,
      view: {
        step: "choose-category",
        categories: [
          { id: "primera", count: 0, href: `${NEW}?categoria=primera` },
          { id: "segunda", count: 0 },
          { id: "tercera", name: "Tercera", count: 1 },
          { id: "cuarta", count: 0 },
        ],
      },
    });
  });

  it("does not offer a player already paired in the category, and does offer them in another", async () => {
    const { options } = setup([storedPair(1, "ana-diaz", "beto-paz")]);

    const tercera = formOf(
      await newPairPage(options(get(`${NEW}?categoria=tercera`)))
    );
    const primera = formOf(
      await newPairPage(options(get(`${NEW}?categoria=primera`)))
    );

    expect(tercera.categoryName).toBe("Tercera");
    expect(tercera.players).toEqual(["Caro Sosa", "Dani Gil", "Eva Ruiz"]);
    expect(primera.players).toEqual([
      "Ana Díaz",
      "Beto Paz",
      "Caro Sosa",
      "Dani Gil",
      "Eva Ruiz",
    ]);
  });

  it("adds a pair and goes back to the screen, ready to add another", async () => {
    const { store, options } = setup();

    const result = await newPairPage(
      options(post(NEW, pairFields("ana díaz", "Beto Paz", { zone: "a" })))
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t/tercera?pareja=agregada",
    });
    expect(store.rows).toEqual([
      storedPair(1, "ana-diaz", "beto-paz", { zone: "A" }),
    ]);
  });

  it.each([
    [
      "the same two players in reverse order",
      pairFields("Beto Paz", "Ana Díaz"),
      { field: "player1", message: PAIR_MESSAGES.pairTaken("Tercera") },
    ],
    [
      "the same player twice",
      pairFields("Eva Ruiz", "Eva Ruiz"),
      { field: "player2", message: PAIR_MESSAGES.samePlayer },
    ],
    [
      "an already-paired player",
      pairFields("Eva Ruiz", "Ana Díaz"),
      {
        field: "player2",
        message: PAIR_MESSAGES.playerTaken("Ana Díaz", "Tercera"),
      },
    ],
    [
      "a player not in the registry",
      pairFields("Eva Ruiz", "Nadie Nunca"),
      { field: "player2", message: PAIR_MESSAGES.playerUnknown("Nadie Nunca") },
    ],
  ])(
    "refuses %s sent straight to the handler, with a plain message, and writes nothing",
    async (_, fields, error) => {
      const { store, options } = setup([storedPair(1, "ana-diaz", "beto-paz")]);

      const result = await newPairPage(options(post(NEW, fields)));

      expect(result).toMatchObject({ kind: "render", status: 422 });
      expect(formOf(result).errors).toEqual([error]);
      expect(formOf(result).values).toEqual(fields);
      expect(writes(store.calls)).toEqual([]);
    }
  );

  it("shows the category list again when the posted category is unknown", async () => {
    const { store, options } = setup();

    const result = await newPairPage(
      options(
        post(NEW, pairFields("Ana Díaz", "Beto Paz", { categoryId: "x" }))
      )
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: { step: "choose-category", error: PAIR_MESSAGES.categoryUnknown },
    });
    expect(writes(store.calls)).toEqual([]);
  });

  it("shows a store refusal as the same plain message, after reading the pairs again", async () => {
    const { store, options } = setup();
    // Someone paired Ana in Tercera between the check and the write.
    store.state.answer = "conflict";
    store.state.meanwhile = storedPair(9, "ana-diaz", "caro-sosa");

    const result = await newPairPage(
      options(post(NEW, pairFields("Ana Díaz", "Beto Paz")))
    );

    expect(result).toMatchObject({ kind: "render", status: 409 });
    expect(formOf(result).errors).toEqual([
      {
        field: "player1",
        message: PAIR_MESSAGES.playerTaken("Ana Díaz", "Tercera"),
      },
    ]);
    expect(formOf(result).failure).toBeUndefined();
  });

  it("shows the plain conflict message when the checks find nothing", async () => {
    const { store, options } = setup();
    store.state.answer = "conflict";

    const result = await newPairPage(
      options(post(NEW, pairFields("Ana Díaz", "Beto Paz")))
    );

    expect(formOf(result).failure).toBe("conflict");
    expect(PAIR_FAILURES.conflict).not.toMatch(/constraint|D1|SQL/i);
  });

  it("says the tournament changed when it finished before the write", async () => {
    const { store, options } = setup();
    store.state.answer = "not-editable";

    const result = await newPairPage(
      options(post(NEW, pairFields("Ana Díaz", "Beto Paz")))
    );

    expect(result).toMatchObject({ kind: "render", status: 409 });
    expect(formOf(result).failure).toBe("changed");
  });

  it("keeps the form and answers 503 when the write fails, logging no details", async () => {
    const { store, options, logs } = setup();
    const request = options(post(NEW, pairFields("Ana Díaz", "Beto Paz")));
    // Reads work; only the write loses the connection.
    const failing = {
      ...request,
      pairs: {
        ...store.repository,
        create: async () => {
          throw new Error("D1_ERROR: network connection lost");
        },
      },
    };

    const result = await newPairPage(failing);

    expect(result).toMatchObject({ kind: "render", status: 503 });
    expect(formOf(result).failure).toBe("save");
    expect(logs.join()).not.toContain("network");
  });

  it("refuses an assigned operator a finished tournament with 403, reading no pairs", async () => {
    const { store, options } = setup(
      [],
      tournament({ status: "finished", operatorIds: [operator.user.id] })
    );

    await expect(
      newPairPage({ ...options(get(NEW)), panel: operator })
    ).resolves.toEqual({ kind: "forbidden" });
    expect(store.calls).toEqual([]);
  });

  it("answers 404 for an unknown tournament", async () => {
    const { options } = setup();

    await expect(
      newPairPage({ ...options(get(NEW)), slug: "otro" })
    ).resolves.toEqual({ kind: "not-found" });
  });
});

describe("editPairPage", () => {
  const EDIT = "/admin/torneos/t/parejas/1";

  it("fills the form with the pair, offering its own players back", async () => {
    const { options } = setup([
      storedPair(1, "ana-diaz", "beto-paz", { zone: "A" }),
      storedPair(2, "caro-sosa", "dani-gil"),
    ]);

    const view = formOf(await editPairPage(options(get(EDIT), "1")));

    expect(view.values).toEqual({
      categoryId: "tercera",
      player1: "Ana Díaz",
      player2: "Beto Paz",
      zone: "A",
    });
    expect(view.players).toEqual(["Ana Díaz", "Beto Paz", "Eva Ruiz"]);
    expect(view.categoryLocked).toBeUndefined();
  });

  it("changes the players of a pair used by a match", async () => {
    const { store, options } = setup([
      storedPair(1, "ana-diaz", "beto-paz", { usedByMatches: true }),
    ]);

    const result = await editPairPage(
      options(post(EDIT, pairFields("Ana Díaz", "Eva Ruiz")), "1")
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t/tercera?pareja=guardada",
    });
    expect(store.rows[0].player2.slug).toBe("eva-ruiz");
  });

  it("refuses to change the category of a pair used by a match", async () => {
    const { store, options } = setup([
      storedPair(1, "ana-diaz", "beto-paz", { usedByMatches: true }),
    ]);

    const form = formOf(await editPairPage(options(get(EDIT), "1")));
    const result = await editPairPage(
      options(
        post(
          EDIT,
          pairFields("Ana Díaz", "Beto Paz", { categoryId: "primera" })
        ),
        "1"
      )
    );

    expect(form.categoryLocked).toBe(PAIR_MESSAGES.categoryUsedByMatches);
    expect(result).toMatchObject({ kind: "render", status: 422 });
    expect(formOf(result).errors).toEqual([
      { field: "categoryId", message: PAIR_MESSAGES.categoryUsedByMatches },
    ]);
    expect(writes(store.calls)).toEqual([]);
  });

  it("changes the category of a pair no match uses", async () => {
    const { store, options } = setup([storedPair(1, "ana-diaz", "beto-paz")]);

    await editPairPage(
      options(
        post(
          EDIT,
          pairFields("Ana Díaz", "Beto Paz", { categoryId: "primera" })
        ),
        "1"
      )
    );

    expect(store.rows[0].categoryId).toBe("primera");
  });

  it.each(["9", "abc", "1.5", "", undefined])(
    "answers 404 for the pair %j",
    async pairId => {
      const { options } = setup([storedPair(1, "ana-diaz", "beto-paz")]);

      await expect(editPairPage(options(get(EDIT), pairId))).resolves.toEqual({
        kind: "not-found",
      });
    }
  );

  it.each(["GET", "POST"])(
    "refuses an assigned operator a pair of a finished tournament on %s with 403, reading no pairs",
    async method => {
      const { store, options } = setup(
        [storedPair(1, "ana-diaz", "beto-paz")],
        tournament({ status: "finished", operatorIds: [operator.user.id] })
      );
      const request =
        method === "POST"
          ? post(EDIT, pairFields("Ana Díaz", "Eva Ruiz"))
          : get(EDIT);

      await expect(
        editPairPage({ ...options(request, "1"), panel: operator })
      ).resolves.toEqual({ kind: "forbidden" });
      expect(store.calls).toEqual([]);
    }
  );

  it.each([
    [
      "the same two players as another pair in reverse order",
      pairFields("Dani Gil", "Caro Sosa"),
      { field: "player1", message: PAIR_MESSAGES.pairTaken("Tercera") },
    ],
    [
      "a player already in another pair of the category",
      pairFields("Ana Díaz", "Caro Sosa"),
      {
        field: "player2",
        message: PAIR_MESSAGES.playerTaken("Caro Sosa", "Tercera"),
      },
    ],
  ])(
    "refuses %s while editing, keeping what was typed, and writes nothing",
    async (_, fields, error) => {
      const { store, options } = setup([
        storedPair(1, "ana-diaz", "beto-paz"),
        storedPair(2, "caro-sosa", "dani-gil"),
      ]);

      const result = await editPairPage(options(post(EDIT, fields), "1"));

      expect(result).toMatchObject({ kind: "render", status: 422 });
      expect(formOf(result).errors).toEqual([error]);
      expect(formOf(result).values).toEqual(fields);
      expect(writes(store.calls)).toEqual([]);
    }
  );

  it("shows a store refusal as the same plain message, reading only the pairs again", async () => {
    const { store, options } = setup([storedPair(1, "ana-diaz", "beto-paz")]);
    // Someone paired Eva in Tercera between the check and the write.
    store.state.answer = "conflict";
    store.state.meanwhile = storedPair(9, "eva-ruiz", "caro-sosa");

    const result = await editPairPage(
      options(post(EDIT, pairFields("Ana Díaz", "Eva Ruiz")), "1")
    );

    expect(result).toMatchObject({ kind: "render", status: 409 });
    expect(formOf(result).errors).toEqual([
      {
        field: "player2",
        message: PAIR_MESSAGES.playerTaken("Eva Ruiz", "Tercera"),
      },
    ]);
    expect(formOf(result).failure).toBeUndefined();
    // One read of each for the page, then only the pairs again.
    expect(store.calls.filter(call => !/^update/.test(call))).toEqual([
      "list t",
      "players",
      "categories",
      "list t",
    ]);
  });

  it("shows the plain conflict message when the checks find nothing", async () => {
    const { store, options } = setup([storedPair(1, "ana-diaz", "beto-paz")]);
    store.state.answer = "conflict";

    const result = await editPairPage(
      options(post(EDIT, pairFields("Ana Díaz", "Eva Ruiz")), "1")
    );

    expect(result).toMatchObject({ kind: "render", status: 409 });
    expect(formOf(result).failure).toBe("conflict");
  });

  it("says the pair or tournament changed when the guarded write finds nothing", async () => {
    const { store, options } = setup([storedPair(1, "ana-diaz", "beto-paz")]);
    store.state.answer = "not-editable";

    const result = await editPairPage(
      options(post(EDIT, pairFields("Ana Díaz", "Eva Ruiz")), "1")
    );

    expect(result).toMatchObject({ kind: "render", status: 409 });
    expect(formOf(result).failure).toBe("changed");
  });

  it("keeps the form and answers 503 when the write fails, logging no details", async () => {
    const { store, options, logs } = setup([
      storedPair(1, "ana-diaz", "beto-paz"),
    ]);
    const fields = pairFields("Ana Díaz", "Eva Ruiz");
    const request = options(post(EDIT, fields), "1");

    const result = await editPairPage({
      ...request,
      pairs: {
        ...store.repository,
        update: async () => {
          throw new Error("D1_ERROR: network connection lost");
        },
      },
    });

    expect(result).toMatchObject({ kind: "render", status: 503 });
    expect(formOf(result).failure).toBe("save");
    expect(formOf(result).values).toEqual(fields);
    expect(logs.join()).not.toContain("network");
  });
});

describe("editPairPage: new players for a pair with results (owner, 2026-12-11)", () => {
  const EDIT = "/admin/torneos/t/parejas/1";
  const withResults = (resultCount: number) =>
    storedPair(1, "ana-diaz", "beto-paz", {
      usedByMatches: true,
      resultCount,
    });
  const newPlayers = pairFields("Ana Díaz", "Eva Ruiz");

  it("saves new players without asking when no match of the pair has a result", async () => {
    const { store, options } = setup([withResults(0)]);

    const result = await editPairPage(options(post(EDIT, newPlayers), "1"));

    expect(result).toMatchObject({ kind: "redirect" });
    expect(writes(store.calls)).toEqual(["update t 1 expecting 0"]);
  });

  it("warns with the result count and writes nothing, keeping what was typed", async () => {
    const { store, options } = setup([withResults(3)]);

    const result = await editPairPage(options(post(EDIT, newPlayers), "1"));

    expect(result).toMatchObject({ kind: "render", status: 409 });
    const view = formOf(result);
    expect(view.confirmResults).toEqual({
      count: 3,
      warning: resultsMoveWarning(3),
    });
    expect(view.values).toEqual(newPlayers);
    expect(view.errors).toEqual([]);
    expect(writes(store.calls)).toEqual([]);
  });

  it("writes once the user confirms that count", async () => {
    const { store, options } = setup([withResults(3)]);

    const result = await editPairPage(
      options(post(EDIT, { ...newPlayers, [CONFIRM_RESULTS_FIELD]: "3" }), "1")
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t/tercera?pareja=guardada",
    });
    expect(writes(store.calls)).toEqual(["update t 1 expecting 3"]);
    expect(store.rows[0].player2.slug).toBe("eva-ruiz");
  });

  it("warns again with the new count when a result was loaded after the warning", async () => {
    const { store, options } = setup([withResults(4)]);

    const result = await editPairPage(
      options(post(EDIT, { ...newPlayers, [CONFIRM_RESULTS_FIELD]: "3" }), "1")
    );

    expect(formOf(result).confirmResults?.count).toBe(4);
    expect(writes(store.calls)).toEqual([]);
  });

  it("warns again when a result lands between the check and the write", async () => {
    const { store, options } = setup([withResults(3)]);
    // The store holds 4 results by the time the guarded write runs.
    const confirmed = options(
      post(EDIT, { ...newPlayers, [CONFIRM_RESULTS_FIELD]: "3" }),
      "1"
    );
    const result = await editPairPage({
      ...confirmed,
      pairs: {
        ...store.repository,
        async update(pair) {
          store.rows[0].resultCount = 4;
          return store.repository.update(pair);
        },
      },
    });

    expect(formOf(result).confirmResults?.count).toBe(4);
    expect(store.rows[0].player2.slug).toBe("beto-paz");
  });

  it.each([
    ["only the zone", pairFields("Ana Díaz", "Beto Paz", { zone: "B" })],
    [
      "the same two players in the other order",
      pairFields("Beto Paz", "Ana Díaz"),
    ],
  ])("needs no confirmation to change %s", async (_, fields) => {
    const { store, options } = setup([withResults(3)]);

    const result = await editPairPage(options(post(EDIT, fields), "1"));

    expect(result).toMatchObject({ kind: "redirect" });
    expect(writes(store.calls)).toEqual(["update t 1"]);
  });
});

describe("the pair pages as an operator (issue 26)", () => {
  const EDIT_ONE = "/admin/torneos/t/parejas/1";
  const assignedIn = (status: TournamentAdminRecord["status"]) =>
    tournament({ status, operatorIds: ["u2"] });

  it.each([
    ["newPairPage", newPairPage],
    ["editPairPage", editPairPage],
  ] as const)(
    "%s is forbidden on GET and POST to an operator not assigned, reading only the tournament and writing nothing",
    async (_, handler) => {
      for (const request of [
        get(NEW),
        post(NEW, pairFields("Ana Díaz", "Beto Paz")),
      ]) {
        const { store, options, tournamentCalls } = setup(
          [storedPair(1, "caro-sosa", "dani-gil")],
          tournament({ operatorIds: ["otro"] })
        );

        const result = await handler({
          ...options(request, "1"),
          panel: operator,
        });

        expect(result).toEqual({ kind: "forbidden" });
        expect(store.calls).toEqual([]);
        expect(tournamentCalls).toEqual(["get t"]);
      }
    }
  );

  it("lets an assigned operator create a pair in a draft, written only while it is still a draft", async () => {
    const { store, options } = setup([], assignedIn("draft"));

    const result = await newPairPage({
      ...options(post(NEW, pairFields("Ana Díaz", "Beto Paz"))),
      panel: operator,
    });

    expect(result).toMatchObject({ kind: "redirect" });
    expect(writes(store.calls)).toEqual(["create t (only in draft)"]);
  });

  it("lets an assigned operator edit a pair in a draft", async () => {
    const { store, options } = setup(
      [storedPair(1, "caro-sosa", "dani-gil")],
      assignedIn("draft")
    );

    const result = await editPairPage({
      ...options(
        post(EDIT_ONE, pairFields("Caro Sosa", "Dani Gil", { zone: "B" })),
        "1"
      ),
      panel: operator,
    });

    expect(result).toMatchObject({ kind: "redirect" });
    expect(writes(store.calls)).toEqual(["update t 1 (only in draft)"]);
  });

  it.each([
    ["newPairPage", newPairPage, NEW],
    ["editPairPage", editPairPage, EDIT_ONE],
  ] as const)(
    "%s refuses an assigned operator in progress, with the reason, and writes nothing",
    async (_, handler, path) => {
      for (const request of [
        get(path),
        post(path, pairFields("Ana Díaz", "Beto Paz")),
      ]) {
        const { store, options } = setup(
          [storedPair(1, "caro-sosa", "dani-gil")],
          assignedIn("in_progress")
        );

        const result = await handler({
          ...options(request, "1"),
          panel: operator,
        });

        expect(result).toMatchObject({
          kind: "render",
          status: 409,
          view: { refused: PERMISSION_REASONS.pairsInProgress },
        });
        expect(store.calls).toEqual([]);
      }
    }
  );

  it("lets an in-flight write land when the admin removes the operator meanwhile, and refuses their next request (the accepted race)", async () => {
    const record = assignedIn("draft");
    const { store, options } = setup([], record);
    const create = store.repository.create;
    // The admin's "Quitar" lands between this request's check and its write:
    // single statements, no transaction holds the assignment (spec, issue 26).
    store.repository.create = async pair => {
      record.operatorIds = [];
      return create(pair);
    };

    const inFlight = await newPairPage({
      ...options(post(NEW, pairFields("Ana Díaz", "Beto Paz"))),
      panel: operator,
    });
    expect(inFlight).toMatchObject({ kind: "redirect" });
    expect(writes(store.calls)).toEqual(["create t (only in draft)"]);

    const next = await newPairPage({
      ...options(post(NEW, pairFields("Caro Sosa", "Dani Gil"))),
      panel: operator,
    });
    expect(next).toEqual({ kind: "forbidden" });
    expect(writes(store.calls)).toEqual(["create t (only in draft)"]);
  });

  it("still lets the admin edit a pair in progress, as the exception", async () => {
    const { store, options } = setup(
      [storedPair(1, "caro-sosa", "dani-gil")],
      tournament({ status: "in_progress" })
    );

    const result = await editPairPage(
      options(
        post(EDIT_ONE, pairFields("Caro Sosa", "Dani Gil", { zone: "B" })),
        "1"
      )
    );

    expect(result).toMatchObject({ kind: "redirect" });
    expect(writes(store.calls)).toEqual(["update t 1"]);
  });

  it("offers the player selector without any way to create a player", async () => {
    const { options } = setup([], assignedIn("draft"));

    const result = await newPairPage({
      ...options(get(`${NEW}?categoria=tercera`)),
      panel: operator,
    });

    const form = formOf(result);
    expect(JSON.stringify(form)).not.toContain("/admin/jugadores");
    // The form itself (not renderable here): the copy says who to ask, and
    // nothing links to creating a player.
    const [source] = Object.values(
      import.meta.glob<string>(
        "../../components/admin/tournaments/PairForm.astro",
        { query: "?raw", import: "default", eager: true }
      )
    );
    expect(source).toContain("{PLAYER_NOT_LISTED}");
    expect(PLAYER_NOT_LISTED).toBe(
      "¿No está? Pedile al administrador que lo cargue"
    );
    expect(source).not.toMatch(/jugadores\/nuevo|PLAYERS_PATH|NEW_PLAYER/);
  });
});
