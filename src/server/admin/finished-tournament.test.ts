import { describe, expect, it } from "vitest";

import type {
  MatchAdminEntry,
  MatchPairOption,
  PairAdminEntry,
  TournamentAdminRecord,
  TournamentAdminRepository,
} from "../../data/repositories/types";
import { fakeMatches, storedMatch } from "../../tests/fake-matches";
import { fakePairs, storedPair } from "../../tests/fake-pairs";
import { PERMISSION_REASONS } from "../access/permissions";
// First: the route table refers to every handler module, which import it.
import {
  editTournamentScoringPage,
  TOURNAMENT_ROUTE_HANDLERS,
  tournamentPage,
  type PageResult,
  type Panel,
} from "./tournaments";
import {
  matchResultPage,
  RESULT_ACTION_FIELD,
  RESULT_ACTIONS,
  SEEN_SIDE_FIELDS,
  setFieldName,
  type ResultPageView,
} from "./match-result";
import {
  CONFIRM_SIDES_FIELD,
  deleteMatchPage,
  editMatchPage,
  matchesPage,
  newMatchPage,
} from "./tournament-matches";
import { PAIR_MESSAGES } from "../../domain/pair-validation";
import { editPairPage, newPairPage } from "./tournament-pairs";
import { tournamentSettingsPage } from "./tournament-settings";

// Issue 30: the admin corrects a finished tournament (its pairs, matches
// and results) through the same screens, without reopening it. Every save
// is checked on the tournament as it would be after the change and refused,
// writing nothing, when it would fail the finish checks; the write carries
// the stamp of the state it was checked against. An operator never reaches
// a finished tournament.

const ORIGIN = "https://paleta.example.com";

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};
const operator: Panel = {
  role: "operator",
  user: { id: "u2", name: "Op", email: "operador@example.com", role: "user" },
};

const finished = (
  overrides: Partial<TournamentAdminRecord> = {}
): TournamentAdminRecord => ({
  slug: "t",
  name: "Torneo",
  clubId: "regatas",
  clubName: "Regatas",
  status: "finished",
  scoring: { bestOf: 3, targets: [12, 12, 7] },
  hasResults: true,
  operatorIds: [operator.user.id],
  delayMinutes: null,
  notice: null,
  noticeUpdatedAt: null,
  ...overrides,
});

const ANA_BETO = { pairId: 10, name: "Ana Díaz / Beto Paz" };
const CARO_DANI = { pairId: 11, name: "Caro Sosa / Dani Gil" };
const ANA_CARO = { pairId: 20, name: "Ana Díaz / Caro Sosa" };
const BETO_DANI = { pairId: 21, name: "Beto Paz / Dani Gil" };

/** Tercera: 10 and 11 in zone A; Cuarta: 20 and 21. */
const PAIR_OPTIONS: MatchPairOption[] = [
  { id: 10, categoryId: "tercera", name: ANA_BETO.name, zone: "A" },
  { id: 11, categoryId: "tercera", name: CARO_DANI.name, zone: "A" },
  { id: 20, categoryId: "cuarta", name: ANA_CARO.name, zone: null },
  { id: 21, categoryId: "cuarta", name: BETO_DANI.name, zone: null },
  { id: 12, categoryId: "tercera", name: "Eva Ruiz / Beto Paz", zone: "A" },
];
const PAIRS: PairAdminEntry[] = [
  storedPair(10, "ana-diaz", "beto-paz", {
    zone: "A",
    usedByMatches: true,
    zoneHasResults: true,
  }),
  storedPair(11, "caro-sosa", "dani-gil", {
    zone: "A",
    usedByMatches: true,
    zoneHasResults: true,
  }),
  storedPair(20, "ana-diaz", "caro-sosa", {
    categoryId: "cuarta",
    usedByMatches: true,
  }),
  storedPair(21, "beto-paz", "dani-gil", {
    categoryId: "cuarta",
    usedByMatches: true,
  }),
];

const WON: [number, number][] = [
  [12, 8],
  [12, 10],
];

/** A finished tournament that passes the finish checks. */
const FIXTURE: MatchAdminEntry[] = [
  storedMatch(1, {
    scheduledAt: "2026-11-07T18:30",
    sideA: ANA_BETO,
    sideB: CARO_DANI,
    sets: WON,
  }),
  storedMatch(2, {
    stageId: "final",
    zone: null,
    scheduledAt: "2026-11-08T12:00",
    sideA: ANA_BETO,
    sideB: CARO_DANI,
    sets: WON,
  }),
  storedMatch(3, {
    categoryId: "cuarta",
    stageId: "final",
    zone: null,
    scheduledAt: "2026-11-08T14:00",
    sideA: ANA_CARO,
    sideB: BETO_DANI,
    sets: WON,
  }),
];

function setup(panel: Panel = admin, record = finished()) {
  const matches = fakeMatches(FIXTURE, PAIR_OPTIONS);
  const pairs = fakePairs(PAIRS, () => `s${matches.state.writes}`);
  // Every call to the tournaments store: only `get` may ever happen, so
  // nothing moves the tournament out of `finished`.
  const tournamentCalls: string[] = [];
  const tournaments = new Proxy({} as TournamentAdminRepository, {
    get(_, name: string) {
      return async (slug: string) => {
        tournamentCalls.push(name);
        if (name !== "get") throw new Error(`${name} must not be called`);
        return slug === record.slug ? record : undefined;
      };
    },
  });
  const options = (
    request: Request,
    params: { matchId?: string; pairId?: string; categoryId?: string } = {}
  ) => ({
    panel,
    request,
    slug: "t",
    ...params,
    tournaments,
    clubs: { list: async () => [] },
    pairs: pairs.repository,
    matches: matches.repository,
    today: "2026-12-18",
    now: new Date("2026-12-18T15:00:00Z"),
    log: () => {},
  });
  return { matches, pairs, tournamentCalls, record, options };
}

const get = (path: string) => new Request(`${ORIGIN}${path}`);
const post = (path: string, fields: Record<string, string>) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    body: new URLSearchParams(fields),
  });
const writes = (calls: string[]) =>
  calls.filter(call =>
    /^(saveResult|clearResult|update|create|delete)/.test(call)
  );

const resultFields = (
  sets: [string, string][],
  extra: Record<string, string> = {}
): Record<string, string> => ({
  seenVersion: "1",
  seenUpdatedAt: "",
  seenNumber: "1",
  [SEEN_SIDE_FIELDS.a]: "10",
  [SEEN_SIDE_FIELDS.b]: "11",
  ...Object.fromEntries(
    sets.flatMap(([a, b], index) => [
      [setFieldName(index, "a"), a],
      [setFieldName(index, "b"), b],
    ])
  ),
  ...extra,
});

/** Match 2 (the Tercera final) as its edit form posts it. */
const finalFields = (overrides: Record<string, string> = {}) => ({
  seenVersion: "1",
  seenUpdatedAt: "",
  seenNumber: "2",
  categoryId: "tercera",
  stageId: "final",
  zone: "",
  scheduledAt: "2026-11-08T12:00",
  sideA: "10",
  sideB: "11",
  note: "",
  ...overrides,
});

const viewOf = <View>(result: PageResult<View>): View => {
  if (result.kind !== "render")
    throw new Error(`expected a page, got ${JSON.stringify(result)}`);
  return result.view;
};
const resultForm = (result: PageResult<ResultPageView>) => {
  const view = viewOf(result);
  if (!("step" in view) || view.step !== "form")
    throw new Error("expected the result form");
  return view;
};

describe("the admin corrects a finished tournament (issue 30)", () => {
  it("shows a clear note on the tournament screen that it finished and that corrections are checked again", async () => {
    const { options } = setup();

    const view = viewOf(await tournamentPage(options(get("/admin/torneos/t"))));

    if ("failure" in view) throw new Error("expected the screen");
    expect(view.screen.finishedNote).toBe(
      PERMISSION_REASONS.finishedCorrections
    );
    expect(view.screen.lockNotice).toBeUndefined();
    expect(view.forward).toBeUndefined();
  });

  it("links every match card to its result screen, and hides Agregar partido", async () => {
    const { options } = setup();

    const view = viewOf(
      await matchesPage(options(get("/admin/torneos/t/partidos?dia=todos")))
    );

    if ("failure" in view) throw new Error("expected the list");
    const cards = view.list.groups.flatMap(group => group.rows);
    expect(cards).toHaveLength(3);
    expect(cards.every(card => card.edit.kind === "link")).toBe(true);
    expect(view.list.add).toEqual({
      kind: "disabled",
      reason: PERMISSION_REASONS.finishedNoNewMatch,
    });
  });

  it("saves a corrected result with the stamp it was checked against, and the tournament stays finished", async () => {
    const { matches, record, tournamentCalls, options } = setup();

    const result = await matchResultPage(
      options(
        post(
          "/admin/torneos/t/partidos/1/resultado",
          resultFields([
            ["8", "12"],
            ["12", "10"],
            ["7", "5"],
          ])
        ),
        { matchId: "1" }
      )
    );

    expect(result).toMatchObject({ kind: "redirect" });
    expect(writes(matches.calls)).toEqual([
      "saveResult t 1 at 1 (finished s0)",
    ]);
    expect(matches.rows.find(row => row.id === 1)?.sets).toEqual([
      [8, 12],
      [12, 10],
      [7, 5],
    ]);
    expect(record.status).toBe("finished");
    expect(tournamentCalls.every(call => call === "get")).toBe(true);
  });

  it("refuses a result that is not complete, writing nothing", async () => {
    const { matches, options } = setup();

    const result = await matchResultPage(
      options(
        post(
          "/admin/torneos/t/partidos/1/resultado",
          resultFields([["12", "8"]])
        ),
        { matchId: "1" }
      )
    );

    expect(result).toMatchObject({ kind: "render", status: 422 });
    expect(writes(matches.calls)).toEqual([]);
  });

  it("hides Borrar resultado on the result screen", async () => {
    const { options } = setup();

    const form = resultForm(
      await matchResultPage(
        options(get("/admin/torneos/t/partidos/1/resultado"), {
          matchId: "1",
        })
      )
    );

    expect(form.hasResult).toBe(true);
    expect(form.clearable).toBe(false);
  });

  it.each([RESULT_ACTIONS.clear, RESULT_ACTIONS.confirmClear])(
    "refuses clearing a result (%s), listing the match it would leave without one, and writes nothing",
    async action => {
      const { matches, options } = setup();

      const result = await matchResultPage(
        options(
          post(
            "/admin/torneos/t/partidos/1/resultado",
            resultFields([], { [RESULT_ACTION_FIELD]: action })
          ),
          { matchId: "1" }
        )
      );

      expect(result).toMatchObject({ kind: "render", status: 409 });
      expect(resultForm(result).finishProblems).toEqual([
        "Un partido quedaría sin resultado: Tercera · Zona A · Sáb 7 nov 18:30, Ana Díaz / Beto Paz contra Caro Sosa / Dani Gil.",
      ]);
      expect(writes(matches.calls)).toEqual([]);
      expect(matches.rows.find(row => row.id === 1)?.sets).toEqual(WON);
    }
  );

  it("refuses moving a category's only final to another stage, listing the category without a final, and writes nothing", async () => {
    const { matches, options } = setup();

    const result = await editMatchPage(
      options(
        post(
          "/admin/torneos/t/partidos/2",
          finalFields({ stageId: "semifinal" })
        ),
        { matchId: "2" }
      )
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 409,
      view: {
        finishProblems: [
          "Este partido tiene resultado, así que no se puede cambiar su categoría, su etapa ni su zona: Tercera · Final · Dom 8 nov 12:00, Ana Díaz / Beto Paz contra Caro Sosa / Dani Gil.",
          "Tercera quedaría sin final.",
        ],
      },
    });
    expect(writes(matches.calls)).toEqual([]);
  });

  it("refuses turning a group result into a second final, and writes nothing", async () => {
    const { matches, options } = setup();

    const result = await editMatchPage(
      options(
        post("/admin/torneos/t/partidos/1", {
          ...finalFields({ seenNumber: "1", scheduledAt: "2026-11-07T18:30" }),
          stageId: "final",
        }),
        { matchId: "1" }
      )
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 409,
      view: {
        finishProblems: [
          "Este partido tiene resultado, así que no se puede cambiar su categoría, su etapa ni su zona: Tercera · Zona A · Sáb 7 nov 18:30, Ana Díaz / Beto Paz contra Caro Sosa / Dani Gil.",
          "Tercera quedaría con más de una final.",
        ],
      },
    });
    expect(writes(matches.calls)).toEqual([]);
  });

  it("swaps the sides of a match with a result, writing its sets inverted so the same pair wins, and says so", async () => {
    const { matches, options } = setup();

    const result = await editMatchPage(
      options(
        post(
          "/admin/torneos/t/partidos/2",
          finalFields({
            scheduledAt: "2026-11-08T13:00",
            sideA: "11",
            sideB: "10",
          })
        ),
        { matchId: "2" }
      )
    );

    expect(result).toMatchObject({
      kind: "redirect",
      location: expect.stringContaining("partido=guardado-invertido"),
    });
    expect(writes(matches.calls)).toEqual(["update t 2 at 1 (finished s0)"]);
    expect(matches.rows.find(row => row.id === 2)).toMatchObject({
      scheduledAt: "2026-11-08T13:00",
      sideA: CARO_DANI,
      sideB: ANA_BETO,
      sets: [
        [8, 12],
        [10, 12],
      ],
    });
  });

  it("asks to confirm another pair on a match with a result, naming who wins, and writes nothing", async () => {
    const { matches, options } = setup();

    const result = await editMatchPage(
      options(
        post(
          "/admin/torneos/t/partidos/1",
          finalFields({
            seenNumber: "1",
            stageId: "grupo",
            zone: "A",
            scheduledAt: "2026-11-07T18:30",
            sideA: "12",
            sideB: "11",
          })
        ),
        { matchId: "1" }
      )
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 409,
      view: {
        confirmSides: {
          value: "12-11",
          warning: "Con este cambio, el partido lo gana Eva Ruiz / Beto Paz.",
        },
      },
    });
    expect(writes(matches.calls)).toEqual([]);
    expect(matches.calls).not.toContain("finishedState t");
  });

  it("asks again when the confirmed sides are not the ones posted", async () => {
    const { matches, options } = setup();

    const result = await editMatchPage(
      options(
        post(
          "/admin/torneos/t/partidos/1",
          finalFields({
            seenNumber: "1",
            stageId: "grupo",
            zone: "A",
            scheduledAt: "2026-11-07T18:30",
            sideA: "10",
            sideB: "12",
            [CONFIRM_SIDES_FIELD]: "12-11",
          })
        ),
        { matchId: "1" }
      )
    );

    expect(result).toMatchObject({
      status: 409,
      view: {
        confirmSides: {
          value: "10-12",
          warning: "Con este cambio, el partido lo gana Ana Díaz / Beto Paz.",
        },
      },
    });
    expect(writes(matches.calls)).toEqual([]);
  });

  it("writes another pair on a match with a result once confirmed, keeping its sets, with the stamp", async () => {
    const { matches, options } = setup();

    const result = await editMatchPage(
      options(
        post(
          "/admin/torneos/t/partidos/1",
          finalFields({
            seenNumber: "1",
            stageId: "grupo",
            zone: "A",
            scheduledAt: "2026-11-07T18:30",
            sideA: "12",
            sideB: "11",
            [CONFIRM_SIDES_FIELD]: "12-11",
          })
        ),
        { matchId: "1" }
      )
    );

    expect(result).toMatchObject({
      kind: "redirect",
      location: expect.stringContaining("partido=guardado#"),
    });
    expect(writes(matches.calls)).toEqual(["update t 1 at 1 (finished s0)"]);
    expect(matches.rows.find(row => row.id === 1)).toMatchObject({
      sideA: { pairId: 12 },
      sideB: CARO_DANI,
      sets: WON,
    });
  });

  it("corrects a match's date to a past day, keeping its sides and result", async () => {
    const { matches, options } = setup();

    const result = await editMatchPage(
      options(
        post(
          "/admin/torneos/t/partidos/2",
          finalFields({ scheduledAt: "2026-11-08T13:00" })
        ),
        { matchId: "2" }
      )
    );

    expect(result).toMatchObject({
      kind: "redirect",
      location: expect.stringContaining("partido=guardado#"),
    });
    expect(writes(matches.calls)).toEqual(["update t 2 at 1 (finished s0)"]);
    expect(matches.rows.find(row => row.id === 2)).toMatchObject({
      scheduledAt: "2026-11-08T13:00",
      sideA: ANA_BETO,
      sideB: CARO_DANI,
      sets: WON,
    });
  });

  it("shows the sides of a match with a result as selectable, not fixed", async () => {
    const { options } = setup();

    const view = viewOf(
      await editMatchPage(
        options(get("/admin/torneos/t/partidos/2"), { matchId: "2" })
      )
    );

    expect(view).toMatchObject({ step: "form", result: "12-8, 12-10" });
    expect("locked" in view && view.locked).toBeFalsy();
  });

  it("refuses a new match: it would have no result", async () => {
    const { matches, options } = setup();

    const result = await newMatchPage(
      options(
        post("/admin/torneos/t/partidos/nuevo", {
          categoryId: "tercera",
          stageId: "semifinal",
          zone: "",
          scheduledAt: "2026-11-08T10:00",
          sideA: "",
          sideB: "",
          note: "",
        })
      )
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 409,
      view: { refused: PERMISSION_REASONS.finishedNoNewMatch },
    });
    expect(matches.calls).toEqual([]);
  });

  it("refuses a new pair in a category without a final, and writes nothing", async () => {
    const { pairs, options } = setup();

    const result = await newPairPage(
      options(
        post("/admin/torneos/t/parejas/nueva", {
          categoryId: "primera",
          player1: "Ana Díaz",
          player2: "Eva Ruiz",
          zone: "",
        })
      )
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 409,
      view: { finishProblems: ["Primera quedaría sin final."] },
    });
    expect(writes(pairs.calls)).toEqual([]);
  });

  it("corrects a pair's zone with the stamp it was checked against", async () => {
    const { pairs, options } = setup();

    const result = await editPairPage(
      options(
        post("/admin/torneos/t/parejas/20", {
          categoryId: "cuarta",
          player1: "Ana Díaz",
          player2: "Caro Sosa",
          zone: "B",
        }),
        { pairId: "20" }
      )
    );

    expect(result).toMatchObject({ kind: "redirect" });
    expect(writes(pairs.calls)).toEqual(["update t 20 (finished s0)"]);
    expect(pairs.rows.find(row => row.id === 20)?.zone).toBe("B");
  });

  it("refuses a new zone for a pair with group results, in plain words, and writes nothing", async () => {
    const { pairs, options } = setup();

    const result = await editPairPage(
      options(
        post("/admin/torneos/t/parejas/10", {
          categoryId: "tercera",
          player1: "Ana Díaz",
          player2: "Beto Paz",
          zone: "B",
        }),
        { pairId: "10" }
      )
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 422,
      view: {
        errors: [{ field: "zone", message: PAIR_MESSAGES.zoneUsedByResults }],
      },
    });
    expect(writes(pairs.calls)).toEqual([]);
  });

  it.each([
    [
      "category",
      { categoryId: "segunda", zone: "A" },
      { usedByMatches: true },
      "categoryId",
      PAIR_MESSAGES.categoryUsedByMatches,
    ],
    [
      "zone",
      { categoryId: "primera", zone: "B" },
      { usedByMatches: true, zoneHasResults: true },
      "zone",
      PAIR_MESSAGES.zoneUsedByResults,
    ],
  ] as const)(
    "says why the store refused a pair's new %s when a match took it meanwhile",
    async (_, fields, meanwhile, field, message) => {
      // In progress: no finished check, only the store's own guard.
      const { pairs, options } = setup(
        admin,
        finished({ status: "in_progress" })
      );
      pairs.rows.push(
        storedPair(30, "eva-ruiz", "ana-diaz", {
          categoryId: "primera",
          zone: "A",
        })
      );
      const update = pairs.repository.update.bind(pairs.repository);
      pairs.repository.update = async pair => {
        Object.assign(pairs.rows.find(row => row.id === 30)!, meanwhile);
        return update(pair);
      };

      const result = await editPairPage(
        options(
          post("/admin/torneos/t/parejas/30", {
            player1: "Eva Ruiz",
            player2: "Ana Díaz",
            ...fields,
          }),
          { pairId: "30" }
        )
      );

      expect(result).toMatchObject({
        kind: "render",
        status: 409,
        view: { errors: [{ field, message }] },
      });
      expect(pairs.rows.find(row => row.id === 30)).toMatchObject({
        categoryId: "primera",
        zone: "A",
      });
    }
  );

  it("writes nothing when another correction landed between the check and the write", async () => {
    const { matches, options } = setup();
    const read = matches.repository.finishedState.bind(matches.repository);
    matches.repository.finishedState = async slug => {
      const state = await read(slug);
      // Another tab saves right after this request read the tournament.
      matches.state.writes++;
      return state;
    };

    const result = await matchResultPage(
      options(
        post(
          "/admin/torneos/t/partidos/1/resultado",
          resultFields([
            ["12", "5"],
            ["12", "6"],
          ])
        ),
        { matchId: "1" }
      )
    );

    expect(result).toMatchObject({ kind: "render", status: 409 });
    expect(matches.rows.find(row => row.id === 1)?.sets).toEqual(WON);
  });

  it("answers 503 and writes nothing when the tournament cannot be read for the check", async () => {
    const { matches, options } = setup();
    matches.repository.finishedState = async () => {
      throw new Error("D1_ERROR: network connection lost");
    };

    const result = await editMatchPage(
      options(
        post(
          "/admin/torneos/t/partidos/2",
          finalFields({ scheduledAt: "2026-11-08T13:00" })
        ),
        { matchId: "2" }
      )
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 503,
      view: { failure: "save" },
    });
    expect(writes(matches.calls)).toEqual([]);
  });

  it("deletes a match without a result (stored before the rules) once the checks pass without it", async () => {
    const { matches, options } = setup();
    matches.rows.push(
      storedMatch(4, { scheduledAt: "2026-11-08T16:00", sets: null })
    );
    const allowed = await deleteMatchPage(
      options(
        post("/admin/torneos/t/partidos/4/borrar", {
          seenVersion: "1",
          seenUpdatedAt: "",
          seenNumber: "4",
        }),
        { matchId: "4" }
      )
    );
    expect(allowed).toMatchObject({ kind: "redirect" });
    expect(writes(matches.calls)).toEqual(["delete t 4 at 1 (finished s0)"]);
  });

  it("refuses deleting a match with a result, with its reason, and writes nothing", async () => {
    const { matches, options } = setup();

    const result = await deleteMatchPage(
      options(
        post("/admin/torneos/t/partidos/1/borrar", {
          seenVersion: "1",
          seenUpdatedAt: "",
          seenNumber: "1",
        }),
        { matchId: "1" }
      )
    );

    expect(result).toMatchObject({
      kind: "render",
      status: 409,
      view: { refused: PERMISSION_REASONS.matchHasResult },
    });
    expect(writes(matches.calls)).toEqual([]);
  });

  it("refuses a correction while another stored result is not complete, naming that match, and writes nothing", async () => {
    const { matches, options } = setup();
    // Stored before the scoring rules: one set of a best of three.
    matches.rows.find(row => row.id === 1)!.sets = [[12, 8]];

    const result = await matchResultPage(
      options(
        post(
          "/admin/torneos/t/partidos/2/resultado",
          resultFields(
            [
              ["12", "5"],
              ["12", "6"],
            ],
            { seenNumber: "2" }
          )
        ),
        { matchId: "2" }
      )
    );

    expect(result).toMatchObject({ kind: "render", status: 409 });
    expect(resultForm(result).finishProblems).toEqual([
      "El resultado no estaría completo: Tercera · Zona A · Sáb 7 nov 18:30, Ana Díaz / Beto Paz contra Caro Sosa / Dani Gil.",
    ]);
    expect(writes(matches.calls)).toEqual([]);
    expect(matches.rows.find(row => row.id === 2)?.sets).toEqual(WON);
  });

  it("never lets the scoring change: hidden on the configuration screen and refused on the server", async () => {
    const { tournamentCalls, options } = setup();

    const settings = viewOf(
      await tournamentSettingsPage(
        options(get("/admin/torneos/t/configuracion"))
      )
    );
    if ("failure" in settings) throw new Error("expected the settings");
    expect(settings.rows.find(row => row.label === "Puntuación")?.edit).toEqual(
      { kind: "none" }
    );

    for (const request of [
      get("/admin/torneos/t/puntuacion"),
      post("/admin/torneos/t/puntuacion", {
        bestOf: "1",
        target1: "9",
      }),
    ]) {
      expect(await editTournamentScoringPage(options(request))).toMatchObject({
        kind: "render",
        status: 409,
        view: { refused: PERMISSION_REASONS.finishedSettings },
      });
    }
    expect(tournamentCalls.every(call => call === "get")).toBe(true);
  });
});

describe("the six corrections the route matrix lets through (admin-tournament-routes.test.ts)", () => {
  // That matrix stops at the first store read; here each route gets a
  // valid post and must reach the finish checks before any write.
  const CORRECTIONS = [
    [
      "create a pair",
      "/admin/torneos/[slug]/parejas/nueva",
      {
        categoryId: "primera",
        player1: "Ana Díaz",
        player2: "Eva Ruiz",
        zone: "",
      },
    ],
    [
      "edit a pair",
      "/admin/torneos/[slug]/parejas/[pair]",
      {
        categoryId: "cuarta",
        player1: "Ana Díaz",
        player2: "Caro Sosa",
        zone: "B",
      },
    ],
    [
      "edit a match",
      "/admin/torneos/[slug]/partidos/[match]",
      finalFields({ scheduledAt: "2026-11-08T13:00" }),
    ],
    [
      "delete a match",
      "/admin/torneos/[slug]/partidos/[match]/borrar",
      { seenVersion: "1", seenUpdatedAt: "", seenNumber: "4" },
    ],
    [
      "save a result",
      "/admin/torneos/[slug]/partidos/[match]/resultado",
      resultFields(
        [
          ["12", "5"],
          ["12", "6"],
        ],
        { seenNumber: "2" }
      ),
    ],
    [
      "clear a result",
      "/admin/torneos/[slug]/partidos/[match]/resultado",
      resultFields([], {
        seenNumber: "2",
        [RESULT_ACTION_FIELD]: RESULT_ACTIONS.confirmClear,
      }),
    ],
  ] as const;

  it.each(CORRECTIONS)(
    "%s reads the tournament for the finish checks",
    async (action, route, fields) => {
      const { matches, options } = setup();
      matches.rows.push(
        storedMatch(4, { scheduledAt: "2026-11-08T16:00", sets: null })
      );
      const handler = TOURNAMENT_ROUTE_HANDLERS[route];
      const matchId = action === "delete a match" ? "4" : "2";

      await handler(
        options(post(route.replace("[slug]", "t"), fields), {
          matchId,
          pairId: "20",
        })
      );

      expect(matches.calls).toContain("finishedState t");
    }
  );
});

describe("an operator and a finished tournament (issue 30)", () => {
  // Every page and endpoint of one tournament, by its route.
  const ROUTES = Object.entries(TOURNAMENT_ROUTE_HANDLERS).filter(([route]) =>
    route.includes("[slug]")
  );

  it.each(
    ROUTES.flatMap(([route, handler]) =>
      (["GET", "POST"] as const).map(
        method => [route, method, handler] as const
      )
    )
  )(
    "answers 403 on %s (%s) to an assigned operator, reading only the tournament and writing nothing",
    async (route, method, handler) => {
      const { matches, pairs, tournamentCalls, options } = setup(operator);
      const path = route
        .replace("[slug]", "t")
        .replace("[match]", "1")
        .replace("[pair]", "10")
        .replace("[category]", "tercera");
      const request =
        method === "GET" ? get(path) : post(path, resultFields([["12", "8"]]));

      const result = await handler(
        options(request, { matchId: "1", pairId: "10", categoryId: "tercera" })
      );

      expect(result).toEqual({ kind: "forbidden" });
      expect(tournamentCalls.filter(call => call !== "get")).toEqual([]);
      expect(matches.calls).toEqual([]);
      expect(pairs.calls).toEqual([]);
    }
  );
});
