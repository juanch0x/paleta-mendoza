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
  deleteMatchPage,
  editMatchPage,
  matchesPage,
  newMatchPage,
} from "./tournament-matches";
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
];
const PAIRS: PairAdminEntry[] = [
  storedPair(10, "ana-diaz", "beto-paz", { zone: "A", usedByMatches: true }),
  storedPair(11, "caro-sosa", "dani-gil", { zone: "A", usedByMatches: true }),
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
    expect(view.bar).toBeUndefined();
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
      view: { finishProblems: ["Tercera quedaría sin final."] },
    });
    expect(writes(matches.calls)).toEqual([]);
  });

  it("corrects a match's date to a past day and its sides, keeping its result", async () => {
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

    expect(result).toMatchObject({ kind: "redirect" });
    expect(writes(matches.calls)).toEqual(["update t 2 at 1 (finished s0)"]);
    expect(matches.rows.find(row => row.id === 2)).toMatchObject({
      scheduledAt: "2026-11-08T13:00",
      sideA: CARO_DANI,
      sideB: ANA_BETO,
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
        post("/admin/torneos/t/parejas/10", {
          categoryId: "tercera",
          player1: "Ana Díaz",
          player2: "Beto Paz",
          zone: "B",
        }),
        { pairId: "10" }
      )
    );

    expect(result).toMatchObject({ kind: "redirect" });
    expect(writes(pairs.calls)).toEqual(["update t 10 (finished s0)"]);
    expect(pairs.rows.find(row => row.id === 10)?.zone).toBe("B");
  });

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
