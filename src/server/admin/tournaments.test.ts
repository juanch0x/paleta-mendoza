import { describe, expect, it } from "vitest";

import { SCORING_MESSAGES } from "../../domain/tournament-scoring";
import { TOURNAMENT_MESSAGES } from "../../domain/tournament-validation";
import type {
  Club,
  TournamentAdminRecord,
  TournamentAdminRepository,
} from "../../data/repositories/types";
import { fakeMatches } from "../../tests/fake-matches";
import { fakePairs } from "../../tests/fake-pairs";
import { PERMISSION_REASONS } from "../access/permissions";
import {
  editTournamentDetailsPage,
  editTournamentScoringPage,
  newTournamentPage,
  tournamentListPage,
  TOURNAMENT_FAILURES,
  tournamentPage,
  type Panel,
  type TournamentPageOptions,
} from "./tournaments";

const ORIGIN = "https://paleta.example.com";

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};
const operator: Panel = {
  role: "operator",
  user: {
    id: "u2",
    name: "Operador",
    email: "operador@example.com",
    role: "user",
  },
};

const CLUBS: Club[] = [
  { id: "villa-emilia", name: "Villa Emilia", logoPath: "/v.png" },
  { id: "regatas", name: "Regatas", logoPath: "/r.png" },
];

const record = (
  slug: string,
  overrides: Partial<TournamentAdminRecord> = {}
): TournamentAdminRecord => ({
  slug,
  name: `Torneo ${slug}`,
  clubId: "regatas",
  clubName: "Regatas",
  status: "draft",
  scoring: { bestOf: 3, targets: [12, 12, 7] },
  hasResults: false,
  ...overrides,
});

/** An in-memory tournaments table that records writes and can fail. */
function fakeTournaments(initial: TournamentAdminRecord[]) {
  const rows = new Map(initial.map(row => [row.slug, { ...row }]));
  const calls: string[] = [];
  const state = { fails: false };
  const guard = (call: string) => {
    calls.push(call);
    if (state.fails) throw new Error("D1_ERROR: network connection lost");
  };
  const repository: TournamentAdminRepository = {
    async list() {
      guard("list");
      return [...rows.values()].reverse().map(row => ({
        slug: row.slug,
        name: row.name,
        clubId: row.clubId,
        clubName: row.clubName,
        status: row.status,
      }));
    },
    async slugs() {
      guard("slugs");
      return [...rows.keys()];
    },
    async get(slug) {
      guard(`get ${slug}`);
      return rows.get(slug);
    },
    async create(tournament) {
      guard(`create ${tournament.slug}`);
      if (rows.has(tournament.slug)) return "duplicate";
      rows.set(tournament.slug, {
        ...tournament,
        clubName: CLUBS.find(c => c.id === tournament.clubId)!.name,
        status: "draft",
        hasResults: false,
      });
      return "created";
    },
    async updateDetails(tournament) {
      guard(`updateDetails ${tournament.slug}`);
      const row = rows.get(tournament.slug);
      if (!row || row.status === "finished") return "not-editable";
      rows.set(tournament.slug, { ...row, ...tournament });
      return "updated";
    },
    async updateScoring(tournament) {
      guard(`updateScoring ${tournament.slug}`);
      const row = rows.get(tournament.slug);
      if (!row || row.status !== "draft" || row.hasResults)
        return "not-editable";
      rows.set(tournament.slug, { ...row, scoring: tournament.scoring });
      return "updated";
    },
  };
  return { repository, rows, calls, state };
}

const writesIn = (calls: string[]) =>
  calls.filter(call => /^(create|update)/.test(call));

const post = (path: string, fields: Record<string, string>) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    body: new URLSearchParams(fields),
  });
const get = (path: string) => new Request(`${ORIGIN}${path}`);

const logs: string[] = [];
const log = (message: string) => logs.push(message);

function setup(initial: TournamentAdminRecord[] = []) {
  const db = fakeTournaments(initial);
  const pairs = fakePairs();
  const matches = fakeMatches();
  const clubCalls: string[] = [];
  const options = (
    overrides: Partial<TournamentPageOptions> & { request: Request }
  ): TournamentPageOptions => ({
    panel: admin,
    tournaments: db.repository,
    clubs: {
      async list() {
        clubCalls.push("list");
        return CLUBS;
      },
    },
    pairs: pairs.repository,
    matches: matches.repository,
    log,
    ...overrides,
  });
  return { db, options, clubCalls, pairs, matches };
}

const federationFields = {
  bestOf: "3",
  target1: "12",
  target2: "12",
  target3: "7",
  target4: "",
  target5: "",
};

describe("tournamentListPage", () => {
  it("lists every tournament with its status in plain words, the one in progress and drafts first", async () => {
    const { options } = setup([
      record("viejo", { status: "finished" }),
      record("en-juego", { status: "in_progress" }),
      record("borrador"),
    ]);

    const result = await tournamentListPage(
      options({ request: get("/admin/torneos") })
    );

    expect(result).toMatchObject({ kind: "render", status: 200 });
    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the list");
    expect(result.view.tournaments.map(t => [t.slug, t.statusLabel])).toEqual([
      ["en-juego", "En curso"],
      ["borrador", "Borrador"],
      ["viejo", "Terminado"],
    ]);
    expect(result.view.canCreate).toBe(true);
  });

  it("answers 503 with a way to retry when the list cannot be read", async () => {
    const { db, options } = setup();
    db.state.fails = true;

    await expect(
      tournamentListPage(options({ request: get("/admin/torneos") }))
    ).resolves.toEqual({
      kind: "render",
      status: 503,
      view: { failure: "load" },
    });
  });
});

describe("newTournamentPage", () => {
  it("creates a draft with the federation scoring and goes to its screen", async () => {
    const { db, options } = setup();

    const result = await newTournamentPage(
      options({
        request: post("/admin/torneos/nuevo", {
          name: " Apertura · Regatas 2027 ",
          clubId: "regatas",
          ...federationFields,
        }),
      })
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/apertura-regatas-2027?creado=1",
    });
    expect(db.rows.get("apertura-regatas-2027")).toMatchObject({
      name: "Apertura · Regatas 2027",
      clubId: "regatas",
      status: "draft",
      scoring: { bestOf: 3, targets: [12, 12, 7] },
    });
  });

  it("offers the federation scoring and the clubs by name on GET", async () => {
    const { db, options } = setup();

    const result = await newTournamentPage(
      options({ request: get("/admin/torneos/nuevo") })
    );

    expect(result).toEqual({
      kind: "render",
      status: 200,
      view: {
        values: {
          name: "",
          clubId: "",
          bestOf: "3",
          targets: ["12", "12", "7", "", ""],
        },
        errors: [],
        clubs: [
          { value: "regatas", label: "Regatas" },
          { value: "villa-emilia", label: "Villa Emilia" },
        ],
      },
    });
    expect(writesIn(db.calls)).toEqual([]);
  });

  it("creates a draft with a changed scoring", async () => {
    const { db, options } = setup();

    await newTournamentPage(
      options({
        request: post("/admin/torneos/nuevo", {
          name: "Relámpago",
          clubId: "villa-emilia",
          bestOf: "1",
          target1: "15",
        }),
      })
    );

    expect(db.rows.get("relampago")?.scoring).toEqual({
      bestOf: 1,
      targets: [15],
    });
  });

  it("refuses a name whose slug exists, keeping what was typed", async () => {
    const { db, options } = setup([record("clausura-2026")]);
    const fields = {
      name: "Clausura 2026",
      clubId: "regatas",
      ...federationFields,
    };

    const result = await newTournamentPage(
      options({ request: post("/admin/torneos/nuevo", fields) })
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        values: {
          name: "Clausura 2026",
          clubId: "regatas",
          bestOf: "3",
          targets: ["12", "12", "7", "", ""],
        },
        errors: [{ field: "name", message: TOURNAMENT_MESSAGES.nameTaken }],
      },
    });
    expect(writesIn(db.calls)).toEqual([]);
  });

  it("refuses an empty name and an unknown club next to their fields", async () => {
    const { db, options } = setup();

    const result = await newTournamentPage(
      options({
        request: post("/admin/torneos/nuevo", {
          name: "  ",
          clubId: "no-existe",
          ...federationFields,
        }),
      })
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        values: { name: "  ", clubId: "no-existe" },
        errors: [
          { field: "name", message: TOURNAMENT_MESSAGES.nameRequired },
          { field: "clubId", message: TOURNAMENT_MESSAGES.clubUnknown },
        ],
      },
    });
    expect(writesIn(db.calls)).toEqual([]);
  });

  it("refuses a scoring whose target count differs from best of", async () => {
    const { db, options } = setup();

    const result = await newTournamentPage(
      options({
        request: post("/admin/torneos/nuevo", {
          name: "Apertura",
          clubId: "regatas",
          bestOf: "3",
          target1: "12",
          target2: "12",
        }),
      })
    );

    expect(result).toMatchObject({
      status: 422,
      view: {
        errors: [
          { field: "targets", message: SCORING_MESSAGES.targetCount(3, 2) },
        ],
      },
    });
    expect(writesIn(db.calls)).toEqual([]);
  });

  it("refuses a slug taken by a save that raced ours", async () => {
    const { db, options } = setup();
    const { create } = db.repository;
    db.repository.create = async tournament => {
      await create(tournament);
      return "duplicate";
    };

    const result = await newTournamentPage(
      options({
        request: post("/admin/torneos/nuevo", {
          name: "Apertura",
          clubId: "regatas",
          ...federationFields,
        }),
      })
    );

    expect(result).toMatchObject({
      status: 422,
      view: {
        errors: [{ field: "name", message: TOURNAMENT_MESSAGES.nameTaken }],
      },
    });
  });

  it("keeps the form when the save fails, and logs no data", async () => {
    const { db, options } = setup();
    db.state.fails = true;
    logs.length = 0;

    const result = await newTournamentPage(
      options({
        request: post("/admin/torneos/nuevo", {
          name: "Apertura",
          clubId: "regatas",
          ...federationFields,
        }),
      })
    );

    expect(result).toMatchObject({
      status: 503,
      view: { values: { name: "Apertura" }, failure: "save" },
    });
    expect(logs).toEqual([
      "Tournaments admin: create (reading slugs) failed (Error).",
    ]);
  });
});

describe("tournamentPage", () => {
  it("shows a draft with its badge, address and both rows editable", async () => {
    const { options } = setup([record("borrador")]);

    const result = await tournamentPage(
      options({
        request: get("/admin/torneos/borrador?creado=1"),
        slug: "borrador",
      })
    );

    expect(result).toMatchObject({ kind: "render", status: 200 });
    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the screen");
    expect(result.view.notice).toBe("created");
    expect(result.view.screen).toEqual({
      name: "Torneo borrador",
      status: "draft",
      statusLabel: "Borrador",
      publicPath: "/torneos/borrador/",
      draft: true,
      rows: [
        {
          label: "Club",
          value: "Regatas",
          editName: "nombre y club",
          edit: { kind: "link", href: "/admin/torneos/borrador/editar" },
        },
        {
          label: "Puntuación",
          value: "Mejor de 3",
          detail: "12 · 12 · 7",
          editName: "puntuación",
          edit: { kind: "link", href: "/admin/torneos/borrador/puntuacion" },
        },
      ],
    });
    expect(
      result.view.categories.map(c => [c.name, c.countLabel, c.href])
    ).toEqual([
      ["Primera", "sin parejas", "/admin/torneos/borrador/primera"],
      ["Segunda", "sin parejas", "/admin/torneos/borrador/segunda"],
      ["Tercera", "sin parejas", "/admin/torneos/borrador/tercera"],
      ["Cuarta", "sin parejas", "/admin/torneos/borrador/cuarta"],
    ]);
  });

  it.each([
    [{ status: "in_progress" }, PERMISSION_REASONS.scoringNotDraft],
    [{ hasResults: true }, PERMISSION_REASONS.scoringHasResults],
  ] as const)(
    "disables only the scoring row, with its reason under it (%o)",
    async (overrides, reason) => {
      const { options } = setup([record("t", overrides)]);

      const result = await tournamentPage(
        options({ request: get("/admin/torneos/t"), slug: "t" })
      );

      if (result.kind !== "render" || "failure" in result.view)
        throw new Error("expected the screen");
      expect(result.view.screen.lockNotice).toBeUndefined();
      expect(result.view.screen.rows.map(row => row.edit)).toEqual([
        { kind: "link", href: "/admin/torneos/t/editar" },
        { kind: "disabled", reason },
      ]);
    }
  );

  it("shows a finished tournament with one notice at the top and no Editar", async () => {
    const { options } = setup([record("viejo", { status: "finished" })]);

    const result = await tournamentPage(
      options({ request: get("/admin/torneos/viejo"), slug: "viejo" })
    );

    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the screen");
    expect(result.view.screen).toMatchObject({
      statusLabel: "Terminado",
      draft: false,
      lockNotice: "Este torneo terminó. Por ahora no se puede editar.",
    });
    expect(result.view.screen.rows.map(row => row.edit)).toEqual([
      { kind: "none" },
      { kind: "none" },
    ]);
    // The categories stay visible: their pages show the pairs, read only.
    expect(result.view.categories).toHaveLength(4);
  });

  it("says when the stored scoring cannot be read", async () => {
    const { options } = setup([record("t", { scoring: undefined })]);

    const result = await tournamentPage(
      options({ request: get("/admin/torneos/t"), slug: "t" })
    );

    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the screen");
    expect(result.view.screen.rows[1]).toMatchObject({
      value: TOURNAMENT_FAILURES.scoringUnreadable,
    });
    expect(result.view.screen.rows[1]).not.toHaveProperty("detail");
  });

  it("answers 404 for an unknown slug", async () => {
    const { options } = setup();

    await expect(
      tournamentPage(options({ request: get("/admin/torneos/x"), slug: "x" }))
    ).resolves.toEqual({ kind: "not-found" });
  });
});

describe("editTournamentDetailsPage", () => {
  it("refuses renaming to a name whose slug another tournament has, writing nothing", async () => {
    const { db, options } = setup([
      record("apertura-2027"),
      record("clausura-2026"),
    ]);

    const result = await editTournamentDetailsPage(
      options({
        request: post("/admin/torneos/clausura-2026/editar", {
          name: "Apertura 2027",
          clubId: "regatas",
        }),
        slug: "clausura-2026",
      })
    );

    expect(result).toMatchObject({
      status: 422,
      view: {
        values: { name: "Apertura 2027" },
        errors: [{ field: "name", message: TOURNAMENT_MESSAGES.nameTaken }],
      },
    });
    expect(writesIn(db.calls)).toEqual([]);
  });

  it("keeps a name whose slug is the tournament's own", async () => {
    const { db, options } = setup([record("clausura-2026")]);

    await expect(
      editTournamentDetailsPage(
        options({
          request: post("/admin/torneos/clausura-2026/editar", {
            name: "CLAUSURA 2026",
            clubId: "regatas",
          }),
          slug: "clausura-2026",
        })
      )
    ).resolves.toMatchObject({ kind: "redirect" });
    expect(db.rows.get("clausura-2026")?.name).toBe("CLAUSURA 2026");
  });

  it("saves the name and club and keeps the slug", async () => {
    const { db, options } = setup([record("clausura-2026")]);

    const result = await editTournamentDetailsPage(
      options({
        request: post("/admin/torneos/clausura-2026/editar", {
          name: "Gran Clausura",
          clubId: "villa-emilia",
          slug: "otro-slug",
        }),
        slug: "clausura-2026",
      })
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/clausura-2026?guardado=1",
    });
    expect(db.rows.get("clausura-2026")).toMatchObject({
      slug: "clausura-2026",
      name: "Gran Clausura",
      clubId: "villa-emilia",
    });
    expect(db.rows.has("otro-slug")).toBe(false);
    expect(db.rows.has("gran-clausura")).toBe(false);
  });

  it("refuses an empty name and an unknown club, keeping what was typed", async () => {
    const { db, options } = setup([record("t")]);

    const result = await editTournamentDetailsPage(
      options({
        request: post("/admin/torneos/t/editar", { name: "", clubId: "x" }),
        slug: "t",
      })
    );

    expect(result).toMatchObject({
      status: 422,
      view: {
        values: { name: "", clubId: "x" },
        errors: [
          { field: "name", message: TOURNAMENT_MESSAGES.nameRequired },
          { field: "clubId", message: TOURNAMENT_MESSAGES.clubUnknown },
        ],
      },
    });
    expect(writesIn(db.calls)).toEqual([]);
  });

  it.each(["GET", "POST"])(
    "refuses a finished tournament on %s with the reason, writing nothing",
    async method => {
      const { db, options } = setup([record("viejo", { status: "finished" })]);

      const result = await editTournamentDetailsPage(
        options({
          request:
            method === "POST"
              ? post("/admin/torneos/viejo/editar", {
                  name: "Otro",
                  clubId: "regatas",
                })
              : get("/admin/torneos/viejo/editar"),
          slug: "viejo",
        })
      );

      expect(result).toMatchObject({
        kind: "render",
        status: 409,
        view: { refused: PERMISSION_REASONS.finished },
      });
      expect(writesIn(db.calls)).toEqual([]);
    }
  );

  it("says the tournament changed when the guarded write refuses it", async () => {
    const { db, options } = setup([record("t")]);
    db.repository.updateDetails = async () => "not-editable";

    const result = await editTournamentDetailsPage(
      options({
        request: post("/admin/torneos/t/editar", {
          name: "Otro",
          clubId: "regatas",
        }),
        slug: "t",
      })
    );

    expect(result).toMatchObject({
      status: 409,
      view: { failure: "changed", values: { name: "Otro" } },
    });
  });
});

describe("editTournamentScoringPage", () => {
  it("saves a scoring of a draft without results", async () => {
    const { db, options } = setup([record("t")]);

    const result = await editTournamentScoringPage(
      options({
        request: post("/admin/torneos/t/puntuacion", {
          bestOf: "5",
          target1: "10",
          target2: "10",
          target3: "10",
          target4: "10",
          target5: "6",
        }),
        slug: "t",
      })
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t?puntuacion=1",
    });
    expect(db.rows.get("t")?.scoring).toEqual({
      bestOf: 5,
      targets: [10, 10, 10, 10, 6],
    });
  });

  it.each([
    [
      "a zero target",
      { bestOf: "3", target1: "12", target2: "0", target3: "7" },
      SCORING_MESSAGES.targetInvalid(2),
    ],
    [
      "too few targets",
      { bestOf: "3", target1: "12", target2: "12" },
      SCORING_MESSAGES.targetCount(3, 2),
    ],
  ])("refuses %s, writing nothing", async (_, fields, message) => {
    const { db, options } = setup([record("t")]);

    const result = await editTournamentScoringPage(
      options({
        request: post("/admin/torneos/t/puntuacion", fields),
        slug: "t",
      })
    );

    expect(result).toMatchObject({
      status: 422,
      view: { errors: [{ field: "targets", message }] },
    });
    expect(writesIn(db.calls)).toEqual([]);
  });

  it.each([
    [
      "in progress",
      { status: "in_progress" },
      PERMISSION_REASONS.scoringNotDraft,
    ],
    ["finished", { status: "finished" }, PERMISSION_REASONS.finished],
    [
      "a draft with results",
      { hasResults: true },
      PERMISSION_REASONS.scoringHasResults,
    ],
  ] as const)(
    "refuses a direct POST for a tournament %s, writing nothing",
    async (_, overrides, reason) => {
      const { db, options } = setup([record("t", overrides)]);

      const result = await editTournamentScoringPage(
        options({
          request: post("/admin/torneos/t/puntuacion", federationFields),
          slug: "t",
        })
      );

      expect(result).toMatchObject({
        kind: "render",
        status: 409,
        view: { refused: reason },
      });
      expect(writesIn(db.calls)).toEqual([]);
    }
  );
});

describe("every tournament page as an operator (until issue 26)", () => {
  const handlers = {
    tournamentListPage,
    newTournamentPage,
    tournamentPage,
    editTournamentDetailsPage,
    editTournamentScoringPage,
  };

  describe.each(Object.entries(handlers))("%s", (_, handler) => {
    it.each(["GET", "POST"])(
      "is forbidden on %s before anything is read or written",
      async method => {
        const { db, options, clubCalls, pairs } = setup([record("t")]);

        const result = await handler(
          options({
            panel: operator,
            request:
              method === "POST"
                ? post("/admin/torneos/t", { name: "x", clubId: "regatas" })
                : get("/admin/torneos/t"),
            slug: "t",
          })
        );

        expect(result).toEqual({ kind: "forbidden" });
        expect(db.calls).toEqual([]);
        expect(clubCalls).toEqual([]);
        expect(pairs.calls).toEqual([]);
      }
    );

    it("is forbidden without a signed-in panel user", async () => {
      const { db, options } = setup([record("t")]);

      await expect(
        handler(
          options({
            panel: undefined,
            request: get("/admin/torneos"),
            slug: "t",
          })
        )
      ).resolves.toEqual({ kind: "forbidden" });
      expect(db.calls).toEqual([]);
    });
  });
});
