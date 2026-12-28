import { describe, expect, it } from "vitest";

import { FEDERATION_SCORING_RULE, type ScoringRule } from "./parse-sets.js";
import {
  findFinishProblems,
  finishProblems,
  type FinishCheckMatch,
  type FinishCheckTournament,
} from "./tournament-finish.js";

const finished: FinishCheckTournament = {
  parejas: [{ categoria: "Tercera" }, { categoria: "Tercera" }],
  partidos: [
    {
      id: "1",
      categoria: "Tercera",
      fase: "grupo",
      sets: [
        [12, 5],
        [7, 12],
        [7, 3],
      ],
    },
    {
      id: "2",
      categoria: "Tercera",
      fase: "final",
      sets: [
        [12, 10],
        [12, 8],
      ],
    },
  ],
};

const withMatch = (
  partido: FinishCheckTournament["partidos"][number]
): FinishCheckTournament => ({
  ...finished,
  partidos: [...finished.partidos, partido],
});

describe("findFinishProblems", () => {
  it("finds nothing when every match has a complete result and every category a final", () => {
    expect(findFinishProblems(finished, FEDERATION_SCORING_RULE)).toEqual([]);
  });

  it("reports a match without a result", () => {
    expect(
      findFinishProblems(
        withMatch({ id: "3", categoria: "Tercera", fase: "semi", sets: [] }),
        FEDERATION_SCORING_RULE
      )
    ).toEqual(["el partido 3 (Tercera, semi) está sin resultado."]);
  });

  it("reports an incomplete result under the scoring (one set, a tied match without its third set)", () => {
    expect(
      findFinishProblems(
        {
          partidos: [
            ...finished.partidos,
            { id: "3", categoria: "Tercera", fase: "semi", sets: [[12, 5]] },
            {
              id: "4",
              categoria: "Tercera",
              fase: "semi",
              sets: [
                [12, 5],
                [5, 12],
              ],
            },
          ],
        },
        FEDERATION_SCORING_RULE
      )
    ).toEqual([
      "el partido 3 tiene un resultado inválido.",
      "el partido 4 tiene un resultado inválido.",
    ]);
  });

  it("reports a set short of its target and a malformed set", () => {
    expect(
      findFinishProblems(
        {
          partidos: [
            ...finished.partidos,
            {
              id: "3",
              categoria: "Tercera",
              fase: "semi",
              sets: [
                [11, 5],
                [12, 5],
              ],
            },
            { id: "4", categoria: "Tercera", fase: "semi", sets: ["12-5"] },
          ],
        },
        FEDERATION_SCORING_RULE
      )
    ).toEqual([
      "el partido 3 tiene un resultado inválido.",
      "el partido 4 tiene un resultado inválido.",
    ]);
  });

  it("judges completeness by the given scoring", () => {
    const bestOfOne = { mejorDe: 1, tantos: [21] };
    expect(
      findFinishProblems(
        {
          partidos: [
            { id: "1", categoria: "Tercera", fase: "final", sets: [[21, 9]] },
          ],
        },
        bestOfOne
      )
    ).toEqual([]);
  });

  it("reports a category without a final, from the matches or only from the pairs", () => {
    expect(
      findFinishProblems(
        {
          parejas: [...finished.parejas!, { categoria: "Cuarta" }],
          partidos: [
            ...finished.partidos,
            {
              id: "3",
              categoria: "Segunda",
              fase: "grupo",
              sets: [
                [12, 0],
                [12, 0],
              ],
            },
          ],
        },
        FEDERATION_SCORING_RULE
      )
    ).toEqual([
      "la categoría Cuarta no tiene final.",
      "la categoría Segunda no tiene final.",
    ]);
  });
});

describe("finishProblems", () => {
  it("finds nothing for a tournament that can be finished", () => {
    expect(finishProblems(finished, FEDERATION_SCORING_RULE)).toEqual([]);
  });

  it("gives each problem as data, a match once: no result, then an invalid result, then a category without a final", () => {
    const sinResultado: FinishCheckMatch = {
      id: "3",
      categoria: "Tercera",
      fase: "semi",
      sets: [],
    };
    const incompleto: FinishCheckMatch = {
      id: "4",
      categoria: "Tercera",
      fase: "grupo",
      sets: [[12, 3]],
    };

    expect(
      finishProblems(
        {
          parejas: [...(finished.parejas ?? []), { categoria: "Cuarta" }],
          partidos: [...finished.partidos, sinResultado, incompleto],
        },
        FEDERATION_SCORING_RULE
      )
    ).toEqual([
      { kind: "no-result", match: sinResultado },
      { kind: "invalid-result", match: incompleto },
      { kind: "no-final", categoria: "Cuarta" },
    ]);
  });
  it("finds a category with two finals, after the categories without one", () => {
    const otraFinal: FinishCheckMatch = {
      id: "9",
      categoria: "Tercera",
      fase: "final",
      sets: [
        [12, 4],
        [12, 6],
      ],
    };

    expect(
      finishProblems(
        {
          parejas: [...(finished.parejas ?? []), { categoria: "Cuarta" }],
          partidos: [...finished.partidos, otraFinal],
        },
        FEDERATION_SCORING_RULE
      )
    ).toEqual([
      { kind: "no-final", categoria: "Cuarta" },
      { kind: "two-finals", categoria: "Tercera" },
    ]);
  });

  it("finds an empty tournament: no pairs, then no matches", () => {
    expect(
      finishProblems({ parejas: [], partidos: [] }, FEDERATION_SCORING_RULE)
    ).toEqual([{ kind: "no-pairs" }, { kind: "no-matches" }]);
  });

  it("does not report missing pairs when it was not told the pairs", () => {
    expect(finishProblems({ partidos: [] }, FEDERATION_SCORING_RULE)).toEqual([
      { kind: "no-matches" },
    ]);
  });
});

describe("finishProblems with a scoring per category (an evento's, issue 39)", () => {
  const TO_21: ScoringRule = { mejorDe: 1, tantos: [21] };
  const final = (
    id: string,
    categoria: string,
    sets: [number, number][]
  ): FinishCheckMatch => ({ id, categoria, fase: "final", sets });
  const rules: Record<string, ScoringRule> = {
    "100": TO_21,
    "101": FEDERATION_SCORING_RULE,
  };
  const byCategory = (categoria: string) => rules[categoria];

  it("reads each result with its own category's rule: one set to 21 passes in one category and fails in the other", () => {
    const toTwentyOneInA = final("1", "100", [[21, 15]]);
    const toTwentyOneInB = final("2", "101", [[21, 15]]);
    expect(
      finishProblems({ partidos: [toTwentyOneInA, toTwentyOneInB] }, byCategory)
    ).toEqual([{ kind: "invalid-result", match: toTwentyOneInB }]);
  });

  it("passes both when each result fits its own category's rule", () => {
    expect(
      finishProblems(
        {
          partidos: [
            final("1", "100", [[21, 15]]),
            final("2", "101", [
              [12, 5],
              [12, 7],
            ]),
          ],
        },
        byCategory
      )
    ).toEqual([]);
  });

  it("reads every result of a category with no scoring as invalid", () => {
    const unknown = final("3", "999", [[21, 15]]);
    expect(
      finishProblems(
        { partidos: [final("1", "100", [[21, 15]]), unknown] },
        byCategory
      )
    ).toEqual([{ kind: "invalid-result", match: unknown }]);
  });
});
