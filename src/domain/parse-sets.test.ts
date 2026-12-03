import { describe, expect, it } from "vitest";

import { FEDERATION_SCORING_RULE, parseSets } from "./parse-sets.js";

describe("parseSets", () => {
  it("parses a complete three-set result", () => {
    expect(parseSets("12-7 10-12 7-4", FEDERATION_SCORING_RULE)).toEqual([
      [12, 7],
      [10, 12],
      [7, 4],
    ]);
  });

  it("validates every set against the scoring rule supplied by the caller", () => {
    expect(parseSets("21-15", { mejorDe: 1, tantos: [21] })).toEqual([
      [21, 15],
    ]);
  });

  it("treats a blank score as pending", () => {
    expect(parseSets("   ", FEDERATION_SCORING_RULE)).toEqual([]);
  });

  it("accepts a manually entered walkover as a normal result", () => {
    expect(parseSets("12-0 12-0", FEDERATION_SCORING_RULE)).toEqual([
      [12, 0],
      [12, 0],
    ]);
  });

  it("rejects incomplete or inconsistent results", () => {
    expect(() => parseSets("12-7", FEDERATION_SCORING_RULE)).toThrow(
      "dos o tres sets"
    );
    expect(() => parseSets("12-7 10-12", FEDERATION_SCORING_RULE)).toThrow(
      "debe tener tercer set"
    );
    expect(() => parseSets("12-7 12-9 7-4", FEDERATION_SCORING_RULE)).toThrow(
      "no puede tener tercer set"
    );
    expect(() => parseSets("12-7 10-x 7-4", FEDERATION_SCORING_RULE)).toThrow(
      "Set inválido"
    );
  });
});

describe("parseSets with a single set to 21", () => {
  const rule = { mejorDe: 1, tantos: [21] };

  it.each([
    ["21-15", [[21, 15]]],
    ["0-21", [[0, 21]]],
    ["21-20", [[21, 20]]],
  ])("accepts %s", (value, expected) => {
    expect(parseSets(value, rule)).toEqual(expected);
  });

  it.each(["22-20", "21-21", "20-18", "2115", "21-", "21-15 21-10"])(
    "rejects %s",
    value => {
      expect(() => parseSets(value, rule)).toThrow();
    }
  );
});

describe("parseSets with best of 3 to 21, 21 and 15", () => {
  const rule = { mejorDe: 3, tantos: [21, 21, 15] };

  it("ends the match once a side wins two sets", () => {
    expect(parseSets("21-10 21-12", rule)).toEqual([
      [21, 10],
      [21, 12],
    ]);
    expect(() => parseSets("21-10 21-12 15-3", rule)).toThrow();
  });

  it("requires a third set to a 15 target when sets are split", () => {
    expect(parseSets("21-10 12-21 15-3", rule)).toHaveLength(3);
    expect(() => parseSets("21-10 12-21", rule)).toThrow();
    expect(() => parseSets("21-10 12-21 21-3", rule)).toThrow();
  });
});
