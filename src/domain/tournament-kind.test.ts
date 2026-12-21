import { describe, expect, it } from "vitest";

import {
  forKind,
  ONE_PAIR_PER_PLAYER,
  scoringOfMatch,
} from "./tournament-kind";

// The one place the scoring of a match is chosen by kind (issue 37).

const TO_21 = { bestOf: 1, targets: [21] };
const BEST_OF_3 = { bestOf: 3, targets: [12, 12, 7] };

describe("scoringOfMatch", () => {
  it("is the tournament's for the federation, whatever the category", () => {
    expect(scoringOfMatch({ scoring: BEST_OF_3 }, "tercera")).toBe(BEST_OF_3);
    expect(scoringOfMatch({ scoring: undefined }, "tercera")).toBeUndefined();
  });

  it("is the match's category's for an evento", () => {
    const evento = {
      kind: "evento" as const,
      scoring: undefined,
      categoryScorings: { "100": TO_21, "101": BEST_OF_3 },
    };
    expect(scoringOfMatch(evento, "100")).toBe(TO_21);
    expect(scoringOfMatch(evento, "101")).toBe(BEST_OF_3);
  });

  it("is none for a category that is not the evento's, even an inherited key", () => {
    const evento = {
      kind: "evento" as const,
      scoring: BEST_OF_3,
      categoryScorings: { "100": TO_21 },
    };
    expect(scoringOfMatch(evento, "999")).toBeUndefined();
    expect(scoringOfMatch(evento, "constructor")).toBeUndefined();
  });
});

describe("the kinds' pair rule", () => {
  it("keeps a federation player in one pair per category, not an evento's", () => {
    expect(ONE_PAIR_PER_PLAYER).toEqual({ federation: true, evento: false });
  });
});

describe("forKind", () => {
  it("says evento for torneo, keeping the case", () => {
    expect(forKind("Este torneo terminó.", "evento")).toBe(
      "Este evento terminó."
    );
    expect(forKind("Torneos", "evento")).toBe("Eventos");
    expect(forKind("Este torneo terminó.", "federation")).toBe(
      "Este torneo terminó."
    );
  });
});
