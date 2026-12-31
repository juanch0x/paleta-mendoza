import { describe, expect, it } from "vitest";

import { SCORING_MESSAGES } from "../../domain/tournament-scoring";
import { TOURNAMENT_MESSAGES } from "../../domain/tournament-validation";
import type {
  Club,
  MatchAdminEntry,
  PairAdminEntry,
  TournamentAdminRecord,
} from "../../data/repositories/types";
import { fakeMatches, storedMatch } from "../../tests/fake-matches";
import { fakePairs, storedPair } from "../../tests/fake-pairs";
import {
  fakeTournaments,
  tournamentRecord,
  tournamentWrites,
} from "../../tests/fake-tournaments";
import { PERMISSION_REASONS } from "../access/permissions";
import {
  editTournamentDetailsPage,
  editTournamentScoringPage,
  newTournamentPage,
  RESULTS_CONFIRM_FIELDS,
  RESULTS_WARNING,
  tournamentListPage,
  TOURNAMENT_FAILURES,
  tournamentPage,
  type Panel,
  type TournamentPageOptions,
} from "./tournaments";
import type { LifecycleButton } from "./tournament-lifecycle";
import { tournamentSettingsPage } from "./tournament-settings";
import {
  OPERATOR_NOTICES,
  tournamentOperatorsPage,
} from "./tournament-operators";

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

const record = tournamentRecord;
const writesIn = tournamentWrites;

const post = (path: string, fields: Record<string, string>) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    body: new URLSearchParams(fields),
  });
const get = (path: string) => new Request(`${ORIGIN}${path}`);

const logs: string[] = [];
const log = (message: string) => logs.push(message);

function setup(
  initial: TournamentAdminRecord[] = [],
  fixture: { pairs?: PairAdminEntry[]; matches?: MatchAdminEntry[] } = {}
) {
  const db = fakeTournaments(
    initial,
    clubId => CLUBS.find(club => club.id === clubId)!.name
  );
  const pairs = fakePairs(fixture.pairs);
  const matches = fakeMatches(fixture.matches);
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

/** The configuration screen of `slug`, as `panel` (the admin) opens it. */
async function settingsOf(
  options: (
    o: Partial<TournamentPageOptions> & { request: Request }
  ) => TournamentPageOptions,
  slug: string,
  panel: Panel = admin
) {
  const result = await tournamentSettingsPage(
    options({
      panel,
      request: get(`/admin/torneos/${slug}/configuracion`),
      slug,
    })
  );
  if (result.kind !== "render" || "failure" in result.view)
    throw new Error("expected the configuration screen");
  return result.view;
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
  it("shows a draft with its badge, address and Configurar, and no configuration rows", async () => {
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
    });
    expect(result.view.settingsHref).toBe(
      "/admin/torneos/borrador/configuracion"
    );
    expect(Object.keys(result.view).sort()).toEqual([
      "categories",
      "forward",
      "matches",
      "notice",
      "screen",
      "settingsHref",
      "tournament",
    ]);
    expect(
      result.view.categories.map(c => [c.name, c.countLabel, c.href])
    ).toEqual([
      ["Primera", "sin parejas", "/admin/torneos/borrador/primera"],
      ["Segunda", "sin parejas", "/admin/torneos/borrador/segunda"],
      ["Tercera", "sin parejas", "/admin/torneos/borrador/tercera"],
      ["Cuarta", "sin parejas", "/admin/torneos/borrador/cuarta"],
    ]);
  });

  it("shows the admin a draft's configuration with both rows editable", async () => {
    const { options } = setup([record("borrador")]);

    expect((await settingsOf(options, "borrador")).rows).toEqual([
      {
        label: "Nombre y club",
        value: "Torneo borrador",
        detail: "Regatas",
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
    ]);
  });

  it("keeps the scoring row editable in a draft with results (its page warns)", async () => {
    const { options } = setup([record("t", { hasResults: true })]);

    expect((await settingsOf(options, "t")).rows[1].edit).toEqual({
      kind: "link",
      href: "/admin/torneos/t/puntuacion",
    });
  });

  it.each([
    [{ status: "in_progress" }, PERMISSION_REASONS.scoringNotDraft],
  ] as const)(
    "disables only the scoring row, with its reason under it (%o)",
    async (overrides, reason) => {
      const { options } = setup([record("t", overrides)]);

      const view = await settingsOf(options, "t");

      expect(view.lockNotice).toBeUndefined();
      expect(view.rows.map(row => row.edit)).toEqual([
        { kind: "link", href: "/admin/torneos/t/editar" },
        { kind: "disabled", reason },
      ]);
    }
  );

  it("shows the admin a finished tournament with its note at the top, and its settings locked (issue 30)", async () => {
    const { options } = setup([record("viejo", { status: "finished" })]);

    const result = await tournamentPage(
      options({ request: get("/admin/torneos/viejo"), slug: "viejo" })
    );

    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the screen");
    expect(result.view.screen).toMatchObject({
      statusLabel: "Terminado",
      draft: false,
      finishedNote:
        "Podés corregir parejas, partidos y resultados. Antes de guardar, cada cambio se revisa de nuevo: si deja un partido sin resultado o una categoría sin final, no se guarda.",
    });
    expect(result.view.screen.lockNotice).toBeUndefined();
    // The categories lead to their pairs, to correct them.
    expect(result.view.categories).toHaveLength(4);
    // The configuration stays open, read only: its own lock, no Editar.
    // The scoring never changes once finished: it would wipe the results.
    const settings = await settingsOf(options, "viejo");
    expect(settings.lockNotice).toBe(
      "Este torneo terminó: el nombre, el club, la puntuación y los operadores ya no se cambian."
    );
    expect(settings.rows.map(row => row.edit)).toEqual([
      { kind: "none" },
      { kind: "none" },
    ]);
    expect(settings.quiet).toEqual([]);
  });

  it("says when the stored scoring cannot be read", async () => {
    const { options } = setup([record("t", { scoring: undefined })]);

    const { rows } = await settingsOf(options, "t");

    expect(rows[1]).toMatchObject({
      value: TOURNAMENT_FAILURES.scoringUnreadable,
    });
    expect(rows[1]).not.toHaveProperty("detail");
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
        view: { refused: PERMISSION_REASONS.finishedSettings },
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
    ["finished", { status: "finished" }, PERMISSION_REASONS.finishedSettings],
    [
      "finished with results",
      { status: "finished", hasResults: true },
      PERMISSION_REASONS.finishedSettings,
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

describe("editTournamentScoringPage in a draft with results (issue 25)", () => {
  const withResults = () =>
    setup([record("t", { hasResults: true })], {
      matches: [
        storedMatch(1, {
          sets: [
            [12, 3],
            [12, 4],
          ],
        }),
        storedMatch(2, {
          sets: [
            [12, 5],
            [12, 6],
          ],
        }),
        storedMatch(3),
      ],
    });
  const changedScoring = {
    bestOf: "1",
    target1: "21",
    target2: "",
    target3: "",
    target4: "",
    target5: "",
  };

  it("warns on GET with the count of results a change deletes", async () => {
    const { options } = withResults();

    const result = await editTournamentScoringPage(
      options({ request: get("/admin/torneos/t/puntuacion"), slug: "t" })
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 200,
      view: { results: { count: 2 } },
    });
    expect(RESULTS_WARNING.title(2)).toBe(
      "Cambiar la puntuación borra los 2 resultados cargados de este torneo. No se puede deshacer."
    );
  });

  it("shows no warning in a draft without results", async () => {
    const { options, matches } = setup([record("t")]);

    const result = await editTournamentScoringPage(
      options({ request: get("/admin/torneos/t/puntuacion"), slug: "t" })
    );

    expect(result).toMatchObject({ kind: "render", status: 200 });
    if (result.kind !== "render") throw new Error("expected the form");
    expect(result.view).not.toHaveProperty("results");
    // No count is read for a tournament without results.
    expect(matches.calls).toEqual([]);
  });

  it("refuses a direct POST without the confirmation, writing nothing", async () => {
    const { db, options } = withResults();

    const result = await editTournamentScoringPage(
      options({
        request: post("/admin/torneos/t/puntuacion", changedScoring),
        slug: "t",
      })
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 409,
      view: {
        results: { count: 2, problem: "missing" },
        values: { bestOf: "1" },
      },
    });
    expect(writesIn(db.calls)).toEqual([]);
  });

  it("refuses a confirmation for another count, writing nothing", async () => {
    const { db, options } = withResults();

    const result = await editTournamentScoringPage(
      options({
        request: post("/admin/torneos/t/puntuacion", {
          ...changedScoring,
          [RESULTS_CONFIRM_FIELDS.confirm]: "si",
          [RESULTS_CONFIRM_FIELDS.count]: "1",
        }),
        slug: "t",
      })
    );

    expect(result).toMatchObject({
      status: 409,
      view: { results: { count: 2, problem: "changed" } },
    });
    expect(writesIn(db.calls)).toEqual([]);
  });

  it("saves the scoring and deletes the results once confirmed", async () => {
    const { db, options } = withResults();

    const result = await editTournamentScoringPage(
      options({
        request: post("/admin/torneos/t/puntuacion", {
          ...changedScoring,
          [RESULTS_CONFIRM_FIELDS.confirm]: "si",
          [RESULTS_CONFIRM_FIELDS.count]: "2",
        }),
        slug: "t",
      })
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t?resultados-borrados=1",
    });
    expect(writesIn(db.calls)).toEqual(["updateScoring t (2 results, by u1)"]);
    expect(db.rows.get("t")).toMatchObject({
      scoring: { bestOf: 1, targets: [21] },
      hasResults: false,
    });
  });

  it("logs who deleted how many results of which tournament", async () => {
    const { options } = withResults();
    logs.length = 0;

    await editTournamentScoringPage(
      options({
        request: post("/admin/torneos/t/puntuacion", {
          ...changedScoring,
          [RESULTS_CONFIRM_FIELDS.confirm]: "si",
          [RESULTS_CONFIRM_FIELDS.count]: "2",
        }),
        slug: "t",
      })
    );

    expect(logs).toEqual([
      "Tournaments admin: scoring-cleared slug=t deleted=2 user=u1",
    ]);
  });

  it("says only that the scoring was saved when the confirmed results were already gone (expected 2, actual 0)", async () => {
    const { db, options } = withResults();
    db.repository.updateScoring = async () => ({ deleted: 0 });
    logs.length = 0;

    const result = await editTournamentScoringPage(
      options({
        request: post("/admin/torneos/t/puntuacion", {
          ...changedScoring,
          [RESULTS_CONFIRM_FIELDS.confirm]: "si",
          [RESULTS_CONFIRM_FIELDS.count]: "2",
        }),
        slug: "t",
      })
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t?puntuacion=1",
    });
    expect(logs).toEqual([]);
  });

  it("keeps the form when the write fails, logging the slug and the error kind", async () => {
    const { db, options } = withResults();
    db.repository.updateScoring = async () => {
      throw new Error("D1_ERROR: network connection lost");
    };
    logs.length = 0;

    const result = await editTournamentScoringPage(
      options({
        request: post("/admin/torneos/t/puntuacion", {
          ...changedScoring,
          [RESULTS_CONFIRM_FIELDS.confirm]: "si",
          [RESULTS_CONFIRM_FIELDS.count]: "2",
        }),
        slug: "t",
      })
    );

    expect(result).toMatchObject({ status: 503, view: { failure: "save" } });
    expect(logs).toEqual([
      "Tournaments admin: scoring (write) of t failed (Error, D1_ERROR).",
    ]);
  });

  it("writes nothing, and deletes nothing, when the scoring is the same", async () => {
    const { db, options } = withResults();

    const result = await editTournamentScoringPage(
      options({
        request: post("/admin/torneos/t/puntuacion", federationFields),
        slug: "t",
      })
    );

    expect(result).toEqual({
      kind: "redirect",
      location: "/admin/torneos/t?puntuacion=1",
    });
    expect(writesIn(db.calls)).toEqual([]);
  });

  it("warns again with the new count when results changed before the write", async () => {
    const { db, options, matches } = withResults();
    db.state.answer = "not-editable";
    // A third result lands between the check and the write.
    db.state.meanwhile = () => {
      matches.rows[2].sets = [
        [12, 1],
        [12, 2],
      ];
    };

    const result = await editTournamentScoringPage(
      options({
        request: post("/admin/torneos/t/puntuacion", {
          ...changedScoring,
          [RESULTS_CONFIRM_FIELDS.confirm]: "si",
          [RESULTS_CONFIRM_FIELDS.count]: "2",
        }),
        slug: "t",
      })
    );

    expect(result).toMatchObject({
      status: 409,
      view: { results: { count: 3, problem: "changed" } },
    });
    expect(db.rows.get("t")?.scoring).toEqual({
      bestOf: 3,
      targets: [12, 12, 7],
    });
  });

  it("refuses when the tournament started before the write", async () => {
    const { db, options } = withResults();
    db.state.answer = "not-editable";
    db.state.meanwhile = () => {
      db.rows.set("t", { ...db.rows.get("t")!, status: "in_progress" });
    };

    const result = await editTournamentScoringPage(
      options({
        request: post("/admin/torneos/t/puntuacion", {
          ...changedScoring,
          [RESULTS_CONFIRM_FIELDS.confirm]: "si",
          [RESULTS_CONFIRM_FIELDS.count]: "2",
        }),
        slug: "t",
      })
    );

    expect(result).toMatchObject({
      status: 409,
      view: { refused: PERMISSION_REASONS.scoringNotDraft },
    });
  });
});

describe("the status changes: the step forward and the quiet row", () => {
  const screenOf = async (
    tournament: TournamentAdminRecord,
    fixture: { pairs?: PairAdminEntry[]; matches?: MatchAdminEntry[] } = {}
  ) => {
    const { options } = setup([tournament], fixture);
    const result = await tournamentPage(
      options({ request: get("/admin/torneos/t"), slug: "t" })
    );
    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the screen");
    return result.view;
  };
  const ready = {
    pairs: [storedPair(10, "ana-diaz", "beto-paz")],
    matches: [storedMatch(1)],
  };

  it("offers Empezar on a draft with pairs and matches", async () => {
    const view = await screenOf(record("t"), ready);

    expect(view.forward).toEqual({
      transition: "start",
      label: "Empezar torneo",
      hint: "El torneo se ve en el sitio y la puntuación queda fija.",
      href: "/admin/torneos/t/empezar",
      state: { state: "enabled" },
    });
  });

  it.each([
    ["no pairs and no matches", {}, "Falta cargar parejas"],
    ["no matches", { pairs: ready.pairs }, "Falta cargar partidos"],
  ])(
    "disables Empezar on a draft with %s, with the reason",
    async (_, fixture, reason) => {
      const view = await screenOf(record("t"), fixture);

      expect(view.forward).toMatchObject({
        state: { state: "disabled", reason },
      });
    }
  );

  it("offers Terminar as the step forward and Pasar a borrador as a quiet row of the configuration on a tournament in progress", async () => {
    const stored = record("t", { status: "in_progress" });
    const view = await screenOf(stored, ready);
    const settings = await settingsOf(setup([stored], ready).options, "t");
    const shown = (action: LifecycleButton) => [
      action.label,
      action.hint,
      action.href,
      action.state,
    ];

    expect(view.forward && shown(view.forward)).toEqual([
      "Terminar torneo",
      "Queda cerrado y sus resultados cuentan para las estadísticas.",
      "/admin/torneos/t/terminar",
      { state: "enabled" },
    ]);
    expect(settings.quiet.map(shown)).toEqual([
      [
        "Pasar a borrador",
        "Deja de verse en el sitio. Los resultados se guardan.",
        "/admin/torneos/t/volver-a-borrador",
        { state: "enabled" },
      ],
    ]);
  });

  it("has no step forward and no quiet row on a finished tournament: nothing reopens it", async () => {
    const stored = record("t", { status: "finished" });
    const view = await screenOf(stored, ready);

    expect(view.forward).toBeUndefined();
    expect((await settingsOf(setup([stored]).options, "t")).quiet).toEqual([]);
  });

  it.each([
    ["empezado", "started"],
    ["terminado", "finished"],
    ["borrador", "returned"],
    ["resultados-borrados", "scoring-cleared"],
  ])("confirms ?%s=1 as the %s notice", async (key, notice) => {
    const { options } = setup([record("t")]);

    const result = await tournamentPage(
      options({ request: get(`/admin/torneos/t?${key}=1`), slug: "t" })
    );

    expect(result).toMatchObject({ view: { notice } });
  });
});

describe("the tournament and configuration screens by status and role", () => {
  const ready = {
    pairs: [storedPair(10, "ana-diaz", "beto-paz")],
    matches: [storedMatch(1)],
  };
  /** Both screens of `stored`, as `panel`, and the account reads they made. */
  const screensAs = async (panel: Panel, stored: TournamentAdminRecord) => {
    const { options } = setup([stored], ready);
    const directoryReads: string[] = [];
    const as = (path: string) =>
      options({
        panel,
        request: get(path),
        slug: "t",
        operators: async () => {
          directoryReads.push("operators");
          return { list: async () => [] };
        },
      });
    const screen = await tournamentPage(as("/admin/torneos/t"));
    if (screen.kind !== "render" || "failure" in screen.view)
      throw new Error("expected the screen");
    const settings = await tournamentSettingsPage(
      as("/admin/torneos/t/configuracion")
    );
    return { view: screen.view, settings, directoryReads };
  };
  const settingsView = (
    settings: Awaited<ReturnType<typeof tournamentSettingsPage>>
  ) => {
    if (settings.kind !== "render" || "failure" in settings.view)
      throw new Error("expected the configuration screen");
    return settings.view;
  };

  it.each([
    ["draft", "Empezar torneo", []],
    ["in_progress", "Terminar torneo", ["Pasar a borrador"]],
    ["finished", undefined, []],
  ] as const)(
    "as the admin in %s, the step forward is %s and the configuration's quiet rows %o",
    async (status, forward, quiet) => {
      const { view, settings } = await screensAs(
        admin,
        record("t", { status, operatorIds: ["u2"] })
      );

      expect(view.forward?.label).toBe(forward);
      expect(view.settingsHref).toBe("/admin/torneos/t/configuracion");
      expect(settingsView(settings).quiet.map(action => action.label)).toEqual(
        quiet
      );
    }
  );

  it.each(["draft", "in_progress"] as const)(
    "as an assigned operator in %s: no step forward, no Configurar, and 403 on the configuration before any read",
    async status => {
      const { db, options } = setup([
        record("t", { status, operatorIds: ["u2"] }),
      ]);

      const screen = await tournamentPage(
        options({
          panel: operator,
          request: get("/admin/torneos/t"),
          slug: "t",
        })
      );
      if (screen.kind !== "render" || "failure" in screen.view)
        throw new Error("expected the screen");
      expect(screen.view.forward).toBeUndefined();
      expect(screen.view.settingsHref).toBeUndefined();

      db.calls.length = 0;
      await expect(
        tournamentSettingsPage(
          options({
            panel: operator,
            request: get("/admin/torneos/t/configuracion"),
            slug: "t",
          })
        )
      ).resolves.toEqual({ kind: "forbidden" });
      expect(db.calls).toEqual([]);
    }
  );

  it("answers 404 to the admin for a configuration of a tournament that does not exist", async () => {
    const { options } = setup([]);

    await expect(
      tournamentSettingsPage(
        options({ request: get("/admin/torneos/x/configuracion"), slug: "x" })
      )
    ).resolves.toEqual({ kind: "not-found" });
  });

  it("shows the name as the value of 'Nombre y club', with the club under it", async () => {
    const { options } = setup([record("t", { name: "Apertura" })]);

    expect((await settingsOf(options, "t")).rows[0]).toMatchObject({
      label: "Nombre y club",
      value: "Apertura",
      detail: "Regatas",
      edit: { kind: "link", href: "/admin/torneos/t/editar" },
    });
  });

  it.each([
    [[], "Ninguno asignado"],
    [["op-ana"], "1 asignado"],
    [["op-ana", "op-beto"], "2 asignados"],
  ])(
    "gives the admin an Operadores row counting %o, from the tournament read alone",
    async (operatorIds, countLabel) => {
      const { settings, directoryReads } = await screensAs(
        admin,
        record("t", { operatorIds })
      );

      expect(settingsView(settings).operators).toEqual({
        countLabel,
        href: "/admin/torneos/t/operadores",
      });
      // The count needs no account: the operators screen reads them.
      expect(directoryReads).toEqual([]);
    }
  );

  it("keeps the Operadores row of a finished tournament, without a link", async () => {
    const { settings } = await screensAs(
      admin,
      record("t", { status: "finished", operatorIds: ["op-ana"] })
    );

    expect(settingsView(settings).operators).toEqual({
      countLabel: "1 asignado",
    });
  });
});

describe("the tournament pages as an operator (issue 26)", () => {
  const adminOnly = {
    newTournamentPage,
    editTournamentDetailsPage,
    editTournamentScoringPage,
    tournamentOperatorsPage,
  };

  describe.each(Object.entries(adminOnly))("%s", (_, handler) => {
    it.each([
      ["GET", "draft"],
      ["POST", "draft"],
      ["GET", "in_progress"],
      ["POST", "in_progress"],
    ] as const)(
      "is forbidden on %s to an operator assigned to a tournament in %s, before anything is read or written",
      async (method, status) => {
        const { db, options, clubCalls, pairs } = setup([
          record("t", { status, operatorIds: [operator.user.id] }),
        ]);

        const result = await handler(
          options({
            panel: operator,
            request:
              method === "POST"
                ? post("/admin/torneos/t", {
                    name: "x",
                    clubId: "regatas",
                    accion: "asignar",
                    operador: operator.user.id,
                  })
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

  it.each([tournamentListPage, tournamentPage])(
    "%o is forbidden without a signed-in panel user",
    async handler => {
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
    }
  );

  describe("the Torneos list", () => {
    it("lists only the operator's assigned tournaments in draft or in progress, read by their own id", async () => {
      const { db, options } = setup([
        record("terminado", { status: "finished", operatorIds: ["u2"] }),
        record("en-juego", { status: "in_progress", operatorIds: ["u2"] }),
        record("ajeno", { operatorIds: ["otro"] }),
        record("borrador", { operatorIds: ["otro", "u2"] }),
      ]);

      const result = await tournamentListPage(
        options({ panel: operator, request: get("/admin/torneos") })
      );

      if (result.kind !== "render" || "failure" in result.view)
        throw new Error("expected the list");
      expect(result.view.tournaments.map(t => t.slug)).toEqual([
        "en-juego",
        "borrador",
      ]);
      expect(result.view.canCreate).toBe(false);
      expect(db.calls).toEqual(["listAssignedTo u2"]);
    });

    it("says 'Todavía no tenés torneos asignados.' when the operator has none", async () => {
      const { options } = setup([record("ajeno", { operatorIds: ["otro"] })]);

      const result = await tournamentListPage(
        options({ panel: operator, request: get("/admin/torneos") })
      );

      expect(result).toMatchObject({
        kind: "render",
        status: 200,
        view: {
          tournaments: [],
          emptyCopy: "Todavía no tenés torneos asignados.",
        },
      });
    });

    it("drops a tournament from the operator's list once it finishes", async () => {
      const { db, options } = setup([
        record("t", { status: "in_progress", operatorIds: ["u2"] }),
      ]);
      const list = async () => {
        const result = await tournamentListPage(
          options({ panel: operator, request: get("/admin/torneos") })
        );
        if (result.kind !== "render" || "failure" in result.view)
          throw new Error("expected the list");
        return result.view.tournaments.map(t => t.slug);
      };

      expect(await list()).toEqual(["t"]);
      db.rows.get("t")!.status = "finished";
      expect(await list()).toEqual([]);
    });

    it("keeps the admin's list of every tournament, with its own empty copy", async () => {
      const { db, options } = setup([]);

      const result = await tournamentListPage(
        options({ request: get("/admin/torneos") })
      );

      expect(result).toMatchObject({
        view: {
          tournaments: [],
          emptyCopy: "Todavía no hay torneos cargados.",
        },
      });
      expect(db.calls).toEqual(["list"]);
    });
  });

  describe("the tournament screen", () => {
    it("shows an assigned operator the screen with no step forward, no Configurar and no configuration rows", async () => {
      const { options } = setup([
        record("t", { status: "in_progress", operatorIds: ["u2"] }),
      ]);
      const accounts: string[] = [];

      const result = await tournamentPage(
        options({
          panel: operator,
          request: get("/admin/torneos/t"),
          slug: "t",
          operators: async () => {
            accounts.push("loaded");
            return { list: async () => [] };
          },
        })
      );

      if (result.kind !== "render" || "failure" in result.view)
        throw new Error("expected the screen");
      expect(result.view.forward).toBeUndefined();
      expect(result.view.settingsHref).toBeUndefined();
      expect(result.view.screen).not.toHaveProperty("rows");
      // The accounts are the admin's to read.
      expect(accounts).toEqual([]);
    });

    it.each([
      ["not assigned to it", record("t", { operatorIds: ["otro"] })],
      [
        "assigned, once it finished",
        record("t", { status: "finished", operatorIds: ["u2"] }),
      ],
    ])(
      "answers 403 to an operator %s, after reading only the tournament",
      async (_, stored) => {
        const { db, options, pairs, matches } = setup([stored]);

        await expect(
          tournamentPage(
            options({
              panel: operator,
              request: get("/admin/torneos/t"),
              slug: "t",
            })
          )
        ).resolves.toEqual({ kind: "forbidden" });
        expect(db.calls).toEqual(["get t"]);
        expect(pairs.calls).toEqual([]);
        expect(matches.calls).toEqual([]);
      }
    );

    it("answers an operator 403, not 404, for a slug that does not exist", async () => {
      const { options } = setup([]);

      await expect(
        tournamentPage(
          options({
            panel: operator,
            request: get("/admin/torneos/x"),
            slug: "x",
          })
        )
      ).resolves.toEqual({ kind: "forbidden" });
      await expect(
        tournamentPage(options({ request: get("/admin/torneos/x"), slug: "x" }))
      ).resolves.toEqual({ kind: "not-found" });
    });

    it("refuses the operator's next request once the admin removed them", async () => {
      const { options } = setup([record("t", { operatorIds: ["u2"] })]);
      const open = () =>
        tournamentPage(
          options({
            panel: operator,
            request: get("/admin/torneos/t"),
            slug: "t",
          })
        );

      await expect(open()).resolves.toMatchObject({ kind: "render" });
      await tournamentOperatorsPage(
        options({
          request: post("/admin/torneos/t/operadores", {
            accion: "quitar",
            operador: "u2",
          }),
          slug: "t",
        })
      );
      await expect(open()).resolves.toEqual({ kind: "forbidden" });
    });
  });
});

describe("assigning operators (issue 26)", () => {
  const ACCOUNTS = [
    { id: "op-ana", name: "Ana Operadora", active: true },
    { id: "op-beto", name: "Beto Operador", active: true },
    { id: "op-caro", name: "Caro Desactivada", active: false },
  ];
  const directory = (fails = false) => ({
    operators: async () => ({
      async list() {
        if (fails) throw new Error("D1_ERROR: network connection lost");
        return ACCOUNTS;
      },
    }),
  });
  const assign = (operador: string) =>
    post("/admin/torneos/t/operadores", { accion: "asignar", operador });
  const remove = (operador: string) =>
    post("/admin/torneos/t/operadores", { accion: "quitar", operador });

  /** The operators screen of `t`, as the admin opens it. */
  async function screen(
    options: (
      o: Partial<TournamentPageOptions> & { request: Request }
    ) => TournamentPageOptions,
    extra: Partial<TournamentPageOptions> = directory(),
    query = ""
  ) {
    const result = await tournamentOperatorsPage(
      options({
        request: get(`/admin/torneos/t/operadores${query}`),
        slug: "t",
        ...extra,
      })
    );
    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the operators screen");
    return result.view;
  }

  it("shows the admin the assigned operators by name, and offers only the active ones not yet assigned", async () => {
    const { options } = setup([record("t", { operatorIds: ["op-beto"] })]);

    const view = await screen(options);

    expect(view.operators).toEqual({
      assigned: [{ id: "op-beto", name: "Beto Operador", active: true }],
      choices: [{ value: "op-ana", label: "Ana Operadora" }],
      action: "/admin/torneos/t/operadores",
    });
  });

  it("assigns two operators and removes one", async () => {
    const { db, options } = setup([record("t")]);
    const run = (request: Request) =>
      tournamentOperatorsPage(options({ request, slug: "t", ...directory() }));

    await expect(run(assign("op-ana"))).resolves.toEqual({
      kind: "redirect",
      location: "/admin/torneos/t/operadores?operador-asignado=1",
    });
    await run(assign("op-beto"));
    expect(db.rows.get("t")?.operatorIds).toEqual(["op-ana", "op-beto"]);

    await expect(run(remove("op-ana"))).resolves.toEqual({
      kind: "redirect",
      location: "/admin/torneos/t/operadores?operador-quitado=1",
    });
    expect(db.rows.get("t")?.operatorIds).toEqual(["op-beto"]);
    expect((await screen(options)).operators).toMatchObject({
      assigned: [{ id: "op-beto" }],
      choices: [{ value: "op-ana" }],
    });
  });

  it("assigning the same operator again writes nothing and says so", async () => {
    const { db, options } = setup([record("t", { operatorIds: ["op-ana"] })]);

    await expect(
      tournamentOperatorsPage(
        options({ request: assign("op-ana"), slug: "t", ...directory() })
      )
    ).resolves.toEqual({
      kind: "redirect",
      location: "/admin/torneos/t/operadores?operador-ya-asignado=1",
    });
    expect(writesIn(db.calls)).toEqual([]);
    expect(db.rows.get("t")?.operatorIds).toEqual(["op-ana"]);
  });

  it.each([
    ["a deactivated operator", "op-caro", "operador-no-disponible"],
    ["an id that is no operator", "admin-1", "operador-no-disponible"],
    ["no choice", "", "operador-sin-elegir"],
  ])("refuses to assign %s, writing nothing", async (_, id, notice) => {
    const { db, options } = setup([record("t")]);

    await expect(
      tournamentOperatorsPage(
        options({ request: assign(id), slug: "t", ...directory() })
      )
    ).resolves.toEqual({
      kind: "redirect",
      location: `/admin/torneos/t/operadores?${notice}=1`,
    });
    expect(writesIn(db.calls)).toEqual([]);
  });

  it("removing an operator who is not assigned writes nothing", async () => {
    const { db, options } = setup([record("t")]);

    await expect(
      tournamentOperatorsPage(options({ request: remove("op-ana"), slug: "t" }))
    ).resolves.toEqual({
      kind: "redirect",
      location: "/admin/torneos/t/operadores?operador-quitado=1",
    });
    expect(writesIn(db.calls)).toEqual([]);
  });

  it("sends a finished tournament's operators screen back to the tournament, and writes nothing", async () => {
    const { db, options } = setup([
      record("t", { status: "finished", operatorIds: ["op-ana"] }),
    ]);

    await expect(
      tournamentOperatorsPage(
        options({
          request: get("/admin/torneos/t/operadores"),
          slug: "t",
          ...directory(),
        })
      )
    ).resolves.toEqual({ kind: "redirect", location: "/admin/torneos/t" });
    await expect(
      tournamentOperatorsPage(
        options({ request: remove("op-ana"), slug: "t", ...directory() })
      )
    ).resolves.toEqual({ kind: "redirect", location: "/admin/torneos/t" });
    expect(writesIn(db.calls)).toEqual([]);
  });

  it("says the tournament changed when it finished between the check and the write", async () => {
    const { db, options } = setup([record("t", { status: "in_progress" })]);
    const original = db.repository.assignOperator;
    db.repository.assignOperator = async assignment => {
      db.rows.get("t")!.status = "finished";
      return original(assignment);
    };

    await expect(
      tournamentOperatorsPage(
        options({ request: assign("op-ana"), slug: "t", ...directory() })
      )
    ).resolves.toEqual({
      kind: "redirect",
      location: "/admin/torneos/t/operadores?operadores-cambiaron=1",
    });
    expect(db.rows.get("t")?.operatorIds).toEqual([]);
  });

  it.each([
    ["assign", "op-ana", true, "operador-ya-asignado"],
    ["remove", "op-ana", false, "operador-quitado"],
  ] as const)(
    "on a double tap to %s, says it is done when the other request already did it",
    async (action, id, assigned, notice) => {
      const { db, options } = setup([
        record("t", { operatorIds: assigned ? [] : [id] }),
      ]);
      // The first tap lands between this request's read and its write.
      const original = {
        assign: db.repository.assignOperator,
        remove: db.repository.removeOperator,
      };
      db.repository.assignOperator = async assignment => {
        db.rows.get("t")!.operatorIds = [id];
        return original.assign(assignment);
      };
      db.repository.removeOperator = async assignment => {
        db.rows.get("t")!.operatorIds = [];
        return original.remove(assignment);
      };

      await expect(
        tournamentOperatorsPage(
          options({
            request: action === "assign" ? assign(id) : remove(id),
            slug: "t",
            ...directory(),
          })
        )
      ).resolves.toEqual({
        kind: "redirect",
        location: `/admin/torneos/t/operadores?${notice}=1`,
      });
      expect(db.rows.get("t")?.operatorIds).toEqual(assigned ? [id] : []);
    }
  );

  it("says the account no longer exists when the foreign key refuses it, and logs it with the slug", async () => {
    const { db, options } = setup([record("t")]);
    const logs: string[] = [];
    db.repository.assignOperator = async () => "unknown-operator";

    await expect(
      tournamentOperatorsPage(
        options({
          request: assign("op-ana"),
          slug: "t",
          log: message => logs.push(message),
          ...directory(),
        })
      )
    ).resolves.toEqual({
      kind: "redirect",
      location: "/admin/torneos/t/operadores?operador-inexistente=1",
    });
    expect(logs).toEqual([
      "Tournaments admin: operator assignment of t failed (unknown-operator).",
    ]);
    expect(OPERATOR_NOTICES["operator-gone"].title).toBe(
      "Esa cuenta ya no existe. No se asignó."
    );
  });

  it("logs a failed read of the accounts with the slug and the kind of error", async () => {
    const { options } = setup([record("t")]);
    const logs: string[] = [];

    await tournamentOperatorsPage(
      options({
        request: assign("op-ana"),
        slug: "t",
        log: message => logs.push(message),
        ...directory(true),
      })
    );

    expect(logs).toEqual([
      "Tournaments admin: operators (checking the operator) of t failed (Error, D1_ERROR).",
    ]);
  });

  it("keeps the screen working when the accounts cannot be read, and refuses to assign blind", async () => {
    const { db, options } = setup([record("t")]);

    expect((await screen(options, directory(true))).operators).toEqual({
      failure: "load",
    });
    await expect(
      tournamentOperatorsPage(
        options({ request: assign("op-ana"), slug: "t", ...directory(true) })
      )
    ).resolves.toEqual({
      kind: "redirect",
      location: "/admin/torneos/t/operadores?operadores-error=1",
    });
    expect(writesIn(db.calls)).toEqual([]);
  });

  it("answers a failed write with a notice to try again", async () => {
    const { db, options } = setup([record("t", { operatorIds: ["op-ana"] })]);
    db.repository.removeOperator = async () => {
      throw new Error("D1_ERROR: network connection lost");
    };

    await expect(
      tournamentOperatorsPage(options({ request: remove("op-ana"), slug: "t" }))
    ).resolves.toEqual({
      kind: "redirect",
      location: "/admin/torneos/t/operadores?operadores-error=1",
    });
  });

  it("draws the screen on GET with the tournament's name for the back link, writing nothing", async () => {
    const { db, options } = setup([record("t", { operatorIds: ["op-ana"] })]);

    const view = await screen(options);

    expect(view).toEqual({
      tournamentName: "Torneo t",
      operators: {
        assigned: [{ id: "op-ana", name: "Ana Operadora", active: true }],
        choices: [{ value: "op-beto", label: "Beto Operador" }],
        action: "/admin/torneos/t/operadores",
      },
      notice: undefined,
    });
    expect(writesIn(db.calls)).toEqual([]);
  });

  it("offers nobody once every active operator is assigned (the empty state)", async () => {
    const { options } = setup([
      record("t", { operatorIds: ["op-ana", "op-beto"] }),
    ]);

    expect((await screen(options)).operators).toEqual({
      assigned: [
        { id: "op-ana", name: "Ana Operadora", active: true },
        { id: "op-beto", name: "Beto Operador", active: true },
      ],
      choices: [],
      action: "/admin/torneos/t/operadores",
    });
  });

  it("answers an operator 403 on GET, before reading anything", async () => {
    const { db, options } = setup([record("t", { operatorIds: ["u2"] })]);

    await expect(
      tournamentOperatorsPage(
        options({
          panel: operator,
          request: get("/admin/torneos/t/operadores"),
          slug: "t",
          ...directory(),
        })
      )
    ).resolves.toEqual({ kind: "forbidden" });
    expect(db.calls).toEqual([]);
  });

  it("answers 404 to the admin for a tournament that does not exist", async () => {
    const { options } = setup([]);

    await expect(
      tournamentOperatorsPage(options({ request: assign("op-ana"), slug: "x" }))
    ).resolves.toEqual({ kind: "not-found" });
  });

  it.each([
    ["operador-asignado", "operator-assigned"],
    ["operador-quitado", "operator-removed"],
    ["operador-ya-asignado", "operator-already"],
    ["operador-sin-elegir", "operator-not-chosen"],
    ["operador-no-disponible", "operator-unavailable"],
    ["operador-inexistente", "operator-gone"],
    ["operadores-cambiaron", "operators-changed"],
    ["operadores-error", "operators-failed"],
  ])("shows the notice ?%s=1 on the operators screen", async (key, notice) => {
    const { options } = setup([record("t")]);

    expect((await screen(options, directory(), `?${key}=1`)).notice).toBe(
      notice
    );
    expect(Object.keys(OPERATOR_NOTICES)).toContain(notice);
  });

  it("has a query key for every operator notice", () => {
    expect(Object.keys(OPERATOR_NOTICES)).toHaveLength(8);
  });

  it("ignores an operator notice key on the tournament screen", async () => {
    const { options } = setup([record("t")]);

    const result = await tournamentPage(
      options({
        request: get("/admin/torneos/t?operador-asignado=1"),
        slug: "t",
      })
    );

    if (result.kind !== "render" || "failure" in result.view)
      throw new Error("expected the screen");
    expect(result.view.notice).toBeUndefined();
  });

  it("counts a deactivated and an unknown assignee on the configuration screen, and lists them on the operators screen", async () => {
    const { options } = setup([
      record("t", { operatorIds: ["op-ana", "op-caro", "borrada"] }),
    ]);

    expect((await settingsOf(options, "t")).operators?.countLabel).toBe(
      "3 asignados"
    );

    expect((await screen(options)).operators).toMatchObject({
      assigned: [
        { id: "op-ana", name: "Ana Operadora", active: true },
        { id: "op-caro", name: "Caro Desactivada", active: false },
        { id: "borrada", name: "Cuenta desconocida", active: false },
      ],
      choices: [{ value: "op-beto" }],
    });
  });

  it("shows nobody assigned and nobody to assign when there are no operator accounts", async () => {
    const { options } = setup([record("t")]);

    expect(
      (
        await screen(options, {
          operators: async () => ({ list: async () => [] }),
        })
      ).operators
    ).toEqual({
      assigned: [],
      choices: [],
      action: "/admin/torneos/t/operadores",
    });
  });
});
