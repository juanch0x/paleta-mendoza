import { describe, expect, it } from "vitest";

import { scoringRuleOf } from "./tournament-scoring";
import {
  applyFinishedChange,
  describeFinishedProblem,
  finishedChangeProblems,
  finishedRefusalTitle,
  invertSets,
  replacementWarning,
  setWinner,
  sideChange,
  type FinishedChange,
  type FinishedMatch,
  type FinishedState,
} from "./finished-tournament";

const RULE = scoringRuleOf({ bestOf: 3, targets: [12, 12, 7] });

const WON: [number, number][] = [
  [12, 8],
  [12, 10],
];

/**
 * A finished tournament that passes the finish checks. Tercera: pairs 10
 * and 11 in zone A play a group match and the final; pair 12 has no
 * match. Cuarta: pairs 20 and 21 play the final.
 */
const STATE: FinishedState = {
  pairs: [
    { id: 10, categoryId: "tercera", zone: "A" },
    { id: 11, categoryId: "tercera", zone: "A" },
    { id: 12, categoryId: "tercera", zone: "A" },
    { id: 20, categoryId: "cuarta", zone: null },
    { id: 21, categoryId: "cuarta", zone: null },
  ],
  matches: [
    {
      id: 1,
      categoryId: "tercera",
      stageId: "grupo",
      zone: "A",
      sideA: 10,
      sideB: 11,
      sets: WON,
    },
    {
      id: 2,
      categoryId: "tercera",
      stageId: "final",
      zone: null,
      sideA: 10,
      sideB: 11,
      sets: WON,
    },
    {
      id: 3,
      categoryId: "cuarta",
      stageId: "final",
      zone: null,
      sideA: 20,
      sideB: 21,
      sets: WON,
    },
  ],
};

/** Match `id` of STATE edited: its stored facts, then `changes`. */
const editMatch = (
  id: number,
  changes: Partial<Extract<FinishedChange, { kind: "edit-match" }>>
): FinishedChange => {
  const match = STATE.matches.find(m => m.id === id)!;
  return {
    kind: "edit-match",
    id,
    categoryId: match.categoryId,
    stageId: match.stageId,
    zone: match.zone,
    sideA: match.sideA,
    sideB: match.sideB,
    ...changes,
  };
};

const kinds = (problems: { kind: string }[]) => problems.map(p => p.kind);

describe("finishedChangeProblems", () => {
  it("passes a change that keeps every finish check", () => {
    expect(
      finishedChangeProblems(
        STATE,
        {
          kind: "save-result",
          id: 1,
          sets: [
            [12, 5],
            [12, 3],
          ],
        },
        RULE
      )
    ).toEqual([]);
    expect(
      finishedChangeProblems(
        STATE,
        { kind: "add-pair", categoryId: "tercera", zone: "B" },
        RULE
      )
    ).toEqual([]);
    expect(
      finishedChangeProblems(
        STATE,
        { kind: "edit-pair", id: 12, categoryId: "tercera", zone: "B" },
        RULE
      )
    ).toEqual([]);
  });

  it("refuses clearing a result: the match would have none", () => {
    const problems = finishedChangeProblems(
      STATE,
      { kind: "clear-result", id: 2 },
      RULE
    );
    expect(kinds(problems)).toEqual(["no-result"]);
    expect(problems[0]).toMatchObject({ match: { id: 2 } });
  });

  it("refuses a match without a result: a new one has none", () => {
    expect(
      kinds(
        finishedChangeProblems(
          STATE,
          { kind: "add-match", categoryId: "tercera", stageId: "grupo" },
          RULE
        )
      )
    ).toEqual(["no-result"]);
  });

  it("refuses a result that is not complete under the scoring", () => {
    expect(
      kinds(
        finishedChangeProblems(
          STATE,
          { kind: "save-result", id: 1, sets: [[12, 8]] },
          RULE
        )
      )
    ).toEqual(["invalid-result"]);
  });

  it.each([
    ["stage", { stageId: "semifinal" }],
    ["category", { categoryId: "cuarta" }],
    ["zone", { zone: "B" }],
  ] as const)(
    "refuses moving a result to another %s, before the finish checks",
    (_, changes) => {
      const problems = finishedChangeProblems(
        STATE,
        editMatch(1, changes),
        RULE
      );
      expect(problems[0]).toMatchObject({
        kind: "result-moves",
        match: { id: 1 },
      });
    }
  );

  it("refuses turning a group result into a second final of its category", () => {
    expect(
      kinds(
        finishedChangeProblems(
          STATE,
          editMatch(1, { stageId: "final", zone: null }),
          RULE
        )
      )
    ).toEqual(["result-moves", "two-finals"]);
  });

  it("refuses moving the only final of a category, naming the category left without one", () => {
    expect(
      kinds(
        finishedChangeProblems(
          STATE,
          editMatch(3, { stageId: "semifinal" }),
          RULE
        )
      )
    ).toEqual(["result-moves", "no-final"]);
  });

  it("lets a match without a result move, if the checks still pass", () => {
    const withUnscored: FinishedState = {
      ...STATE,
      matches: [
        ...STATE.matches,
        {
          id: 4,
          categoryId: "tercera",
          stageId: "grupo",
          zone: "A",
          sideA: null,
          sideB: null,
          sets: null,
        },
      ],
    };
    expect(
      kinds(
        finishedChangeProblems(
          withUnscored,
          {
            kind: "edit-match",
            id: 4,
            categoryId: "tercera",
            stageId: "semifinal",
            zone: null,
            sideA: null,
            sideB: null,
          },
          RULE
        )
      )
    ).toEqual(["no-result"]);
  });

  it("refuses a pair in a category without a final", () => {
    expect(
      finishedChangeProblems(
        STATE,
        { kind: "add-pair", categoryId: "primera", zone: null },
        RULE
      )
    ).toEqual([{ kind: "no-final", categoria: "primera" }]);
    // Pair 12 plays no match, so only the finish checks refuse it.
    expect(
      finishedChangeProblems(
        STATE,
        { kind: "edit-pair", id: 12, categoryId: "segunda", zone: null },
        RULE
      )
    ).toEqual([{ kind: "no-final", categoria: "segunda" }]);
  });

  it("refuses a new category for a pair that plays matches, as the store does", () => {
    expect(
      kinds(
        finishedChangeProblems(
          STATE,
          { kind: "edit-pair", id: 20, categoryId: "tercera", zone: null },
          RULE
        )
      )
    ).toEqual(["pair-category-in-use"]);
  });

  it("refuses a new zone for a pair with group results, as the store does", () => {
    expect(
      finishedChangeProblems(
        STATE,
        { kind: "edit-pair", id: 10, categoryId: "tercera", zone: "B" },
        RULE
      )
    ).toEqual([{ kind: "pair-zone-has-results" }]);
    // Its results outside a zone (Cuarta's final) do not lock its zone.
    expect(
      finishedChangeProblems(
        STATE,
        { kind: "edit-pair", id: 20, categoryId: "cuarta", zone: "A" },
        RULE
      )
    ).toEqual([]);
  });

  it("refuses deleting a match with a result", () => {
    expect(
      finishedChangeProblems(STATE, { kind: "delete-match", id: 1 }, RULE)
    ).toEqual([{ kind: "result-deleted", match: STATE.matches[0] }]);
  });

  it("refuses deleting the last match", () => {
    const one: FinishedState = {
      pairs: [{ id: 10, categoryId: "tercera", zone: null }],
      matches: [
        {
          id: 1,
          categoryId: "tercera",
          stageId: "final",
          zone: null,
          sideA: null,
          sideB: null,
          sets: null,
        },
      ],
    };
    expect(
      kinds(finishedChangeProblems(one, { kind: "delete-match", id: 1 }, RULE))
    ).toEqual(["no-matches", "no-final"]);
  });

  it("checks the tournament as it would be after the change, not before", () => {
    // A tournament stored with a problem: a save that fixes it passes.
    const broken: FinishedState = {
      ...STATE,
      matches: STATE.matches.map(match =>
        match.id === 1 ? { ...match, sets: null } : match
      ),
    };
    expect(
      finishedChangeProblems(
        broken,
        { kind: "save-result", id: 1, sets: WON },
        RULE
      )
    ).toEqual([]);
    // One that leaves it is still refused.
    expect(
      kinds(
        finishedChangeProblems(
          broken,
          { kind: "save-result", id: 2, sets: WON },
          RULE
        )
      )
    ).toEqual(["no-result"]);
  });

  it("names stored sets it cannot read as such, and lets a new result fix them", () => {
    const unreadable: FinishedState = {
      ...STATE,
      matches: STATE.matches.map(match =>
        match.id === 1 ? { ...match, sets: null, unreadable: true } : match
      ),
    };
    const problems = finishedChangeProblems(
      unreadable,
      { kind: "save-result", id: 2, sets: WON },
      RULE
    );
    expect(problems).toEqual([
      { kind: "unreadable-result", match: unreadable.matches[0] },
    ]);
    expect(
      finishedChangeProblems(
        unreadable,
        { kind: "save-result", id: 1, sets: WON },
        RULE
      )
    ).toEqual([]);
  });
});

describe("new sides on a match with a result", () => {
  it("tells a swap of the same two pairs from a replacement", () => {
    const stored = { sideA: 10, sideB: 11 };
    expect(sideChange(stored, { sideA: 10, sideB: 11 })).toBe("same");
    expect(sideChange(stored, { sideA: 11, sideB: 10 })).toBe("swap");
    expect(sideChange(stored, { sideA: 12, sideB: 11 })).toBe("replace");
    expect(sideChange(stored, { sideA: 11, sideB: 12 })).toBe("replace");
  });

  it("inverts the sets on a swap, so the same pair still wins", () => {
    expect(
      invertSets([
        [8, 12],
        [12, 10],
        [7, 5],
      ])
    ).toEqual([
      [12, 8],
      [10, 12],
      [5, 7],
    ]);
    const after = applyFinishedChange(
      STATE,
      editMatch(1, { sideA: 11, sideB: 10 })
    );
    expect(after.matches[0]).toMatchObject({
      sideA: 11,
      sideB: 10,
      sets: [
        [8, 12],
        [10, 12],
      ],
    });
    expect(
      finishedChangeProblems(
        STATE,
        editMatch(1, { sideA: 11, sideB: 10 }),
        RULE
      )
    ).toEqual([]);
  });

  it("keeps the sets on a replacement, so the pair on the winning side wins", () => {
    const after = applyFinishedChange(
      STATE,
      editMatch(1, { sideA: 12, sideB: 11 })
    );
    expect(after.matches[0]).toMatchObject({ sideA: 12, sets: WON });
    expect(setWinner(WON)).toBe("a");
    expect(
      setWinner([
        [8, 12],
        [12, 10],
        [5, 7],
      ])
    ).toBe("b");
    expect(
      setWinner([
        [12, 8],
        [8, 12],
      ])
    ).toBeUndefined();
  });

  it("names the winner after a replacement", () => {
    expect(replacementWarning("Ana Díaz / Beto Paz")).toBe(
      "Con este cambio, el partido lo gana Ana Díaz / Beto Paz."
    );
    expect(replacementWarning(undefined)).toBe(
      "Con este cambio, el partido queda empatado en sets."
    );
  });
});

describe("applyFinishedChange", () => {
  it("never changes the state it was given", () => {
    const before = structuredClone(STATE);
    applyFinishedChange(STATE, { kind: "delete-match", id: 1 });
    applyFinishedChange(STATE, { kind: "clear-result", id: 2 });
    applyFinishedChange(STATE, editMatch(1, { sideA: 11, sideB: 10 }));
    applyFinishedChange(STATE, {
      kind: "edit-pair",
      id: 10,
      categoryId: "x",
      zone: null,
    });
    expect(STATE).toEqual(before);
  });

  it("gives a new match an id no stored match has", () => {
    const after = applyFinishedChange(STATE, {
      kind: "add-match",
      categoryId: "tercera",
      stageId: "grupo",
    });
    const ids = after.matches.map(match => match.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(after.matches.at(-1)).toMatchObject({ sets: null });
  });
});

describe("describeFinishedProblem", () => {
  const names = {
    category: (id: string) =>
      ({ tercera: "Tercera", cuarta: "Cuarta" })[id] ?? id,
    match: (match: FinishedMatch) => `partido ${match.id}`,
  };

  it("says each problem in plain words, as it would be after the change", () => {
    const match = STATE.matches[0];
    expect(
      [
        { kind: "pair-category-in-use" as const },
        { kind: "pair-zone-has-results" as const },
        { kind: "result-moves" as const, match },
        { kind: "result-deleted" as const, match },
        { kind: "no-pairs" as const },
        { kind: "no-matches" as const },
        { kind: "no-result" as const, match },
        { kind: "invalid-result" as const, match },
        { kind: "unreadable-result" as const, match },
        { kind: "no-final" as const, categoria: "cuarta" },
        { kind: "two-finals" as const, categoria: "tercera" },
      ].map(problem => describeFinishedProblem(problem, names))
    ).toEqual([
      "Esta pareja ya juega partidos, así que no se puede cambiar de categoría.",
      "Esta pareja ya tiene resultados en partidos de su zona, así que no se puede cambiar de zona.",
      "Este partido tiene resultado, así que no se puede cambiar su categoría, su etapa ni su zona: partido 1.",
      "Un partido con resultado no se borra: partido 1.",
      "El torneo quedaría sin parejas.",
      "El torneo quedaría sin partidos.",
      "Un partido quedaría sin resultado: partido 1.",
      "El resultado no estaría completo: partido 1.",
      "No se puede leer el resultado guardado de un partido: partido 1. Cargá su resultado de nuevo.",
      "Cuarta quedaría sin final.",
      "Tercera quedaría con más de una final.",
    ]);
  });

  it("titles the refusal by how many problems there are", () => {
    expect(finishedRefusalTitle(1)).toBe(
      "No se guardó nada. Con este cambio el torneo terminado no pasaría la revisión:"
    );
    expect(finishedRefusalTitle(3)).toBe(
      "No se guardó nada. Con este cambio el torneo terminado no pasaría la revisión por estas 3 cosas:"
    );
  });
});
