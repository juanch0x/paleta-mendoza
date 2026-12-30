import { describe, expect, it } from "vitest";

import { forgottenMatches } from "../../domain/forgotten-matches";
import { RESULT_MESSAGES } from "../../domain/result-entry";
import type {
  MatchAdminEntry,
  MatchListFacts,
  TournamentAdminRecord,
  TournamentAdminRepository,
} from "../../data/repositories/types";
import { fakeMatches, storedMatch } from "../../tests/fake-matches";
import { fakePairs } from "../../tests/fake-pairs";
import {
  FRAGMENT_HEADER,
  FRAGMENT_VALUE,
  matchResultPage,
  MISSING_SIDES,
  nextToLoad,
  RESULT_ACTION_FIELD,
  RESULT_ACTIONS,
  returnAfterResult,
  SEEN_SIDE_FIELDS,
  setFieldName,
  type ResultPageView,
} from "./match-result";
import type { MatchFilters } from "./tournament-matches";
import type { PageResult, Panel } from "./tournaments";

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
  status: "in_progress",
  scoring: { bestOf: 3, targets: [12, 12, 7] },
  hasResults: false,
  operatorIds: [],
  delayMinutes: null,
  notice: null,
  noticeUpdatedAt: null,
  ...overrides,
});

const ANA_BETO = { pairId: 10, name: "Ana Díaz / Beto Paz" };
const CARO_DANI = { pairId: 11, name: "Caro Sosa / Dani Gil" };
const ready = (id: number, overrides: Partial<MatchAdminEntry> = {}) =>
  storedMatch(id, { sideA: ANA_BETO, sideB: CARO_DANI, ...overrides });

/**
 * Saturday 13: 1 at 18:30, 2 at 19:00 (with a result), 3 at 20:00 with an
 * empty side, 4 at 21:00. Sunday 14: 5 at 10:00 in Cuarta. Today is Sunday
 * in Mendoza, so every Saturday match without a result misses it.
 */
const FIXTURE: MatchAdminEntry[] = [
  ready(1, { scheduledAt: "2027-02-13T18:30" }),
  ready(2, {
    scheduledAt: "2027-02-13T19:00",
    sets: [
      [12, 8],
      [12, 10],
    ],
  }),
  storedMatch(3, { scheduledAt: "2027-02-13T20:00", sideA: ANA_BETO }),
  ready(4, { scheduledAt: "2027-02-13T21:00" }),
  ready(5, {
    categoryId: "cuarta",
    stageId: "semifinal",
    zone: null,
    scheduledAt: "2027-02-14T10:00",
    sideA: { pairId: 20, name: "Eva Ruiz / Ana Díaz" },
    sideB: { pairId: 21, name: "Fede Luna / Gabi Mar" },
  }),
];

/** The fixture as the lean list read (`facts`) returns it. */
const FACTS: MatchListFacts[] = FIXTURE.map(m => ({
  id: m.id,
  number: m.number,
  categoryId: m.categoryId,
  scheduledAt: m.scheduledAt,
  sets: m.sets,
  ready: m.sideA !== null && m.sideB !== null,
}));

function setup(
  matches: MatchAdminEntry[] = FIXTURE,
  record: TournamentAdminRecord = tournament(),
  panel: Panel = admin
) {
  const store = fakeMatches(matches);
  const pairs = fakePairs();
  const reads: string[] = [];
  const tournaments = {
    async get(slug: string) {
      reads.push(`tournament ${slug}`);
      return slug === record.slug ? record : undefined;
    },
  } as TournamentAdminRepository;
  const options = (request: Request, matchId: string) => ({
    panel,
    request,
    slug: "t",
    matchId,
    tournaments,
    clubs: { list: async () => [] },
    pairs: pairs.repository,
    matches: store.repository,
    today: "2027-02-14",
    // Sunday 12:00 in Mendoza.
    now: new Date("2027-02-14T15:00:00Z"),
    log: () => {},
  });
  return { store, pairs, reads, options };
}

const get = (path: string) => new Request(`${ORIGIN}${path}`);
const post = (
  path: string,
  fields: Record<string, string>,
  headers: Record<string, string> = {}
) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    body: new URLSearchParams(fields),
    headers,
  });

/**
 * The form fields of a result, with what the form saw of the match (its
 * pairs default to Ana Díaz / Beto Paz and Caro Sosa / Dani Gil, 10 and 11).
 */
const resultFields = (
  sets: [string, string][],
  seen: {
    version: number;
    updatedAt?: string;
    number: number;
    sides?: [number, number];
  },
  extra: Record<string, string> = {}
): Record<string, string> => ({
  seenVersion: String(seen.version),
  seenUpdatedAt: seen.updatedAt ?? "",
  seenNumber: String(seen.number),
  [SEEN_SIDE_FIELDS.a]: String(seen.sides?.[0] ?? 10),
  [SEEN_SIDE_FIELDS.b]: String(seen.sides?.[1] ?? 11),
  ...Object.fromEntries(
    sets.flatMap(([a, b], index) => [
      [setFieldName(index, "a"), a],
      [setFieldName(index, "b"), b],
    ])
  ),
  ...extra,
});

const writes = (calls: string[]) =>
  calls.filter(call =>
    /^(saveResult|clearResult|update|create|delete)/.test(call)
  );

type FormView = Extract<ResultPageView, { step: "form" }>;
const formOf = (result: PageResult<ResultPageView>): FormView => {
  if (result.kind !== "render" || !("step" in result.view))
    throw new Error(`not a view: ${result.kind}`);
  if (result.view.step !== "form") throw new Error(result.view.step);
  return result.view;
};
const locationOf = (result: PageResult<ResultPageView>) => {
  if (result.kind !== "redirect")
    throw new Error(`not a redirect: ${result.kind}`);
  return result.location;
};

const PATH = "/admin/torneos/t/partidos/1/resultado";

describe("matchResultPage", () => {
  describe("the screen", () => {
    it("shows the scoreboard with each pair's players and the card's badges, reading only the tournament and the match", async () => {
      const { store, reads, options } = setup();

      const view = formOf(
        await matchResultPage(options(get(`${PATH}?dia=2027-02-13`), "1"))
      );

      expect(view).toMatchObject({
        sides: ["Ana Díaz / Beto Paz", "Caro Sosa / Dani Gil"],
        players: [
          ["Ana Díaz", "Beto Paz"],
          ["Caro Sosa", "Dani Gil"],
        ],
        when: "Sáb 13 feb · 18:30",
        category: "Tercera",
        stage: "Zona A",
        bestOf: 3,
        targets: [12, 12, 7],
        values: [
          { a: "", b: "" },
          { a: "", b: "" },
          { a: "", b: "" },
        ],
        hasResult: false,
        seen: { version: 1, updatedAt: "", number: 1 },
        edit: "/admin/torneos/t/partidos/1?dia=2027-02-13",
        back: "/admin/torneos/t/partidos?dia=2027-02-13#partido-1",
        action: `${PATH}?dia=2027-02-13`,
      });
      expect(reads).toEqual(["tournament t"]);
      expect(store.calls).toEqual(["get t 1"]);
    });

    it("shows a stored result to correct, with Borrar resultado", async () => {
      const { options } = setup();

      const view = formOf(
        await matchResultPage(
          options(get("/admin/torneos/t/partidos/2/resultado"), "2")
        )
      );

      expect(view.values).toEqual([
        { a: "12", b: "8" },
        { a: "12", b: "10" },
        { a: "", b: "" },
      ]);
      expect(view.hasResult).toBe(true);
    });

    it("offers no result form for a match with an empty side, only Faltan las parejas and the edit link", async () => {
      const { store, options } = setup();

      const result = await matchResultPage(
        options(get("/admin/torneos/t/partidos/3/resultado"), "3")
      );
      expect(result).toMatchObject({
        kind: "render",
        status: 200,
        view: {
          step: "no-sides",
          sides: ["Ana Díaz / Beto Paz", "A definir"],
          edit: "/admin/torneos/t/partidos/3",
        },
      });
      expect(MISSING_SIDES).toContain("Faltan las parejas");

      const posted = await matchResultPage(
        options(
          post(
            "/admin/torneos/t/partidos/3/resultado",
            resultFields(
              [
                ["12", "1"],
                ["12", "1"],
              ],
              { version: 1, number: 3 }
            )
          ),
          "3"
        )
      );
      expect(posted).toMatchObject({ status: 409, view: { step: "no-sides" } });
      expect(writes(store.calls)).toEqual([]);
    });

    it("is refused to an assigned operator once finished, and to one not assigned, after reading only the tournament", async () => {
      const finished = setup(
        FIXTURE,
        tournament({ status: "finished", operatorIds: ["u2"] }),
        operator
      );
      expect(await matchResultPage(finished.options(get(PATH), "1"))).toEqual({
        kind: "forbidden",
      });
      expect(finished.reads).toEqual(["tournament t"]);
      expect(finished.store.calls).toEqual([]);

      const asOperator = setup(
        FIXTURE,
        tournament({ operatorIds: ["otro"] }),
        operator
      );
      expect(await matchResultPage(asOperator.options(get(PATH), "1"))).toEqual(
        { kind: "forbidden" }
      );
      expect(asOperator.reads).toEqual(["tournament t"]);
      expect(asOperator.store.calls).toEqual([]);
    });

    it.each(["draft", "in_progress"] as const)(
      "lets an assigned operator load a result in %s, recorded as theirs",
      async status => {
        const { store, options } = setup(
          FIXTURE,
          tournament({ status, operatorIds: ["u2"] }),
          operator
        );

        const result = await matchResultPage(
          options(
            post(
              PATH,
              resultFields(
                [
                  ["12", "8"],
                  ["12", "10"],
                  ["", ""],
                ],
                { version: 1, number: 1 }
              )
            ),
            "1"
          )
        );

        expect(result).toMatchObject({ kind: "redirect" });
        expect(store.written).toEqual([{ id: 1, updatedBy: "u2" }]);
      }
    );

    it("refuses an assigned operator's result once the tournament finished, writing nothing", async () => {
      const { store, options } = setup(
        FIXTURE,
        tournament({ status: "finished", operatorIds: ["u2"] }),
        operator
      );

      expect(
        await matchResultPage(
          options(
            post(
              PATH,
              resultFields(
                [
                  ["12", "8"],
                  ["12", "10"],
                  ["", ""],
                ],
                { version: 1, number: 1 }
              )
            ),
            "1"
          )
        )
      ).toEqual({ kind: "forbidden" });
      expect(store.calls).toEqual([]);
      expect(store.written).toEqual([]);
    });

    it("answers not found for an unknown match", async () => {
      const { options } = setup();
      expect(
        await matchResultPage(
          options(get("/admin/torneos/t/partidos/9/resultado"), "9")
        )
      ).toEqual({ kind: "not-found" });
    });
  });

  describe("saving", () => {
    it("saves 12-8 12-10 without a third set, records who, and goes back to the filtered list at the next match to load", async () => {
      const { store, reads, options } = setup();

      const result = await matchResultPage(
        options(
          post(
            `${PATH}?dia=2027-02-13`,
            resultFields(
              [
                ["12", "8"],
                ["12", "10"],
                ["", ""],
              ],
              { version: 1, number: 1 }
            )
          ),
          "1"
        )
      );

      // 2 has a result and 3 misses a pair: 4 is next.
      expect(locationOf(result)).toBe(
        "/admin/torneos/t/partidos?dia=2027-02-13&partido=resultado#partido-4"
      );
      expect(store.rows.find(r => r.id === 1)).toMatchObject({
        sets: [
          [12, 8],
          [12, 10],
        ],
        version: 2,
      });
      expect(store.written).toEqual([{ id: 1, updatedBy: "u1" }]);
      expect(reads).toEqual(["tournament t"]);
      expect(store.calls).toEqual([
        "get t 1",
        "saveResult t 1 at 1",
        "facts t",
      ]);
    });

    it("refuses a split result without its third set, next to that set, and accepts 7-5 there", async () => {
      const { store, options } = setup();
      const seen = { version: 1, number: 1 };

      const missing = formOf(
        await matchResultPage(
          options(
            post(
              PATH,
              resultFields(
                [
                  ["12", "8"],
                  ["8", "12"],
                  ["", ""],
                ],
                seen
              )
            ),
            "1"
          )
        )
      );
      expect(missing.errors).toEqual([
        { set: 3, message: RESULT_MESSAGES.missing },
      ]);
      expect(missing.values[1]).toEqual({ a: "8", b: "12" });
      expect(writes(store.calls)).toEqual([]);

      const saved = await matchResultPage(
        options(
          post(
            PATH,
            resultFields(
              [
                ["12", "8"],
                ["8", "12"],
                ["7", "5"],
              ],
              seen
            )
          ),
          "1"
        )
      );
      expect(saved.kind).toBe("redirect");
      expect(store.rows.find(r => r.id === 1)?.sets).toEqual([
        [12, 8],
        [8, 12],
        [7, 5],
      ]);
    });

    it.each([
      [
        "a set that does not end at its target",
        [
          ["11", "9"],
          ["12", "3"],
        ],
        1,
        RESULT_MESSAGES.target(12),
      ],
      [
        "a tie",
        [
          ["12", "8"],
          ["12", "12"],
        ],
        2,
        RESULT_MESSAGES.tie,
      ],
      [
        "a third set after a 2-0",
        [
          ["12", "8"],
          ["12", "3"],
          ["7", "5"],
        ],
        3,
        RESULT_MESSAGES.extra,
      ],
      [
        "an incomplete set",
        [
          ["12", "8"],
          ["12", ""],
        ],
        2,
        RESULT_MESSAGES.half,
      ],
    ] as const)(
      "refuses %s with a plain message, and writes nothing",
      async (_, sets, set, message) => {
        const { store, options } = setup();

        const result = await matchResultPage(
          options(
            post(
              PATH,
              resultFields(sets.map(s => [...s]) as [string, string][], {
                version: 1,
                number: 1,
              })
            ),
            "1"
          )
        );

        expect(result).toMatchObject({ kind: "render", status: 422 });
        expect(formOf(result).errors).toEqual([{ set, message }]);
        expect(writes(store.calls)).toEqual([]);
      }
    );

    it("refuses an incomplete result posted straight to it, with no form around it", async () => {
      const { store, options } = setup();

      const result = await matchResultPage(
        options(
          post(PATH, { seenVersion: "1", seenNumber: "1", set1a: "12" }),
          "1"
        )
      );

      expect(result).toMatchObject({ kind: "render", status: 422 });
      expect(writes(store.calls)).toEqual([]);
    });

    it("validates a tournament with another scoring against its own targets", async () => {
      const { store, options } = setup(
        FIXTURE,
        tournament({ scoring: { bestOf: 5, targets: [6, 6, 6, 6, 10] } })
      );
      const seen = { version: 1, number: 1 };

      const federation = await matchResultPage(
        options(
          post(
            PATH,
            resultFields(
              [
                ["12", "8"],
                ["12", "10"],
              ],
              seen
            )
          ),
          "1"
        )
      );
      expect(formOf(federation).errors[0]).toEqual({
        set: 1,
        message: RESULT_MESSAGES.target(6),
      });

      const own = await matchResultPage(
        options(
          post(
            PATH,
            resultFields(
              [
                ["6", "2"],
                ["6", "3"],
                ["6", "4"],
              ],
              seen
            )
          ),
          "1"
        )
      );
      expect(own.kind).toBe("redirect");
      expect(writes(store.calls)).toEqual(["saveResult t 1 at 1"]);
    });

    it("accepts a walkover as 12-0 12-0 with its note, and it counts as played", async () => {
      const { store, options } = setup();

      await matchResultPage(
        options(
          post(
            PATH,
            resultFields(
              [
                ["12", "0"],
                ["12", "0"],
              ],
              { version: 1, number: 1 },
              {
                note: "  W.O.: Caro Sosa no se presentó ",
              }
            )
          ),
          "1"
        )
      );

      expect(store.rows.find(r => r.id === 1)).toMatchObject({
        sets: [
          [12, 0],
          [12, 0],
        ],
        note: "W.O.: Caro Sosa no se presentó",
      });
    });

    it("refuses a note that is too long", async () => {
      const { store, options } = setup();
      const result = await matchResultPage(
        options(
          post(
            PATH,
            resultFields(
              [
                ["12", "0"],
                ["12", "0"],
              ],
              { version: 1, number: 1 },
              { note: "x".repeat(201) }
            )
          ),
          "1"
        )
      );
      expect(formOf(result).noteError).toBeDefined();
      expect(writes(store.calls)).toEqual([]);
    });

    it("shows the second of two users the first one's result and the message, and overwrites nothing", async () => {
      const { store, options } = setup();
      const opened = { version: 1, number: 1 };

      await matchResultPage(
        options(
          post(
            PATH,
            resultFields(
              [
                ["12", "8"],
                ["12", "10"],
              ],
              opened
            )
          ),
          "1"
        )
      );
      const second = await matchResultPage(
        options(
          post(
            PATH,
            resultFields(
              [
                ["12", "3"],
                ["12", "4"],
              ],
              opened
            )
          ),
          "1"
        )
      );

      expect(second).toMatchObject({ kind: "render", status: 409 });
      const view = formOf(second);
      expect(view.conflict).toEqual({ result: "12-8, 12-10" });
      // What the second user typed stays, on the version stored now.
      expect(view.values.slice(0, 2)).toEqual([
        { a: "12", b: "3" },
        { a: "12", b: "4" },
      ]);
      expect(view.seen.version).toBe(2);
      expect(store.rows.find(r => r.id === 1)?.sets).toEqual([
        [12, 8],
        [12, 10],
      ]);
      expect(writes(store.calls)).toEqual(["saveResult t 1 at 1"]);
    });

    it("shows a conflict when the store refuses the guarded write, reading the match again", async () => {
      const { store, options } = setup();
      store.state.answer = "not-editable";

      const result = await matchResultPage(
        options(
          post(
            PATH,
            resultFields(
              [
                ["12", "8"],
                ["12", "10"],
              ],
              { version: 1, number: 1 }
            )
          ),
          "1"
        )
      );

      expect(result).toMatchObject({ kind: "render", status: 409 });
      expect(formOf(result).conflict).toEqual({});
      expect(store.calls).toEqual([
        "get t 1",
        "saveResult t 1 at 1",
        "get t 1",
      ]);
    });

    it("keeps what was typed when the save fails", async () => {
      const { store, options } = setup();
      store.state.fails = false;
      const repository = store.repository;
      repository.saveResult = async () => {
        throw new Error("D1_ERROR: network connection lost");
      };

      const result = await matchResultPage(
        options(
          post(
            PATH,
            resultFields(
              [
                ["12", "8"],
                ["12", "10"],
              ],
              { version: 1, number: 1 }
            )
          ),
          "1"
        )
      );

      expect(result).toMatchObject({ kind: "render", status: 503 });
      expect(formOf(result)).toMatchObject({
        failure: "save",
        values: [
          { a: "12", b: "8" },
          { a: "12", b: "10" },
          { a: "", b: "" },
        ],
      });
    });
  });

  describe("loading many results in a row", () => {
    it("lands at the top with the notice when no match is left to load after the saved one", async () => {
      const { options } = setup();

      const result = await matchResultPage(
        options(
          post(
            "/admin/torneos/t/partidos/4/resultado?dia=2027-02-13",
            resultFields(
              [
                ["12", "1"],
                ["12", "1"],
              ],
              { version: 1, number: 4 }
            )
          ),
          "4"
        )
      );

      expect(locationOf(result)).toBe(
        "/admin/torneos/t/partidos?dia=2027-02-13&partido=resultado-ultimo"
      );
    });

    it("keeps Día = Sábado and Falta resultado through ten results in a row, each time at the next one", async () => {
      // Eleven matches of Saturday, a past day, all with both pairs.
      const saturday = Array.from({ length: 11 }, (_, index) =>
        ready(index + 1, {
          scheduledAt: `2027-02-13T${String(9 + index).padStart(2, "0")}:00`,
        })
      );
      const { options } = setup(saturday);
      const query = "?dia=2027-02-13&falta=si";

      let id = 1;
      const landed: string[] = [];
      for (let saved = 0; saved < 10; saved++) {
        const location = locationOf(
          await matchResultPage(
            options(
              post(
                `/admin/torneos/t/partidos/${id}/resultado${query}`,
                resultFields(
                  [
                    ["12", "3"],
                    ["12", "4"],
                  ],
                  { version: 1, number: id }
                )
              ),
              String(id)
            )
          )
        );
        landed.push(location);
        expect(location.startsWith(`/admin/torneos/t/partidos${query}&`)).toBe(
          true
        );
        id = Number(location.split("#partido-")[1]);
      }

      expect(landed[0]).toBe(
        `/admin/torneos/t/partidos${query}&partido=resultado#partido-2`
      );
      expect(id).toBe(11);
    });

    it("picks the next match by date and time in the filtered list, skipping those with a result or a missing pair", () => {
      const forgotten = forgottenMatches(FACTS, "2027-02-14");
      const next = (filters: MatchFilters, savedId: number) =>
        nextToLoad(FACTS, filters, savedId, forgotten);
      expect(next({}, 1)).toBe(4);
      expect(next({}, 4)).toBe(5);
      expect(next({ day: "2027-02-13" }, 4)).toBeUndefined();
      expect(next({ categoryId: "cuarta" }, 1)).toBe(5);
      // Falta resultado: only the forgotten ones; Sunday is today.
      expect(next({ missing: true }, 1)).toBe(4);
      expect(next({ missing: true }, 4)).toBeUndefined();
    });

    it("writes the return with every filter kept", () => {
      expect(
        returnAfterResult("t", { day: "todos", categoryId: "tercera" }, 7)
      ).toBe(
        "/admin/torneos/t/partidos?dia=todos&categoria=tercera&partido=resultado#partido-7"
      );
    });
  });

  describe("Borrar resultado", () => {
    const PATH2 =
      "/admin/torneos/t/partidos/2/resultado?dia=2027-02-13&falta=si";
    const seen2 = { version: 1, number: 2 };

    it("asks for a confirmation first, writing nothing", async () => {
      const { store, options } = setup();

      const result = await matchResultPage(
        options(
          post(
            PATH2,
            resultFields([], seen2, {
              [RESULT_ACTION_FIELD]: RESULT_ACTIONS.clear,
            })
          ),
          "2"
        )
      );

      expect(result).toMatchObject({
        kind: "render",
        status: 200,
        view: {
          step: "confirm-clear",
          result: "12-8, 12-10",
          seen: { version: 1 },
        },
      });
      expect(writes(store.calls)).toEqual([]);
    });

    it("clears the result once confirmed: the match is scheduled again and kept", async () => {
      const { store, options } = setup();

      const result = await matchResultPage(
        options(
          post(
            PATH2,
            resultFields([], seen2, {
              [RESULT_ACTION_FIELD]: RESULT_ACTIONS.confirmClear,
            })
          ),
          "2"
        )
      );

      // Of a past day and without a result again: it passes Falta resultado.
      expect(locationOf(result)).toBe(
        "/admin/torneos/t/partidos?dia=2027-02-13&falta=si&partido=resultado-borrado#partido-2"
      );
      expect(store.rows.find(r => r.id === 2)).toMatchObject({
        sets: null,
        version: 2,
      });
      expect(store.written).toEqual([{ id: 2, updatedBy: "u1" }]);
    });

    it("clears nothing when the match changed since the confirmation", async () => {
      const { store, options } = setup();

      const result = await matchResultPage(
        options(
          post(
            PATH2,
            resultFields(
              [],
              { version: 0, number: 2 },
              {
                [RESULT_ACTION_FIELD]: RESULT_ACTIONS.confirmClear,
              }
            )
          ),
          "2"
        )
      );

      expect(result).toMatchObject({ kind: "render", status: 409 });
      expect(formOf(result).conflict).toEqual({
        result: "12-8, 12-10",
        clearing: true,
      });
      expect(writes(store.calls)).toEqual([]);
    });
  });

  describe("the dialog (with JavaScript)", () => {
    const fragment = { [FRAGMENT_HEADER]: FRAGMENT_VALUE };

    it("answers the saved card, its day chip, the toggle and the next match instead of a redirect", async () => {
      const { store, options } = setup();

      const result = await matchResultPage(
        options(
          post(
            `${PATH}?dia=2027-02-13&falta=si`,
            resultFields(
              [
                ["12", "8"],
                ["12", "10"],
              ],
              { version: 1, number: 1 }
            ),
            fragment
          ),
          "1"
        )
      );

      expect(result).toMatchObject({
        kind: "render",
        status: 200,
        view: {
          step: "saved",
          outcome: "saved",
          card: {
            id: 1,
            result: "12-8, 12-10",
            missingResult: false,
            edit: {
              kind: "link",
              href: "/admin/torneos/t/partidos/1/resultado?dia=2027-02-13&falta=si",
            },
          },
          // Falta resultado is on: the saved match leaves the list.
          listed: [3, 4],
          // 3 (missing a pair) and 4 still miss theirs on Saturday.
          forgotten: [3, 4],
          days: [
            { day: "2027-02-13", missingResult: true },
            { day: "2027-02-14", missingResult: false },
          ],
          missing: { label: "Falta resultado (2)", pressed: true },
          next: 4,
          list: "/admin/torneos/t/partidos?dia=2027-02-13&falta=si&partido=resultado#partido-4",
        },
      });
      expect(store.calls).toEqual([
        "get t 1",
        "saveResult t 1 at 1",
        "facts t",
        "get t 1",
      ]);
    });

    it("turns the day's red dot off and the toggle away when the last forgotten match gets its result", async () => {
      const { options } = setup([
        ready(1, { scheduledAt: "2027-02-13T18:30" }),
        ready(2, { scheduledAt: "2027-02-16T18:30" }),
      ]);

      const result = await matchResultPage(
        options(
          post(
            PATH,
            resultFields(
              [
                ["12", "8"],
                ["12", "10"],
              ],
              { version: 1, number: 1 }
            ),
            fragment
          ),
          "1"
        )
      );

      if (
        result.kind !== "render" ||
        !("step" in result.view) ||
        result.view.step !== "saved"
      )
        throw new Error("not saved");
      expect(result.view.days.map(d => d.missingResult)).toEqual([
        false,
        false,
      ]);
      expect(result.view.forgotten).toEqual([]);
      expect(result.view.missing).toBeUndefined();
      expect(result.view.listed).toEqual([1, 2]);
      expect(result.view.next).toBe(2);
    });

    describe.each(["federation", "evento"] as const)(
      "the other matches (%s)",
      kind => {
        const section = kind === "evento" ? "eventos" : "torneos";
        const base = `/admin/${section}/t/partidos`;
        /** Sunday 14, today: 1 at 09:00, 2 at 10:00 in Cuarta, 3 at 11:00. */
        const sunday = (sets: MatchAdminEntry["sets"]) => [
          ready(1, { scheduledAt: "2027-02-14T09:00" }),
          ready(2, { scheduledAt: "2027-02-14T10:00", categoryId: "cuarta" }),
          ready(3, { scheduledAt: "2027-02-14T11:00", sets }),
        ];
        const scoring = { bestOf: 3, targets: [12, 12, 7] };
        const record: TournamentAdminRecord = {
          ...tournament({ kind }),
          ...(kind === "evento" && {
            scoring: undefined,
            categoryScorings: { tercera: scoring, cuarta: scoring },
          }),
        };
        const send = async (
          matches: MatchAdminEntry[],
          fields: Record<string, string>,
          query = ""
        ) => {
          const { store, options } = setup(matches, record);
          const result = await matchResultPage(
            options(post(`${base}/3/resultado${query}`, fields, fragment), "3")
          );
          if (
            result.kind !== "render" ||
            !("step" in result.view) ||
            result.view.step !== "saved"
          )
            throw new Error(`not saved: ${JSON.stringify(result)}`);
          // One lean read of the list, whatever it changes.
          expect(store.calls.filter(c => /^(list|facts)/.test(c))).toEqual([
            "facts t",
          ]);
          return result.view;
        };
        const twoSets: [string, string][] = [
          ["12", "8"],
          ["12", "10"],
        ];

        it("get marked by a later result, in any category, on the cards, the day and the count", async () => {
          const view = await send(
            sunday(null),
            resultFields(twoSets, { version: 1, number: 3 })
          );

          expect(view.forgotten).toEqual([1, 2]);
          expect(view.listed).toEqual([1, 2, 3]);
          expect(view.days).toMatchObject([
            { day: "2027-02-14", missingResult: true },
          ]);
          expect(view.missing).toMatchObject({ count: 2, pressed: false });
          expect(view.card?.missingResult).toBe(false);
        });

        it("are unmarked when the later result is cleared", async () => {
          const view = await send(
            sunday([
              [12, 8],
              [12, 10],
            ]),
            resultFields(
              [],
              { version: 1, number: 3 },
              { [RESULT_ACTION_FIELD]: RESULT_ACTIONS.confirmClear }
            )
          );

          expect(view.outcome).toBe("cleared");
          expect(view.forgotten).toEqual([]);
          expect(view.days).toMatchObject([{ missingResult: false }]);
          expect(view.missing).toBeUndefined();
          expect(view.card?.missingResult).toBe(false);
        });

        it("come out right from a retry of a save that had already landed", async () => {
          const view = await send(
            sunday([
              [12, 8],
              [12, 10],
            ]),
            resultFields(twoSets, { version: 0, number: 3 })
          );

          expect(view.forgotten).toEqual([1, 2]);
        });
      }
    );

    it("goes on to the next match to load of today with Falta resultado on", async () => {
      const { options } = setup([
        ready(1, { scheduledAt: "2027-02-14T09:00" }),
        ready(2, { scheduledAt: "2027-02-14T10:00" }),
        ready(3, { scheduledAt: "2027-02-14T11:00", sets: [[12, 3]] }),
        ready(4, { scheduledAt: "2027-02-14T12:00" }),
      ]);

      const result = await matchResultPage(
        options(
          post(
            `${PATH}?falta=si`,
            resultFields(
              [
                ["12", "8"],
                ["12", "10"],
              ],
              { version: 1, number: 1 }
            ),
            fragment
          ),
          "1"
        )
      );

      expect(result).toMatchObject({ view: { listed: [2], next: 2 } });
    });

    it("answers the form with its errors when the result is refused, like a plain form", async () => {
      const { options } = setup();

      const result = await matchResultPage(
        options(
          post(
            PATH,
            resultFields(
              [
                ["11", "9"],
                ["12", "3"],
              ],
              { version: 1, number: 1 }
            ),
            fragment
          ),
          "1"
        )
      );

      expect(result).toMatchObject({
        kind: "render",
        status: 422,
        view: { step: "form" },
      });
    });
  });

  describe("the next match to load", () => {
    const none = new Set<number>();
    const fact = (
      id: number,
      scheduledAt: string | null,
      overrides: Partial<MatchListFacts> = {}
    ): MatchListFacts => ({
      id,
      number: id,
      categoryId: "tercera",
      scheduledAt,
      sets: null,
      ready: true,
      ...overrides,
    });

    it("orders matches at the same time by number", () => {
      const same = [
        fact(3, "2027-02-13T18:30", { number: 2 }),
        fact(1, "2027-02-13T18:30", { number: 1 }),
        fact(2, "2027-02-13T18:30", { number: 3 }),
      ];
      expect(nextToLoad(same, {}, 1, none)).toBe(3);
      expect(nextToLoad(same, {}, 3, none)).toBe(2);
    });

    it("goes on to the undated matches after the last dated one", () => {
      const list = [fact(1, "2027-02-13T18:30"), fact(2, null)];
      expect(nextToLoad(list, {}, 1, none)).toBe(2);
      expect(nextToLoad(list, {}, 2, none)).toBeUndefined();
    });

    it("never goes back to an earlier pending match when one is saved out of order", () => {
      const list = [
        fact(1, "2027-02-13T18:30"),
        fact(2, "2027-02-13T19:00"),
        fact(3, "2027-02-13T20:00"),
      ];
      expect(nextToLoad(list, {}, 2, none)).toBe(3);
      expect(nextToLoad(list, {}, 3, none)).toBeUndefined();
    });
  });

  describe("retries and refusals", () => {
    const fragment = { [FRAGMENT_HEADER]: FRAGMENT_VALUE };
    const twelveEight = (
      seen = { version: 1, number: 1 },
      headers: Record<string, string> = {},
      path = `${PATH}?dia=2027-02-13`
    ) =>
      post(
        path,
        resultFields(
          [
            ["12", "8"],
            ["12", "10"],
          ],
          seen
        ),
        headers
      );

    it("treats a retry of a save that already landed as the same success, writing once", async () => {
      const { store, options } = setup();

      const first = await matchResultPage(options(twelveEight(), "1"));
      // The answer was lost; the same form is sent again, still at version 1.
      const again = await matchResultPage(options(twelveEight(), "1"));

      expect(locationOf(again)).toBe(locationOf(first));
      expect(writes(store.calls)).toEqual(["saveResult t 1 at 1"]);
    });

    it("treats a retry on the dialog as the same success too, with the card and the next match", async () => {
      const { store, options } = setup();

      await matchResultPage(options(twelveEight(undefined, fragment), "1"));
      const again = await matchResultPage(
        options(twelveEight(undefined, fragment), "1")
      );

      expect(again).toMatchObject({
        kind: "render",
        status: 200,
        view: {
          step: "saved",
          outcome: "saved",
          card: { id: 1, result: "12-8, 12-10" },
          next: 4,
        },
      });
      expect(writes(store.calls)).toEqual(["saveResult t 1 at 1"]);
    });

    it("treats a save the store refused as a success when what is stored is what was posted", async () => {
      const { store, options } = setup();
      // The write landed, but its answer says otherwise (a lost reply that
      // the connection retried): the stored match is what was posted.
      const repository = store.repository;
      const save = repository.saveResult.bind(repository);
      repository.saveResult = async result => {
        await save(result);
        return "not-editable";
      };

      const result = await matchResultPage(options(twelveEight(), "1"));

      expect(locationOf(result)).toBe(
        "/admin/torneos/t/partidos?dia=2027-02-13&partido=resultado#partido-4"
      );
    });

    it("shows a conflict when correcting a result someone else changed meanwhile", async () => {
      const { store, options } = setup();
      const PATH2 = "/admin/torneos/t/partidos/2/resultado?dia=2027-02-13";

      const result = await matchResultPage(
        options(
          post(
            PATH2,
            resultFields(
              [
                ["12", "3"],
                ["12", "4"],
              ],
              { version: 0, number: 2 }
            )
          ),
          "2"
        )
      );

      expect(result).toMatchObject({ kind: "render", status: 409 });
      const view = formOf(result);
      expect(view.conflict).toEqual({ result: "12-8, 12-10" });
      expect(view.values.slice(0, 2)).toEqual([
        { a: "12", b: "3" },
        { a: "12", b: "4" },
      ]);
      expect(view.seen.version).toBe(1);
      expect(writes(store.calls)).toEqual([]);
    });

    it("treats clearing a match that has no result left as done, writing nothing", async () => {
      const { store, options } = setup();
      const clear = (headers: Record<string, string> = {}) =>
        post(
          `${PATH}?dia=2027-02-13`,
          resultFields(
            [],
            { version: 0, number: 1 },
            {
              [RESULT_ACTION_FIELD]: RESULT_ACTIONS.confirmClear,
            }
          ),
          headers
        );

      expect(locationOf(await matchResultPage(options(clear(), "1")))).toBe(
        "/admin/torneos/t/partidos?dia=2027-02-13&partido=resultado-borrado#partido-1"
      );
      expect(
        await matchResultPage(options(clear(fragment), "1"))
      ).toMatchObject({
        kind: "render",
        status: 200,
        view: { step: "saved", outcome: "cleared", card: { id: 1 } },
      });
      expect(writes(store.calls)).toEqual([]);
    });

    it("shows what is stored now when the store refuses a clear", async () => {
      const { store, options } = setup();
      store.state.answer = "not-editable";

      const result = await matchResultPage(
        options(
          post(
            "/admin/torneos/t/partidos/2/resultado",
            resultFields(
              [],
              { version: 1, number: 2 },
              {
                [RESULT_ACTION_FIELD]: RESULT_ACTIONS.confirmClear,
              }
            )
          ),
          "2"
        )
      );

      expect(result).toMatchObject({ kind: "render", status: 409 });
      expect(formOf(result).conflict).toEqual({
        result: "12-8, 12-10",
        clearing: true,
      });
      expect(store.calls).toEqual([
        "get t 2",
        "clearResult t 2 at 1",
        "get t 2",
      ]);
    });

    it("writes the result only against the scoring it was checked with", async () => {
      const { store, options } = setup();
      const written: unknown[] = [];
      const repository = store.repository;
      const save = repository.saveResult.bind(repository);
      repository.saveResult = async result => {
        written.push(result.scoring);
        return save(result);
      };

      await matchResultPage(options(twelveEight(), "1"));

      expect(written).toEqual([{ bestOf: 3, targets: [12, 12, 7] }]);
    });

    it("logs a failed write by action, tournament, match and error code, never its message", async () => {
      const { store, options } = setup();
      const logs: string[] = [];
      store.repository.saveResult = async () => {
        throw new Error("D1_ERROR: network connection lost for Ana Díaz");
      };

      await matchResultPage({
        ...options(twelveEight(), "1"),
        log: message => logs.push(message),
      });

      expect(logs).toEqual([
        "Tournaments admin: save result failed (tournament t, match 1, Error, D1_ERROR).",
      ]);
    });

    describe("a retry counts as done only on the same match", () => {
      /** Match 1 after the first save landed, at version 2. */
      const landed = (overrides: Partial<MatchAdminEntry> = {}) =>
        ready(1, {
          scheduledAt: "2027-02-13T18:30",
          sets: [
            [12, 8],
            [12, 10],
          ],
          version: 2,
          ...overrides,
        });

      it("shows a conflict when a side was replaced since the form opened", async () => {
        const { store, options } = setup([
          landed({ sideB: { pairId: 12, name: "Fede Luna / Gabi Mar" } }),
        ]);

        const result = await matchResultPage(options(twelveEight(), "1"));

        expect(result).toMatchObject({ kind: "render", status: 409 });
        expect(formOf(result).conflict).toEqual({ result: "12-8, 12-10" });
        expect(writes(store.calls)).toEqual([]);
      });

      it("shows a conflict when the form posted no pairs", async () => {
        const { options } = setup([landed()]);
        const fields = resultFields(
          [
            ["12", "8"],
            ["12", "10"],
          ],
          { version: 1, number: 1 }
        );
        delete fields[SEEN_SIDE_FIELDS.a];
        delete fields[SEEN_SIDE_FIELDS.b];

        const result = await matchResultPage(options(post(PATH, fields), "1"));

        expect(result).toMatchObject({ kind: "render", status: 409 });
        expect(formOf(result).conflict).toBeDefined();
      });

      it("shows Faltan las parejas when the sides were emptied", async () => {
        const { store, options } = setup([landed({ sideB: null })]);

        const result = await matchResultPage(options(twelveEight(), "1"));

        expect(result).toMatchObject({
          kind: "render",
          status: 409,
          view: { step: "no-sides" },
        });
        expect(writes(store.calls)).toEqual([]);
      });

      // An operator's: the admin may still correct a finished tournament
      // (issue 30, finished-tournament.test.ts).
      it("refuses an operator's retry when the tournament was finished in between", async () => {
        const record = tournament({ operatorIds: ["u2"] });
        const { store, options } = setup(FIXTURE, record, operator);
        await matchResultPage(options(twelveEight(), "1"));
        record.status = "finished";

        const again = await matchResultPage(options(twelveEight(), "1"));

        expect(again).toEqual({ kind: "forbidden" });
        expect(writes(store.calls)).toEqual(["saveResult t 1 at 1"]);
      });

      it("refuses, instead of calling it done, an operator's save the store refused after the tournament was finished", async () => {
        const record = tournament({ operatorIds: ["u2"] });
        const { store, options } = setup(FIXTURE, record, operator);
        const repository = store.repository;
        const save = repository.saveResult.bind(repository);
        repository.saveResult = async result => {
          await save(result);
          // Finished right after the write, before this request re-reads.
          record.status = "finished";
          return "not-editable";
        };

        const result = await matchResultPage(options(twelveEight(), "1"));

        expect(result).toEqual({ kind: "forbidden" });
      });

      it("writes nothing for the admin's save without a stamp once the tournament was finished, instead of calling it done", async () => {
        const record = tournament();
        const { store, options } = setup(FIXTURE, record);
        const repository = store.repository;
        const stamps: (string | undefined)[] = [];
        repository.saveResult = async result => {
          stamps.push(result.finishedStamp);
          // Finished between this request's read and its write: the store
          // refuses a write without a stamp to a finished tournament.
          record.status = "finished";
          return "not-editable";
        };

        const result = await matchResultPage(options(twelveEight(), "1"));

        expect(stamps).toEqual([undefined]);
        // The form again, saying the match changed, with what was typed.
        expect(result).toMatchObject({
          kind: "render",
          status: 409,
          view: { step: "form", conflict: {}, hasResult: false },
        });
        expect(store.rows.find(row => row.id === 1)?.sets).toBeNull();
      });

      it("refuses clearing an already cleared match once the tournament is finished", async () => {
        const record = tournament();
        const { store, options } = setup(FIXTURE, record);
        record.status = "finished";

        const result = await matchResultPage(
          options(
            post(
              PATH,
              resultFields(
                [],
                { version: 0, number: 1 },
                {
                  [RESULT_ACTION_FIELD]: RESULT_ACTIONS.confirmClear,
                }
              )
            ),
            "1"
          )
        );

        expect(result).toMatchObject({ kind: "render", status: 409 });
        expect(writes(store.calls)).toEqual([]);
      });

      it("shows a conflict instead of done when clearing a cleared match whose side was replaced", async () => {
        const { store, options } = setup([
          ready(1, {
            scheduledAt: "2027-02-13T18:30",
            sideB: { pairId: 12, name: "Fede Luna / Gabi Mar" },
            version: 3,
          }),
        ]);

        const result = await matchResultPage(
          options(
            post(
              PATH,
              resultFields(
                [],
                { version: 2, number: 1 },
                {
                  [RESULT_ACTION_FIELD]: RESULT_ACTIONS.confirmClear,
                }
              )
            ),
            "1"
          )
        );

        expect(result).toMatchObject({ kind: "render", status: 409 });
        expect(formOf(result).conflict).toMatchObject({ clearing: true });
        expect(writes(store.calls)).toEqual([]);
      });
    });

    it("keeps Falta resultado through two saves in a row on the dialog", async () => {
      const { options } = setup();
      const missing =
        "/admin/torneos/t/partidos/1/resultado?dia=2027-02-13&falta=si";

      const first = await matchResultPage(
        options(twelveEight(undefined, fragment, missing), "1")
      );
      expect(first).toMatchObject({
        view: {
          next: 4,
          list: "/admin/torneos/t/partidos?dia=2027-02-13&falta=si&partido=resultado#partido-4",
        },
      });

      const second = await matchResultPage(
        options(
          post(
            "/admin/torneos/t/partidos/4/resultado?dia=2027-02-13&falta=si",
            resultFields(
              [
                ["12", "1"],
                ["12", "2"],
              ],
              { version: 1, number: 4 }
            ),
            fragment
          ),
          "4"
        )
      );
      expect(second).toMatchObject({
        view: {
          step: "saved",
          card: {
            id: 4,
            edit: {
              href: "/admin/torneos/t/partidos/4/resultado?dia=2027-02-13&falta=si",
            },
          },
          missing: { label: "Falta resultado (1)", pressed: true },
          list: "/admin/torneos/t/partidos?dia=2027-02-13&falta=si&partido=resultado-ultimo",
        },
      });
    });
  });
});
