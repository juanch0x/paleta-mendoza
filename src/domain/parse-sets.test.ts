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
