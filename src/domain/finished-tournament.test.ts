import { describe, expect, it } from "vitest";

import { scoringRuleOf } from "./tournament-scoring";
import {
  applyFinishedChange,
  describeFinishedProblem,
  finishedChangeProblems,
  finishedRefusalTitle,
  type FinishedMatch,
  type FinishedState,
} from "./finished-tournament";

const RULE = scoringRuleOf({ bestOf: 3, targets: [12, 12, 7] });

const WON: [number, number][] = [
  [12, 8],
  [12, 10],
];

/** A finished tournament that passes the finish checks: Tercera and Cuarta, each with a final. */
const STATE: FinishedState = {
  pairs: [
    { id: 10, categoryId: "tercera" },
    { id: 11, categoryId: "tercera" },
    { id: 20, categoryId: "cuarta" },
    { id: 21, categoryId: "cuarta" },
  ],
  matches: [
    { id: 1, categoryId: "tercera", stageId: "grupo", sets: WON },
    { id: 2, categoryId: "tercera", stageId: "final", sets: WON },
    { id: 3, categoryId: "cuarta", stageId: "final", sets: WON },
  ],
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
        {
          kind: "edit-match",
          id: 1,
          categoryId: "tercera",
          stageId: "semifinal",
        },
        RULE
      )
    ).toEqual([]);
    expect(
      finishedChangeProblems(
        STATE,
        { kind: "add-pair", categoryId: "tercera" },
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

  it("refuses moving the only final of a category to another stage", () => {
    const problems = finishedChangeProblems(
      STATE,
      { kind: "edit-match", id: 3, categoryId: "cuarta", stageId: "semifinal" },
      RULE
    );
    expect(problems).toEqual([{ kind: "no-final", categoria: "cuarta" }]);
  });

  it("refuses moving the only final of a category to another category", () => {
    expect(
      finishedChangeProblems(
        STATE,
        { kind: "edit-match", id: 3, categoryId: "tercera", stageId: "final" },
        RULE
      )
    ).toEqual([{ kind: "no-final", categoria: "cuarta" }]);
  });

  it("refuses a pair in a category without a final", () => {
    expect(
      finishedChangeProblems(
        STATE,
        { kind: "add-pair", categoryId: "primera" },
        RULE
      )
    ).toEqual([{ kind: "no-final", categoria: "primera" }]);
    expect(
      finishedChangeProblems(
        STATE,
        { kind: "edit-pair", id: 10, categoryId: "segunda" },
        RULE
      )
    ).toEqual([{ kind: "no-final", categoria: "segunda" }]);
  });

  it("refuses deleting the last match", () => {
    const one: FinishedState = {
      pairs: [{ id: 10, categoryId: "tercera" }],
      matches: [{ id: 1, categoryId: "tercera", stageId: "final", sets: null }],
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
});

describe("applyFinishedChange", () => {
  it("never changes the state it was given", () => {
    const before = structuredClone(STATE);
    applyFinishedChange(STATE, { kind: "delete-match", id: 1 });
    applyFinishedChange(STATE, { kind: "clear-result", id: 2 });
    applyFinishedChange(STATE, { kind: "edit-pair", id: 10, categoryId: "x" });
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
        { kind: "no-pairs" as const },
        { kind: "no-matches" as const },
        { kind: "no-result" as const, match },
        { kind: "invalid-result" as const, match },
        { kind: "no-final" as const, categoria: "cuarta" },
      ].map(problem => describeFinishedProblem(problem, names))
    ).toEqual([
      "El torneo quedaría sin parejas.",
      "El torneo quedaría sin partidos.",
      "Un partido quedaría sin resultado: partido 1.",
      "El resultado no estaría completo: partido 1.",
      "Cuarta quedaría sin final.",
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
