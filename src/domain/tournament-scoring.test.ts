import { describe, expect, it } from "vitest";

import { DEFAULT_TOURNAMENT_SCORING } from "../db/schema";
import { FEDERATION_SCORING_RULE, parseSets } from "./parse-sets";
import {
  DEFAULT_SCORING,
  scoringSummary,
  isValidScoring,
  MAX_BEST_OF,
  parseStoredScoring,
  SCORING_MESSAGES,
  scoringFormValues,
  scoringOf,
  scoringRuleOf,
  serializeScoring,
  validateScoring,
} from "./tournament-scoring";

describe("the scoring shapes", () => {
  it("stores the default scoring as the schema's column default", () => {
    expect(serializeScoring(DEFAULT_SCORING)).toBe(DEFAULT_TOURNAMENT_SCORING);
  });

  it("maps the stored default to the federation rule and back", () => {
    expect(scoringRuleOf(DEFAULT_SCORING)).toEqual(FEDERATION_SCORING_RULE);
    expect(scoringOf(FEDERATION_SCORING_RULE)).toEqual(DEFAULT_SCORING);
  });

  it("reads a stored scoring back", () => {
    expect(parseStoredScoring('{"bestOf":1,"targets":[15]}')).toEqual({
      bestOf: 1,
      targets: [15],
    });
    expect(parseStoredScoring(DEFAULT_TOURNAMENT_SCORING)).toEqual(
      DEFAULT_SCORING
    );
  });

  it.each([
    ["not JSON", "{bestOf:3"],
    ["an array", "[3,[12,12,7]]"],
    ["too few targets", '{"bestOf":3,"targets":[12,12]}'],
    ["a zero target", '{"bestOf":3,"targets":[12,0,7]}'],
    ["a fractional target", '{"bestOf":1,"targets":[7.5]}'],
    ["a text best of", '{"bestOf":"3","targets":[12,12,7]}'],
    [
      "best of more sets than the form allows",
      '{"bestOf":7,"targets":[9,9,9,9,9,9,9]}',
    ],
  ])("refuses a stored scoring that is %s", (_, text) => {
    expect(parseStoredScoring(text)).toBeUndefined();
  });

  it("accepts best of up to the form's limit of 5 sets, and refuses more", () => {
    expect(
      isValidScoring({ bestOf: MAX_BEST_OF, targets: [9, 9, 9, 9, 9] })
    ).toBe(true);
    expect(
      isValidScoring({ bestOf: MAX_BEST_OF + 1, targets: [9, 9, 9, 9, 9, 9] })
    ).toBe(false);
  });

  it("summarizes a scoring as its sets and the target of each set", () => {
    expect(scoringSummary(DEFAULT_SCORING)).toEqual({
      sets: "Mejor de 3",
      targets: "12 · 12 · 7",
    });
    expect(scoringSummary({ bestOf: 1, targets: [15] })).toEqual({
      sets: "1 set",
      targets: "15",
    });
  });

  it("fills the form with one field per set, empty after the last", () => {
    expect(scoringFormValues(DEFAULT_SCORING)).toEqual({
      bestOf: "3",
      targets: ["12", "12", "7", "", ""],
    });
  });
});

describe("validateScoring", () => {
  const input = (bestOf: string, ...targets: string[]) => ({
    bestOf,
    targets,
  });

  it("accepts the federation scoring, ignoring empty fields at the end", () => {
    expect(validateScoring(input("3", "12", "12", "7", "", ""))).toEqual({
      ok: true,
      value: DEFAULT_SCORING,
    });
  });

  it("accepts best of 5 and best of 1, with spaces around the numbers", () => {
    expect(
      validateScoring(input(" 5 ", "10", "10", "10", "10", " 6 "))
    ).toEqual({ ok: true, value: { bestOf: 5, targets: [10, 10, 10, 10, 6] } });
    expect(validateScoring(input("1", "15"))).toEqual({
      ok: true,
      value: { bestOf: 1, targets: [15] },
    });
  });

  it("gives a scoring parseSets accepts", () => {
    const result = validateScoring(input("3", "15", "15", "9"));
    if (!result.ok) throw new Error("expected a valid scoring");

    expect(parseSets("15-10 9-15 9-3", scoringRuleOf(result.value))).toEqual([
      [15, 10],
      [9, 15],
      [9, 3],
    ]);
  });

  it("refuses a target count different from best of", () => {
    expect(validateScoring(input("3", "12", "12"))).toEqual({
      ok: false,
      errors: [
        { field: "targets", message: SCORING_MESSAGES.targetCount(3, 2) },
      ],
    });
    expect(validateScoring(input("1", "12", "7"))).toEqual({
      ok: false,
      errors: [
        { field: "targets", message: SCORING_MESSAGES.targetCount(1, 2) },
      ],
    });
  });

  it.each([
    ["zero", "0"],
    ["negative", "-7"],
    ["fractional", "7.5"],
    ["text", "siete"],
    ["huge", "99999999999999999999"],
  ])("refuses a %s target", (_, target) => {
    expect(validateScoring(input("3", "12", "12", target))).toEqual({
      ok: false,
      errors: [
        { field: "targets", message: SCORING_MESSAGES.targetInvalid(3) },
      ],
    });
  });

  it("refuses a set left empty before a filled one", () => {
    expect(validateScoring(input("3", "12", "", "7"))).toEqual({
      ok: false,
      errors: [
        { field: "targets", message: SCORING_MESSAGES.targetMissing(2) },
      ],
    });
  });

  it.each([
    ["empty", "", SCORING_MESSAGES.bestOfRequired],
    ["zero", "0", SCORING_MESSAGES.bestOfInvalid],
    ["over the maximum", "7", SCORING_MESSAGES.bestOfInvalid],
    ["text", "tres", SCORING_MESSAGES.bestOfInvalid],
  ])("refuses a best of that is %s", (_, bestOf, message) => {
    expect(validateScoring(input(bestOf, "12", "12", "7"))).toEqual({
      ok: false,
      errors: [{ field: "bestOf", message }],
    });
  });

  it("refuses a scoring with no targets", () => {
    expect(validateScoring(input("3", "", "", ""))).toEqual({
      ok: false,
      errors: [
        { field: "targets", message: SCORING_MESSAGES.targetCount(3, 0) },
      ],
    });
  });
});
