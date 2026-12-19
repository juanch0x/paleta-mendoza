import { describe, expect, it } from "vitest";

import { MATCH_MESSAGES } from "../../domain/match-validation";
import { PAIR_MESSAGES } from "../../domain/pair-validation";
import type { TournamentKind } from "../../domain/tournament-kind";
import type {
  Category,
  MatchAdminEntry,
  MatchPairOption,
  PairAdminEntry,
  TournamentAdminRecord,
} from "../../data/repositories/types";
import { fakeMatches, storedMatch } from "../../tests/fake-matches";
import { fakePairs, storedPair } from "../../tests/fake-pairs";
import {
  matchResultPage,
  RESULT_ACTION_FIELD,
  RESULT_ACTIONS,
  SEEN_SIDE_FIELDS,
  setFieldName,
  CATEGORY_SCORING_UNREADABLE,
} from "./match-result";
import {
  CONFIRM_REPEAT_FIELD,
  deleteMatchPage,
  editMatchPage,
  matchesPage,
  newMatchPage,
  REFRESH_FIELD,
  REFRESH_VALUE,
  SEEN_FIELDS,
} from "./tournament-matches";
import {
  CONFIRM_RESULTS_FIELD,
  editPairPage,
  newPairPage,
  tournamentCategoryPage,
} from "./tournament-pairs";
import {
  TOURNAMENT_FAILURES,
  type PageResult,
  type Panel,
  type PlayPageOptions,
} from "./tournaments";

// The pairs, matches and results handlers of issues 22 to 24, run on both
// kinds of tournament (issue 37): a federation tournament and an evento,
// each read as the record its route builds (an evento's has `kind` and its
// categories' scorings). The same phase 4 rules hold for both; what differs
// is pinned too: the links stay in each kind's section, a result is checked
// against the match's category's scoring in an evento, and an evento player
// may be in two pairs of one category.

const ORIGIN = "https://paleta.example.com";

const admin: Panel = {
  role: "admin",
  user: { id: "u1", name: "Dueña", email: "owner@example.com", role: "admin" },
};

const TO_21 = { bestOf: 1, targets: [21] };
const BEST_OF_3 = { bestOf: 3, targets: [12, 12, 7] };

/** Per kind: its section, its two categories (A and B) and their scorings. */
type Kind = {
  kind: TournamentKind;
  base: string;
  a: Category;
  b: Category;
  record: (overrides?: Partial<TournamentAdminRecord>) => TournamentAdminRecord;
};

const common = {
  slug: "t",
  clubId: "regatas",
  clubName: "Regatas",
  status: "draft" as const,
  hasResults: false,
  operatorIds: [],
  delayMinutes: null,
  notice: null,
  noticeUpdatedAt: null,
};

const KINDS: Kind[] = [
  {
    kind: "federation",
    base: "/admin/torneos/t",
    a: { id: "tercera", name: "Tercera", sortOrder: 30 },
    b: { id: "cuarta", name: "Cuarta", sortOrder: 40 },
    // One scoring for every category: to 21, as category A's below.
    record: overrides => ({
      ...common,
      name: "Torneo",
      scoring: TO_21,
      ...overrides,
    }),
  },
  {
    kind: "evento",
    base: "/admin/eventos/t",
    a: { id: "100", name: "Núcleo A", sortOrder: 1 },
    b: { id: "101", name: "Núcleo B", sortOrder: 2 },
    // A to 21 in one set; B best of 3 to 12, 12, 7.
    record: overrides => ({
      ...common,
      name: "Evento",
      scoring: undefined,
      kind: "evento",
      categoryScorings: { "100": TO_21, "101": BEST_OF_3 },
      ...overrides,
    }),
  },
];

const ANA_BETO = { pairId: 10, name: "Ana Díaz / Beto Paz" };
const CARO_DANI = { pairId: 11, name: "Caro Sosa / Dani Gil" };

function setup(
  k: Kind,
  data: {
    record?: TournamentAdminRecord;
    pairs?: PairAdminEntry[];
    matches?: MatchAdminEntry[];
    /** The pairs the match form offers. */
    matchPairs?: MatchPairOption[];
    /** The tournament's categories (by default A and B). */
    categories?: Category[];
  } = {}
) {
  const record = data.record ?? k.record();
  const pairs = fakePairs(
    data.pairs ?? [
      storedPair(10, "ana-diaz", "beto-paz", {
        categoryId: k.a.id,
        zone: "A",
      }),
      storedPair(11, "caro-sosa", "dani-gil", {
        categoryId: k.a.id,
        zone: "A",
      }),
    ]
  );
  const options: MatchPairOption[] = data.matchPairs ?? [
    { id: 10, categoryId: k.a.id, name: ANA_BETO.name, zone: "A" },
    { id: 11, categoryId: k.a.id, name: CARO_DANI.name, zone: "A" },
    { id: 20, categoryId: k.b.id, name: "Eva Ruiz / Ana Díaz", zone: null },
    { id: 21, categoryId: k.b.id, name: "Dani Gil / Beto Paz", zone: null },
  ];
  const matches = fakeMatches(
    data.matches ?? [
      storedMatch(1, {
        categoryId: k.a.id,
        scheduledAt: "2027-02-13T18:30",
        sideA: ANA_BETO,
        sideB: CARO_DANI,
      }),
      storedMatch(2, {
        categoryId: k.b.id,
        stageId: "final",
        zone: null,
        scheduledAt: "2027-02-13T20:00",
        sideA: { pairId: 20, name: "Eva Ruiz / Ana Díaz" },
        sideB: { pairId: 21, name: "Dani Gil / Beto Paz" },
      }),
    ],
    options
  );
  const reads: string[] = [];
  const play = (
    request: Request,
    ids: { match?: string; pair?: string; category?: string } = {}
  ): PlayPageOptions => ({
    panel: admin,
    request,
    slug: "t",
    matchId: ids.match,
    pairId: ids.pair,
    categoryId: ids.category,
    tournaments: {
      async get(slug: string) {
        reads.push(`tournament ${slug}`);
        return slug === record.slug ? record : undefined;
      },
    },
    pairs: {
      ...pairs.repository,
      // Each kind's own categories: the official ones, or the evento's.
      categories: async () => data.categories ?? [k.a, k.b],
    },
    matches: matches.repository,
    today: "2027-02-10",
    now: new Date("2027-02-10T15:00:00Z"),
    log: () => {},
  });
  return { pairs, matches, reads, play };
}

const get = (path: string) => new Request(`${ORIGIN}${path}`);
const post = (path: string, fields: Record<string, string>) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    body: new URLSearchParams(fields),
  });

const writes = (calls: string[]) =>
  calls.filter(call =>
    /^(create|update|delete|saveResult|clearResult)/.test(call)
  );

/** A result post for match 1 (version 1, pairs 10 and 11). */
const resultFields = (sets: [string, string][]) => ({
  [SEEN_FIELDS.version]: "1",
  [SEEN_FIELDS.updatedAt]: "",
  [SEEN_FIELDS.number]: "1",
  [SEEN_SIDE_FIELDS.a]: "10",
  [SEEN_SIDE_FIELDS.b]: "11",
  [RESULT_ACTION_FIELD]: RESULT_ACTIONS.save,
  ...Object.fromEntries(
    sets.flatMap(([a, b], index) => [
      [setFieldName(index, "a"), a],
      [setFieldName(index, "b"), b],
    ])
  ),
});

const viewOf = <View>(result: PageResult<View>): View => {
  if (result.kind !== "render") throw new Error(`not a view: ${result.kind}`);
  return result.view;
};

describe.each(KINDS)("the pairs, matches and results of a $kind", k => {
  const matchFields = (overrides: Record<string, string> = {}) => ({
    categoryId: k.a.id,
    stageId: "semifinal",
    zone: "",
    scheduledAt: "2027-02-14T10:00",
    sideA: "10",
    sideB: "11",
    note: "",
    ...overrides,
  });

  describe("pairs", () => {
    it("lists a category's pairs with links in the kind's own section", async () => {
      const { play } = setup(k);
      const view = viewOf(
        await tournamentCategoryPage(
          play(get(`${k.base}/${k.a.id}`), { category: k.a.id })
        )
      );
      if ("failure" in view) throw new Error("failure");
      expect(view.category).toEqual({ id: k.a.id, name: k.a.name });
      expect(view.pairs.add).toEqual({
        kind: "link",
        href: `${k.base}/parejas/nueva?categoria=${k.a.id}`,
      });
      expect(view.pairs.zones[0].rows[0].edit).toMatchObject({
        href: `${k.base}/parejas/10`,
      });
    });

    it("offers the kind's own categories when adding a pair", async () => {
      const { play } = setup(k);
      const view = viewOf(
        await newPairPage(play(get(`${k.base}/parejas/nueva`)))
      );
      if (!("step" in view) || view.step !== "choose-category")
        throw new Error("no choice");
      expect(view.categories.map(c => [c.name, c.href])).toEqual([
        [k.a.name, `${k.base}/parejas/nueva?categoria=${k.a.id}`],
        [k.b.name, `${k.base}/parejas/nueva?categoria=${k.b.id}`],
      ]);
    });

    it("adds a pair and goes back to its category in the kind's section", async () => {
      const { play, pairs } = setup(k);
      const result = await newPairPage(
        play(
          post(`${k.base}/parejas/nueva`, {
            categoryId: k.a.id,
            player1: "Eva Ruiz",
            player2: "Caro Sosa",
            zone: "",
          })
        )
      );
      expect(result).toEqual(
        k.kind === "evento"
          ? {
              kind: "redirect",
              location: `${k.base}/${k.a.id}?pareja=agregada`,
            }
          : expect.objectContaining({ kind: "render", status: 422 })
      );
      // Caro Sosa already plays with Dani Gil in category A.
      expect(writes(pairs.calls)).toEqual(
        k.kind === "evento" ? ["create t"] : []
      );
    });

    it(
      k.kind === "evento"
        ? "accepts a player in two pairs of one category, and offers every player"
        : "refuses a player in two pairs of one category, and offers only the free ones",
      async () => {
        const { play } = setup(k);
        const form = viewOf(
          await newPairPage(
            play(get(`${k.base}/parejas/nueva?categoria=${k.a.id}`))
          )
        );
        if (!("step" in form) || form.step !== "form") throw new Error("form");
        expect(form.players.includes("Ana Díaz")).toBe(k.kind === "evento");

        const result = await newPairPage(
          play(
            post(`${k.base}/parejas/nueva`, {
              categoryId: k.a.id,
              player1: "Ana Díaz",
              player2: "Eva Ruiz",
              zone: "",
            })
          )
        );
        if (k.kind === "evento") {
          expect(result).toMatchObject({ kind: "redirect" });
        } else {
          const view = viewOf(result);
          if (!("errors" in view)) throw new Error("errors");
          expect(view.errors).toEqual([
            {
              field: "player1",
              message: PAIR_MESSAGES.playerTaken("Ana Díaz", k.a.name),
            },
          ]);
        }
      }
    );

    it("refuses (B, A) after (A, B) in the same category, in the kind's words", async () => {
      const { play, pairs } = setup(k);
      const view = viewOf(
        await newPairPage(
          play(
            post(`${k.base}/parejas/nueva`, {
              categoryId: k.a.id,
              player1: "Beto Paz",
              player2: "Ana Díaz",
              zone: "",
            })
          )
        )
      );
      if (!("errors" in view)) throw new Error("errors");
      expect(view.errors).toEqual([
        {
          field: "player1",
          message:
            k.kind === "evento"
              ? `Esos dos jugadores ya son pareja en ${k.a.name} en este evento.`
              : PAIR_MESSAGES.pairTaken(k.a.name),
        },
      ]);
      expect(writes(pairs.calls)).toEqual([]);
    });

    it("refuses a category that is not the kind's own", async () => {
      const { play } = setup(k);
      const other = k.kind === "evento" ? "tercera" : "100";
      const view = viewOf(
        await newPairPage(
          play(
            post(`${k.base}/parejas/nueva`, {
              categoryId: other,
              player1: "Eva Ruiz",
              player2: "Ana Díaz",
              zone: "",
            })
          )
        )
      );
      expect(view).toMatchObject({
        step: "choose-category",
        error: PAIR_MESSAGES.categoryUnknown,
      });
    });

    it("asks to confirm new players for a pair whose matches have results", async () => {
      const { play, pairs } = setup(k, {
        pairs: [
          storedPair(10, "ana-diaz", "beto-paz", {
            categoryId: k.a.id,
            usedByMatches: true,
            resultCount: 2,
          }),
        ],
      });
      const fields = {
        categoryId: k.a.id,
        player1: "Ana Díaz",
        player2: "Eva Ruiz",
        zone: "",
      };
      const first = viewOf(
        await editPairPage(
          play(post(`${k.base}/parejas/10`, fields), { pair: "10" })
        )
      );
      expect(first).toMatchObject({ confirmResults: { count: 2 } });
      expect(writes(pairs.calls)).toEqual([]);

      const confirmed = await editPairPage(
        play(
          post(`${k.base}/parejas/10`, {
            ...fields,
            [CONFIRM_RESULTS_FIELD]: "2",
          }),
          { pair: "10" }
        )
      );
      expect(confirmed).toEqual({
        kind: "redirect",
        location: `${k.base}/${k.a.id}?pareja=guardada`,
      });
    });
  });

  describe("matches", () => {
    it("lists the matches with every link in the kind's section", async () => {
      const { play } = setup(k);
      const view = viewOf(await matchesPage(play(get(`${k.base}/partidos`))));
      if ("failure" in view) throw new Error("failure");
      const links = JSON.stringify(view.list).match(/\/admin\/[a-z]+\//g);
      expect(new Set(links)).toEqual(
        new Set([k.kind === "evento" ? "/admin/eventos/" : "/admin/torneos/"])
      );
      expect(view.list.add).toEqual({
        kind: "link",
        href: `${k.base}/partidos/nuevo`,
      });
    });

    it("creates a match and goes back to the list in the kind's section", async () => {
      const { play, matches } = setup(k);
      const result = await newMatchPage(
        play(post(`${k.base}/partidos/nuevo`, matchFields()))
      );
      expect(result).toMatchObject({ kind: "redirect" });
      if (result.kind !== "redirect") return;
      expect(result.location.startsWith(`${k.base}/partidos?`)).toBe(true);
      expect(writes(matches.calls)).toEqual(["create t"]);
    });

    it("refuses a side that is a pair of another category of the same tournament", async () => {
      const { play, matches } = setup(k);
      const view = viewOf(
        await newMatchPage(
          play(post(`${k.base}/partidos/nuevo`, matchFields({ sideB: "20" })))
        )
      );
      if (!("errors" in view)) throw new Error("errors");
      expect(view.errors).toEqual([
        {
          field: "sideB",
          message: MATCH_MESSAGES.sideWrongCategory(k.a.name),
        },
      ]);
      expect(writes(matches.calls)).toEqual([]);
    });

    it("refuses a side that is not a pair of this tournament, in the kind's words", async () => {
      const { play } = setup(k);
      const view = viewOf(
        await newMatchPage(
          play(post(`${k.base}/partidos/nuevo`, matchFields({ sideB: "99" })))
        )
      );
      if (!("errors" in view)) throw new Error("errors");
      expect(view.errors).toEqual([
        {
          field: "sideB",
          message:
            k.kind === "evento"
              ? "Esa pareja no está en este evento. Elegí una de la lista."
              : MATCH_MESSAGES.sideUnknown,
        },
      ]);
    });

    it("refuses a match at the time of another, of any category", async () => {
      const { play, matches } = setup(k);
      const view = viewOf(
        await newMatchPage(
          play(
            post(
              `${k.base}/partidos/nuevo`,
              matchFields({
                categoryId: k.b.id,
                stageId: "semifinal",
                scheduledAt: "2027-02-13T18:30",
                sideA: "",
                sideB: "",
              })
            )
          )
        )
      );
      if (!("errors" in view)) throw new Error("errors");
      expect(view.errors[0]).toMatchObject({ field: "scheduledAt" });
      expect(view.errors[0].message).toMatch(/^Ya hay un partido a esa hora/);
      expect(writes(matches.calls)).toEqual([]);
    });

    it("refuses a past day", async () => {
      const { play } = setup(k);
      const view = viewOf(
        await newMatchPage(
          play(
            post(
              `${k.base}/partidos/nuevo`,
              matchFields({ scheduledAt: "2027-02-09T21:30" })
            )
          )
        )
      );
      if (!("errors" in view)) throw new Error("errors");
      expect(view.errors).toEqual([
        { field: "scheduledAt", message: MATCH_MESSAGES.scheduledAtPast },
      ]);
    });

    it("asks to confirm the same pairing twice in one stage", async () => {
      const { play, matches } = setup(k);
      const repeated = matchFields({
        stageId: "grupo",
        zone: "A",
        sideA: "11",
        sideB: "10",
      });
      const first = viewOf(
        await newMatchPage(play(post(`${k.base}/partidos/nuevo`, repeated)))
      );
      expect(first).toMatchObject({ confirmRepeat: { matchId: 1 } });
      expect(writes(matches.calls)).toEqual([]);
      await expect(
        newMatchPage(
          play(
            post(`${k.base}/partidos/nuevo`, {
              ...repeated,
              [CONFIRM_REPEAT_FIELD]: "1",
            })
          )
        )
      ).resolves.toMatchObject({ kind: "redirect" });
    });

    it("never deletes a match with a result", async () => {
      const { play, matches } = setup(k, {
        matches: [
          storedMatch(1, {
            categoryId: k.a.id,
            sideA: ANA_BETO,
            sideB: CARO_DANI,
            sets: [[21, 15]],
          }),
        ],
      });
      const result = await deleteMatchPage(
        play(
          post(`${k.base}/partidos/1/borrar`, {
            [SEEN_FIELDS.version]: "1",
            [SEEN_FIELDS.updatedAt]: "",
            [SEEN_FIELDS.number]: "1",
          }),
          { match: "1" }
        )
      );
      expect(viewOf(result)).toMatchObject({
        refused: expect.stringContaining("no se borra"),
        back: `${k.base}/partidos`,
      });
      expect(writes(matches.calls)).toEqual([]);
    });
  });

  describe("results", () => {
    it("shows the result form with category A's scoring and its links in the kind's section", async () => {
      const { play } = setup(k);
      const view = viewOf(
        await matchResultPage(
          play(get(`${k.base}/partidos/1/resultado`), { match: "1" })
        )
      );
      expect(view).toMatchObject({
        step: "form",
        bestOf: 1,
        targets: [21],
        action: `${k.base}/partidos/1/resultado`,
        edit: `${k.base}/partidos/1`,
      });
    });

    it("takes «21-15» in a category to 21 and goes back to the list", async () => {
      const { play, matches } = setup(k);
      const result = await matchResultPage(
        play(
          post(`${k.base}/partidos/1/resultado`, resultFields([["21", "15"]])),
          {
            match: "1",
          }
        )
      );
      expect(result).toMatchObject({ kind: "redirect" });
      if (result.kind === "redirect")
        expect(result.location.startsWith(`${k.base}/partidos`)).toBe(true);
      expect(matches.rows.find(m => m.id === 1)?.sets).toEqual([[21, 15]]);
    });

    it("refuses «12-7 12-8» in a category to 21, writing nothing", async () => {
      const { play, matches } = setup(k);
      const result = await matchResultPage(
        play(
          post(
            `${k.base}/partidos/1/resultado`,
            resultFields([
              ["12", "7"],
              ["12", "8"],
            ])
          ),
          { match: "1" }
        )
      );
      expect(result).toMatchObject({ kind: "render", status: 422 });
      expect(writes(matches.calls)).toEqual([]);
    });
  });
});

describe("an evento's results, per category scoring", () => {
  const k = KINDS[1];
  const toB = (sets: [string, string][]) => ({
    ...resultFields(sets),
    [SEEN_FIELDS.number]: "2",
    [SEEN_SIDE_FIELDS.a]: "20",
    [SEEN_SIDE_FIELDS.b]: "21",
  });

  it("checks a match of category B against B's scoring (best of 3), not A's", async () => {
    const { play, matches } = setup(k);
    const form = viewOf(
      await matchResultPage(
        play(get(`${k.base}/partidos/2/resultado`), { match: "2" })
      )
    );
    expect(form).toMatchObject({ bestOf: 3, targets: [12, 12, 7] });

    const refused = await matchResultPage(
      play(post(`${k.base}/partidos/2/resultado`, toB([["21", "15"]])), {
        match: "2",
      })
    );
    expect(refused).toMatchObject({ kind: "render", status: 422 });
    expect(writes(matches.calls)).toEqual([]);

    const saved = await matchResultPage(
      play(
        post(
          `${k.base}/partidos/2/resultado`,
          toB([
            ["12", "7"],
            ["12", "8"],
          ])
        ),
        { match: "2" }
      )
    );
    expect(saved).toMatchObject({ kind: "redirect" });
    expect(matches.calls.find(c => c.startsWith("saveResult"))).toBe(
      "saveResult t 2 at 1"
    );
  });

  it("writes the result with the category's scoring, so the store's guard compares it", async () => {
    const { play, matches } = setup(k);
    const seen: unknown[] = [];
    const repository = {
      ...matches.repository,
      saveResult: async (
        result: Parameters<typeof matches.repository.saveResult>[0]
      ) => {
        seen.push(result.scoring);
        return matches.repository.saveResult(result);
      },
    };
    await matchResultPage({
      ...play(
        post(`${k.base}/partidos/1/resultado`, resultFields([["21", "15"]])),
        {
          match: "1",
        }
      ),
      matches: repository,
    });
    expect(seen).toEqual([TO_21]);
  });

  it("refuses sets typed for the old scoring once the category's scoring changed", async () => {
    // The form was read while category A was best of 3; it is to 21 now.
    const { play, matches } = setup(k);
    const result = await matchResultPage(
      play(
        post(
          `${k.base}/partidos/1/resultado`,
          resultFields([
            ["12", "7"],
            ["12", "8"],
          ])
        ),
        { match: "1" }
      )
    );
    const view = viewOf(result);
    expect(result).toMatchObject({ status: 422 });
    expect(view).toMatchObject({
      bestOf: 1,
      targets: [21],
      errors: [expect.anything()],
    });
    expect(writes(matches.calls)).toEqual([]);
  });

  it("refuses a result when the category's stored scoring cannot be read", async () => {
    const { play } = setup(k, {
      record: k.record({ categoryScorings: { "101": BEST_OF_3 } }),
    });
    const view = viewOf(
      await matchResultPage(
        play(get(`${k.base}/partidos/1/resultado`), { match: "1" })
      )
    );
    expect(view).toMatchObject({
      refused: expect.stringContaining("esta categoría"),
      back: `${k.base}/partidos`,
    });
  });
});

describe("a finished evento, corrected by the admin (issue 39, as issue 30)", () => {
  const k = KINDS[1];
  // Passes the finish checks, each category with its own scoring: A's
  // final to 21 in one set, B's final best of 3. Read with one scoring for
  // both, one of the results would be invalid and every save refused.
  const finished = () =>
    setup(k, {
      record: k.record({ status: "finished", hasResults: true }),
      matches: [
        storedMatch(1, {
          categoryId: k.a.id,
          stageId: "final",
          zone: null,
          sideA: ANA_BETO,
          sideB: CARO_DANI,
          sets: [[21, 10]],
        }),
        storedMatch(2, {
          categoryId: k.b.id,
          stageId: "final",
          zone: null,
          scheduledAt: "2027-02-13T20:00",
          sideA: { pairId: 20, name: "Eva Ruiz / Ana Díaz" },
          sideB: { pairId: 21, name: "Dani Gil / Beto Paz" },
          sets: [
            [12, 3],
            [12, 4],
          ],
        }),
      ],
    });
  const seen = {
    [SEEN_FIELDS.version]: "1",
    [SEEN_FIELDS.updatedAt]: "",
    [SEEN_FIELDS.number]: "1",
  };
  const matchFields = {
    categoryId: k.a.id,
    stageId: "semifinal",
    zone: "",
    scheduledAt: "2027-02-13T18:30",
    sideA: "10",
    sideB: "11",
    note: "",
  };

  it("saves a corrected result with the stamp it was checked against, read with the category's scoring", async () => {
    const { play, matches } = finished();
    const result = await matchResultPage(
      play(
        post(`${k.base}/partidos/1/resultado`, resultFields([["21", "15"]])),
        { match: "1" }
      )
    );
    expect(result.kind).toBe("redirect");
    expect(matches.calls).toContain("finishedState t");
    expect(writes(matches.calls)).toEqual([
      "saveResult t 1 at 1 (finished s0)",
    ]);
  });

  it("refuses a change that would fail the finish checks, listing why in evento words, and writes nothing", async () => {
    const { play, matches } = finished();
    // Match 1 has a result: its stage cannot move.
    const result = await editMatchPage(
      play(post(`${k.base}/partidos/1`, { ...matchFields, ...seen }), {
        match: "1",
      })
    );
    expect(result).toMatchObject({ kind: "render", status: 409 });
    const json = JSON.stringify(result);
    expect(json).toContain("Este partido tiene resultado");
    expect(json).not.toMatch(/torneo/i);
    expect(writes(matches.calls)).toEqual([]);
  });

  it.each([
    [
      "a new match",
      (play: ReturnType<typeof setup>["play"]) =>
        newMatchPage(
          play(
            post(`${k.base}/partidos/nuevo`, {
              ...matchFields,
              scheduledAt: "2027-02-14T10:00",
            })
          )
        ),
      "En un evento terminado no se agregan partidos",
    ],
    [
      "clearing a result",
      (play: ReturnType<typeof setup>["play"]) =>
        matchResultPage(
          play(
            post(`${k.base}/partidos/1/resultado`, {
              ...resultFields([]),
              [RESULT_ACTION_FIELD]: RESULT_ACTIONS.clear,
            }),
            { match: "1" }
          )
        ),
      "Un partido quedaría sin resultado",
    ],
  ])(
    "still refuses %s, saying why and writing nothing",
    async (_name, submit, reason) => {
      const { play, pairs, matches } = finished();
      const result = await submit(play);
      expect(result.kind).toBe("render");
      expect(JSON.stringify(result)).toContain(reason);
      expect(writes(pairs.calls)).toEqual([]);
      expect(writes(matches.calls)).toEqual([]);
    }
  );
});

describe.each(KINDS)(
  "the result screen with no readable scoring, of a $kind",
  k => {
    const broken = (k: Kind) =>
      k.kind === "evento"
        ? k.record({ categoryScorings: {} })
        : k.record({ scoring: undefined });

    it(
      k.kind === "evento"
        ? "reads the match first: the scoring is its category's"
        : "refuses before reading any match: the scoring is the tournament's",
      async () => {
        const { play, matches } = setup(k, { record: broken(k) });
        const view = viewOf(
          await matchResultPage(
            play(get(`${k.base}/partidos/1/resultado`), { match: "1" })
          )
        );
        expect(view).toMatchObject({
          refused:
            k.kind === "evento"
              ? CATEGORY_SCORING_UNREADABLE
              : TOURNAMENT_FAILURES.scoringUnreadable,
          back: `${k.base}/partidos`,
        });
        expect(matches.calls.filter(c => c.startsWith("get"))).toEqual(
          k.kind === "evento" ? ["get t 1"] : []
        );
      }
    );

    it(
      k.kind === "evento"
        ? "answers 404 for an unknown match"
        : "answers 409 even for an unknown match",
      async () => {
        const { play } = setup(k, { record: broken(k) });
        const result = await matchResultPage(
          play(get(`${k.base}/partidos/99/resultado`), { match: "99" })
        );
        expect(result).toMatchObject(
          k.kind === "evento"
            ? { kind: "not-found" }
            : { kind: "render", status: 409 }
        );
      }
    );
  }
);

describe("an evento with nothing loaded yet", () => {
  const k = KINDS[1];

  it("shows a category with no pairs, offering to add the first", async () => {
    const { play } = setup(k, { pairs: [] });
    const view = viewOf(
      await tournamentCategoryPage(
        play(get(`${k.base}/${k.a.id}`), { category: k.a.id })
      )
    );
    if ("failure" in view) throw new Error("failure");
    expect(view.category).toEqual({ id: k.a.id, name: k.a.name });
    expect(view.pairs.zones.flatMap(z => z.rows)).toEqual([]);
    expect(view.pairs.add).toEqual({
      kind: "link",
      href: `${k.base}/parejas/nueva?categoria=${k.a.id}`,
    });
  });

  it("offers no category to choose when the evento has none", async () => {
    const { play } = setup(k, { categories: [] });
    const view = viewOf(
      await newPairPage(play(get(`${k.base}/parejas/nueva`)))
    );
    expect(view).toMatchObject({ step: "choose-category", categories: [] });
  });

  it("writes no pair and no match to an evento with no categories", async () => {
    const { play, pairs, matches } = setup(k, {
      categories: [],
      pairs: [],
      matches: [],
      matchPairs: [],
    });
    const pair = await newPairPage(
      play(
        post(`${k.base}/parejas/nueva`, {
          categoryId: k.a.id,
          player1: "Eva Ruiz",
          player2: "Ana Díaz",
          zone: "",
        })
      )
    );
    expect(pair).toMatchObject({ kind: "render", status: 422 });
    const match = await newMatchPage(
      play(
        post(`${k.base}/partidos/nuevo`, {
          categoryId: k.a.id,
          stageId: "semifinal",
          zone: "",
          scheduledAt: "2027-02-14T10:00",
          sideA: "",
          sideB: "",
          note: "",
        })
      )
    );
    expect(match).toMatchObject({ kind: "render", status: 422 });
    expect(writes(pairs.calls)).toEqual([]);
    expect(writes(matches.calls)).toEqual([]);
  });
});

describe("an evento player in two pairs of one category, in the match form", () => {
  const k = KINDS[1];

  it("offers both pairs, each told apart by its partner", async () => {
    const { play } = setup(k, {
      matches: [],
      matchPairs: [
        {
          id: 1,
          categoryId: k.a.id,
          name: "Enrique Ricci / Sol Moran",
          zone: null,
        },
        {
          id: 2,
          categoryId: k.a.id,
          name: "Matias Sibecas / Sol Moran",
          zone: null,
        },
        {
          id: 3,
          categoryId: k.a.id,
          name: "Uriel Tobares / Lautaro Quiroga",
          zone: null,
        },
      ],
    });
    const view = viewOf(
      await newMatchPage(
        play(
          post(`${k.base}/partidos/nuevo`, {
            categoryId: k.a.id,
            stageId: "semifinal",
            zone: "",
            scheduledAt: "2027-02-14T10:00",
            sideA: "1",
            sideB: "2",
            note: "",
            [REFRESH_FIELD]: REFRESH_VALUE,
          })
        )
      )
    );
    if (!("sides" in view)) throw new Error("no form");
    const sol = view.sides.filter(o => o.label.includes("Sol Moran"));
    expect(sol).toEqual([
      { value: "1", label: "Enrique Ricci / Sol Moran" },
      { value: "2", label: "Matias Sibecas / Sol Moran" },
    ]);
  });

  it("plays them against each other", async () => {
    const { play, matches } = setup(k, {
      matches: [],
      matchPairs: [
        {
          id: 1,
          categoryId: k.a.id,
          name: "Enrique Ricci / Sol Moran",
          zone: null,
        },
        {
          id: 2,
          categoryId: k.a.id,
          name: "Matias Sibecas / Sol Moran",
          zone: null,
        },
      ],
    });
    await expect(
      newMatchPage(
        play(
          post(`${k.base}/partidos/nuevo`, {
            categoryId: k.a.id,
            stageId: "semifinal",
            zone: "",
            scheduledAt: "2027-02-14T10:00",
            sideA: "1",
            sideB: "2",
            note: "",
          })
        )
      )
    ).resolves.toMatchObject({ kind: "redirect" });
    expect(writes(matches.calls)).toEqual(["create t"]);
  });
});
