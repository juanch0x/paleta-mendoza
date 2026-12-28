import { describe, expect, it } from "vitest";

import { FEDERATION_SCORING_RULE, type ScoringRule } from "./parse-sets";
import {
  checkResult,
  nextPendingId,
  RESULT_MESSAGES,
  resultInputs,
  disabledSetReason,
  enabledSets,
  gamesComplete,
  gamesFit,
  overTargetText,
  setWinner,
  skippedSetsText,
  type SetInput,
} from "./result-entry";

const sets = (...pairs: [string, string][]): SetInput[] =>
  pairs.map(([a, b]) => ({ a, b }));

const FEDERATION = FEDERATION_SCORING_RULE;
/** Best of 5, to 6 games each set but the last, to 10. */
const BEST_OF_5: ScoringRule = { mejorDe: 5, tantos: [6, 6, 6, 6, 10] };

describe("checkResult", () => {
  it("accepts 12-8 12-10 without a third set", () => {
    expect(
      checkResult(sets(["12", "8"], ["12", "10"], ["", ""]), FEDERATION)
    ).toEqual({
      ok: true,
      sets: [
        [12, 8],
        [12, 10],
      ],
    });
  });

  it("accepts a split result with its third set to 7", () => {
    expect(
      checkResult(sets(["12", "8"], ["8", "12"], ["7", "5"]), FEDERATION)
    ).toEqual({
      ok: true,
      sets: [
        [12, 8],
        [8, 12],
        [7, 5],
      ],
    });
  });

  it("accepts a walkover entered as the maximum score", () => {
    expect(checkResult(sets(["12", "0"], ["12", "0"]), FEDERATION)).toEqual({
      ok: true,
      sets: [
        [12, 0],
        [12, 0],
      ],
    });
  });

  it("refuses a split result without the deciding set, next to the third set", () => {
    expect(
      checkResult(sets(["12", "8"], ["8", "12"], ["", ""]), FEDERATION)
    ).toEqual({
      ok: false,
      errors: [{ set: 3, message: RESULT_MESSAGES.missing }],
    });
  });

  it("refuses a third set after a 2-0, next to the third set", () => {
    expect(
      checkResult(sets(["12", "8"], ["12", "10"], ["7", "5"]), FEDERATION)
    ).toEqual({
      ok: false,
      errors: [{ set: 3, message: RESULT_MESSAGES.extra }],
    });
  });

  it("refuses a set that does not end at its target, and a tie, each next to its set", () => {
    expect(checkResult(sets(["11", "9"], ["12", "12"]), FEDERATION)).toEqual({
      ok: false,
      errors: [
        { set: 1, message: RESULT_MESSAGES.target(12) },
        { set: 2, message: RESULT_MESSAGES.tie },
      ],
    });
  });

  it("refuses a win by two past the target (no advantage rule)", () => {
    expect(checkResult(sets(["14", "12"], ["12", "3"]), FEDERATION)).toEqual({
      ok: false,
      errors: [{ set: 1, message: RESULT_MESSAGES.target(12) }],
    });
  });

  it("refuses an incomplete set, letters, a gap and an empty result", () => {
    expect(checkResult(sets(["12", ""], ["12", "3"]), FEDERATION)).toEqual({
      ok: false,
      errors: [{ set: 1, message: RESULT_MESSAGES.half }],
    });
    expect(checkResult(sets(["12", "x"], ["12", "3"]), FEDERATION)).toEqual({
      ok: false,
      errors: [{ set: 1, message: RESULT_MESSAGES.notNumber }],
    });
    expect(
      checkResult(sets(["12", "3"], ["", ""], ["7", "5"]), FEDERATION)
    ).toEqual({
      ok: false,
      errors: [{ set: 2, message: RESULT_MESSAGES.gap }],
    });
    expect(checkResult(sets(["", ""], [" ", ""]), FEDERATION)).toEqual({
      ok: false,
      errors: [{ set: 1, message: RESULT_MESSAGES.empty }],
    });
  });

  it("refuses a single set when two are needed", () => {
    expect(checkResult(sets(["12", "3"]), FEDERATION)).toEqual({
      ok: false,
      errors: [{ set: 2, message: RESULT_MESSAGES.missing }],
    });
  });

  it("validates against a non-default scoring's own targets", () => {
    expect(
      checkResult(sets(["6", "2"], ["6", "3"], ["6", "4"]), BEST_OF_5)
    ).toEqual({
      ok: true,
      sets: [
        [6, 2],
        [6, 3],
        [6, 4],
      ],
    });
    // 12 is the federation's target, not this tournament's.
    expect(checkResult(sets(["12", "8"], ["12", "10"]), BEST_OF_5).ok).toBe(
      false
    );
    expect(
      checkResult(
        sets(["6", "2"], ["2", "6"], ["6", "4"], ["4", "6"], ["10", "8"]),
        BEST_OF_5
      )
    ).toMatchObject({ ok: true });
  });

  it("refuses a best-of-2 result tied on sets: there is no set left to decide it", () => {
    const bestOf2: ScoringRule = { mejorDe: 2, tantos: [6, 6] };
    expect(checkResult(sets(["6", "2"], ["2", "6"]), bestOf2)).toEqual({
      ok: false,
      errors: [{ set: 2, message: RESULT_MESSAGES.noWinner }],
    });
  });

  it("takes a best of 1 as one set to its target, and refuses a second set", () => {
    const bestOf1: ScoringRule = { mejorDe: 1, tantos: [9] };
    expect(checkResult(sets(["9", "4"]), bestOf1)).toEqual({
      ok: true,
      sets: [[9, 4]],
    });
    expect(checkResult(sets(["8", "4"]), bestOf1)).toMatchObject({
      ok: false,
      errors: [{ set: 1 }],
    });
    expect(checkResult(sets(["", ""]), bestOf1)).toMatchObject({ ok: false });
    expect(enabledSets(sets(["9", "4"]), bestOf1)).toBe(1);
  });
});

describe("enabledSets", () => {
  it("takes set 2 once set 1 is valid, and set 3 only at one set each", () => {
    expect(enabledSets([], FEDERATION)).toBe(1);
    expect(enabledSets(sets(["11", "8"]), FEDERATION)).toBe(1);
    expect(enabledSets(sets(["12", "8"]), FEDERATION)).toBe(2);
    expect(enabledSets(sets(["12", "8"], ["12", "10"]), FEDERATION)).toBe(2);
    expect(enabledSets(sets(["12", "8"], ["8", "12"]), FEDERATION)).toBe(3);
    expect(enabledSets(sets(["12", "8"], ["8", ""]), FEDERATION)).toBe(2);
    expect(enabledSets(sets(["12", "8"], ["8", "8"]), FEDERATION)).toBe(2);
  });

  it("follows each set's own target, up to best of 5", () => {
    expect(enabledSets([], BEST_OF_5)).toBe(1);
    expect(enabledSets(sets(["12", "1"]), BEST_OF_5)).toBe(1);
    expect(
      enabledSets(sets(["6", "1"], ["6", "1"], ["6", "1"]), BEST_OF_5)
    ).toBe(3);
    expect(
      enabledSets(
        sets(["6", "1"], ["1", "6"], ["6", "1"], ["1", "6"]),
        BEST_OF_5
      )
    ).toBe(5);
    expect(enabledSets([], { mejorDe: 1, tantos: [10] })).toBe(1);
  });
});

describe("setWinner", () => {
  it("names the side of a finished set only", () => {
    expect(setWinner({ a: "12", b: "8" }, 12)).toBe("a");
    expect(setWinner({ a: "5", b: "7" }, 7)).toBe("b");
    expect(setWinner({ a: "11", b: "8" }, 12)).toBeUndefined();
    expect(setWinner({ a: "12", b: "" }, 12)).toBeUndefined();
  });
});

describe("gamesComplete", () => {
  it("waits on a lone 1 in a set to 12, and not on 0, 2-9 or two digits", () => {
    expect(gamesComplete("1", 12)).toBe(false);
    expect(gamesComplete("", 12)).toBe(false);
    for (const value of ["0", "2", "8", "9", "10", "12"])
      expect(gamesComplete(value, 12)).toBe(true);
  });

  it("is never complete for a set the scoring does not have", () => {
    expect(gamesComplete("8", undefined)).toBe(false);
    expect(gamesComplete("8", Number.NaN)).toBe(false);
  });

  it("goes by the set's real target", () => {
    expect(gamesComplete("1", 7)).toBe(true);
    expect(gamesComplete("1", 21)).toBe(false);
    expect(gamesComplete("2", 21)).toBe(false);
    expect(gamesComplete("3", 21)).toBe(true);
  });
});

describe("gamesFit", () => {
  it("refuses a number above the set's target, which can never be valid", () => {
    expect(gamesFit("13", 12)).toBe(false);
    expect(gamesFit("19", 12)).toBe(false);
    expect(gamesFit("8", 7)).toBe(false);
    expect(gamesFit("015", 12)).toBe(false);
  });

  it("takes the target itself and anything below it", () => {
    expect(gamesFit("12", 12)).toBe(true);
    expect(gamesFit("10", 12)).toBe(true);
    expect(gamesFit("0", 12)).toBe(true);
    expect(gamesFit("7", 7)).toBe(true);
  });

  it("leaves empty fields, letters and a missing target to the checks on Guardar", () => {
    expect(gamesFit("", 12)).toBe(true);
    expect(gamesFit("ab", 12)).toBe(true);
    expect(gamesFit("99", undefined)).toBe(true);
  });

  it("says why a refused digit did not appear, with the set's target", () => {
    expect(overTargetText(12)).toBe("El máximo en este set es 12.");
    expect(overTargetText(7)).toBe("El máximo en este set es 7.");
  });
});

describe("resultInputs", () => {
  it("draws a stored result as one line per set of the scoring", () => {
    expect(
      resultInputs(
        [
          [12, 8],
          [12, 10],
        ],
        FEDERATION
      )
    ).toEqual(sets(["12", "8"], ["12", "10"], ["", ""]));
    expect(resultInputs(null, FEDERATION)).toEqual(
      sets(["", ""], ["", ""], ["", ""])
    );
  });
});

describe("nextPendingId", () => {
  const list = [
    { id: 1, pending: true },
    { id: 2, pending: false },
    { id: 3, pending: false },
    { id: 4, pending: true },
    { id: 5, pending: true },
  ];

  it("picks the first pending match after the saved one, in list order", () => {
    expect(nextPendingId(list, 2)).toBe(4);
    expect(nextPendingId(list, 4)).toBe(5);
  });

  it("never goes back to a pending match before the saved one", () => {
    expect(nextPendingId(list, 5)).toBeUndefined();
  });
});

describe("disabledSetReason and skippedSetsText", () => {
  it("says why a set takes no games yet", () => {
    expect(disabledSetReason(2, FEDERATION)).toBe(
      "Se habilita al terminar el set 1"
    );
    expect(disabledSetReason(3, FEDERATION)).toBe("Solo si quedan 1 a 1");
    expect(disabledSetReason(3, BEST_OF_5)).toBe(
      "Se habilita al terminar el set 2"
    );
    expect(disabledSetReason(4, BEST_OF_5)).toBe("Solo si nadie ganó todavía");
    expect(disabledSetReason(5, BEST_OF_5)).toBe("Solo si quedan 2 a 2");
  });

  it("names the sets that will not be saved", () => {
    expect(skippedSetsText([])).toBe("");
    expect(skippedSetsText([3])).toBe("El set 3 no se va a guardar.");
    expect(skippedSetsText([2, 3])).toBe("Los sets 2 y 3 no se van a guardar.");
    expect(skippedSetsText([3, 4, 5])).toBe(
      "Los sets 3, 4 y 5 no se van a guardar."
    );
  });
});
