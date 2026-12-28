import { describe, expect, it } from "vitest";

import type { ScoringRule } from "./parse-sets.js";
import { isPartialResult, resultUnderScoring } from "./resolver.js";
import type { SetScore } from "./types.js";

// A stored result on an evento in progress (issue 39), across the scorings
// an evento can have (best of 1 to 5, a target per set): `valid` (a final
// result), `partial` (still being played: read as pending) or `broken`
// (flagged as "Error de carga" even while in progress).

const ONE_SET: ScoringRule = { mejorDe: 1, tantos: [21] };
const FEDERATION: ScoringRule = { mejorDe: 3, tantos: [12, 12, 7] };
const BEST_OF_FIVE: ScoringRule = { mejorDe: 5, tantos: [11, 11, 11, 11, 7] };

type Kind = "valid" | "partial" | "broken";

function kindOf(sets: SetScore[], rule: ScoringRule): Kind {
  const read = resultUnderScoring(sets, rule, { partialIsPending: true });
  if (!read.resultadoInvalido && read.sets.length > 0) return "valid";
  if (read.resultadoInvalido) return "broken";
  expect(isPartialResult(sets, rule)).toBe(true);
  return "partial";
}

const ROWS: [string, ScoringRule, SetScore[], Kind][] = [
  // One set to 21.
  ["one set: final", ONE_SET, [[21, 15]], "valid"],
  ["one set: in play", ONE_SET, [[10, 8]], "partial"],
  ["one set: 0-0", ONE_SET, [[0, 0]], "partial"],
  ["one set: tie at the target", ONE_SET, [[21, 21]], "broken"],
  ["one set: past the target", ONE_SET, [[25, 3]], "broken"],
  ["one set: negative", ONE_SET, [[-1, 3]], "broken"],
  ["one set: not a whole number", ONE_SET, [[2.5, 3]], "broken"],
  [
    "one set: two sets",
    ONE_SET,
    [
      [21, 3],
      [2, 1],
    ],
    "broken",
  ],
  // Best of three, deciding set to 7.
  ["bo3: first set won", FEDERATION, [[12, 8]], "partial"],
  [
    "bo3: second set 0-0",
    FEDERATION,
    [
      [12, 8],
      [0, 0],
    ],
    "partial",
  ],
  [
    "bo3: deciding set in play",
    FEDERATION,
    [
      [12, 8],
      [8, 12],
      [6, 5],
    ],
    "partial",
  ],
  [
    "bo3: deciding set tied",
    FEDERATION,
    [
      [12, 8],
      [8, 12],
      [6, 6],
    ],
    "partial",
  ],
  [
    "bo3: deciding set final",
    FEDERATION,
    [
      [12, 8],
      [8, 12],
      [7, 5],
    ],
    "valid",
  ],
  [
    "bo3: straight sets",
    FEDERATION,
    [
      [12, 8],
      [12, 10],
    ],
    "valid",
  ],
  [
    "bo3: deciding set past 7",
    FEDERATION,
    [
      [12, 8],
      [8, 12],
      [8, 5],
    ],
    "broken",
  ],
  [
    "bo3: deciding set played to 12",
    FEDERATION,
    [
      [12, 8],
      [8, 12],
      [12, 5],
    ],
    "broken",
  ],
  [
    "bo3: a set after the winner",
    FEDERATION,
    [
      [12, 8],
      [12, 10],
      [3, 0],
    ],
    "broken",
  ],
  [
    "bo3: an unfinished set before the last",
    FEDERATION,
    [
      [5, 3],
      [12, 8],
    ],
    "broken",
  ],
  [
    "bo3: negative in play",
    FEDERATION,
    [
      [12, 8],
      [-1, 0],
    ],
    "broken",
  ],
  [
    "bo3: not a whole number in play",
    FEDERATION,
    [
      [12, 8],
      [1.5, 0],
    ],
    "broken",
  ],
  // Best of five, deciding set to 7.
  [
    "bo5: two sets won",
    BEST_OF_FIVE,
    [
      [11, 5],
      [11, 7],
    ],
    "partial",
  ],
  [
    "bo5: three sets won",
    BEST_OF_FIVE,
    [
      [11, 5],
      [11, 7],
      [11, 9],
    ],
    "valid",
  ],
  [
    "bo5: deciding set tied",
    BEST_OF_FIVE,
    [
      [11, 5],
      [5, 11],
      [11, 3],
      [3, 11],
      [6, 6],
    ],
    "partial",
  ],
  [
    "bo5: deciding set 0-0",
    BEST_OF_FIVE,
    [
      [11, 5],
      [5, 11],
      [11, 3],
      [3, 11],
      [0, 0],
    ],
    "partial",
  ],
  [
    "bo5: deciding set final",
    BEST_OF_FIVE,
    [
      [11, 5],
      [5, 11],
      [11, 3],
      [3, 11],
      [7, 4],
    ],
    "valid",
  ],
  [
    "bo5: deciding set played to 11",
    BEST_OF_FIVE,
    [
      [11, 5],
      [5, 11],
      [11, 3],
      [3, 11],
      [11, 4],
    ],
    "broken",
  ],
];

describe("a stored result on an evento in progress", () => {
  it.each(ROWS)("%s", (_, rule, sets, kind) => {
    expect(kindOf(sets, rule)).toBe(kind);
  });

  it("without partialIsPending (a finished evento), a partial result is flagged", () => {
    expect(
      resultUnderScoring([[12, 8]], FEDERATION).resultadoInvalido
    ).toMatchObject({
      raw: "12-8",
    });
  });
});
