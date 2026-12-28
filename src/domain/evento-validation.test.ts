import { describe, expect, it } from "vitest";

import {
  CATEGORY_MESSAGES,
  categoryScoringPhrase,
  moveNeighbor,
  pairsCountLabel,
  validateCategoryName,
  validateNewCategory,
} from "./evento-categories";
import { forKind, KIND_WORDS, TOURNAMENT_KINDS } from "./tournament-kind";
import { SCORING_MESSAGES } from "./tournament-scoring";
import {
  EVENTO_SLUG_MESSAGES,
  RESERVED_EVENTO_SLUGS,
  TOURNAMENT_MESSAGES,
  tournamentMessages,
  validateNewEvento,
  validateTournamentDetails,
} from "./tournament-validation";

// The validation shared by federation tournaments and eventos (issue 36),
// run for both kinds, and what is the evento's own: a typed address and
// free categories, each with its scoring.

const clubIds = ["regatas", "gye"];

describe.each(TOURNAMENT_KINDS)("validateTournamentDetails for a %s", kind => {
  const messages = tournamentMessages(kind);

  it("cleans the name and keeps the club", () => {
    expect(
      validateTournamentDetails(
        { name: "  Núcleo   GYE ", clubId: "gye" },
        { clubIds, otherSlugs: [] },
        kind
      )
    ).toEqual({ ok: true, value: { name: "Núcleo GYE", clubId: "gye" } });
  });

  it("asks for the name and the club in the kind's words", () => {
    expect(
      validateTournamentDetails(
        { name: " ", clubId: "" },
        { clubIds, otherSlugs: [] },
        kind
      )
    ).toEqual({
      ok: false,
      errors: [
        { field: "name", message: messages.nameRequired },
        { field: "clubId", message: messages.clubRequired },
      ],
    });
    expect(messages.nameRequired).toContain(KIND_WORDS[kind].noun);
  });
});

describe("the kind's words", () => {
  it("keeps the federation's texts as they are", () => {
    expect(tournamentMessages("federation")).toBe(TOURNAMENT_MESSAGES);
  });

  it("says evento, never torneo, on an evento's texts", () => {
    for (const text of Object.values(tournamentMessages("evento"))) {
      expect(text).not.toMatch(/torneo/i);
    }
    expect(forKind("Este torneo terminó. Los torneos.", "evento")).toBe(
      "Este evento terminó. Los eventos."
    );
  });
});

describe("validateNewEvento", () => {
  const context = { existingSlugs: ["nucleo-gye-2026"], clubIds };

  it("takes the typed address through slugify", () => {
    expect(
      validateNewEvento(
        { name: "Núcleo GYE", slug: " Núcleo GYE 2027 ", clubId: "gye" },
        context
      )
    ).toEqual({
      ok: true,
      value: { slug: "nucleo-gye-2027", name: "Núcleo GYE", clubId: "gye" },
    });
  });

  it("derives the address from the name when it is left empty", () => {
    expect(
      validateNewEvento({ name: "Goma 2027", slug: "", clubId: "gye" }, context)
    ).toMatchObject({ ok: true, value: { slug: "goma-2027" } });
  });

  it.each([
    ["nucleo-gye-2026", EVENTO_SLUG_MESSAGES.slugTaken],
    ["Núcleo GYE 2026", EVENTO_SLUG_MESSAGES.slugTaken],
    ["nuevo", EVENTO_SLUG_MESSAGES.slugReserved],
    ["¡¡!!", EVENTO_SLUG_MESSAGES.slugWithoutLetters],
  ])("refuses the address %s", (slug, message) => {
    expect(
      validateNewEvento({ name: "Núcleo", slug, clubId: "gye" }, context)
    ).toEqual({ ok: false, errors: [{ field: "slug", message }] });
  });

  it("reserves the fixed page under /admin/eventos", () => {
    expect(RESERVED_EVENTO_SLUGS).toContain("nuevo");
  });

  it("asks for the name only once when nothing is typed", () => {
    expect(
      validateNewEvento({ name: "", slug: "", clubId: "x" }, context)
    ).toEqual({
      ok: false,
      errors: [
        {
          field: "name",
          message: tournamentMessages("evento").nameRequired,
        },
        {
          field: "clubId",
          message: tournamentMessages("evento").clubUnknown,
        },
      ],
    });
  });
});

describe("evento categories", () => {
  it("refuses a name another category of the evento has, ignoring case and accents", () => {
    expect(validateCategoryName("nucleo a", ["Núcleo A"])).toEqual({
      ok: false,
      errors: [{ field: "name", message: CATEGORY_MESSAGES.nameTaken }],
    });
    expect(validateCategoryName("  Núcleo   B ", ["Núcleo A"])).toEqual({
      ok: true,
      value: "Núcleo B",
    });
    expect(validateCategoryName(" ", [])).toMatchObject({ ok: false });
    expect(validateCategoryName("x".repeat(41), [])).toEqual({
      ok: false,
      errors: [{ field: "name", message: CATEGORY_MESSAGES.nameTooLong }],
    });
  });

  it("validates a new category's name and scoring together", () => {
    expect(
      validateNewCategory(
        { name: "Mujeres", bestOf: "1", targets: ["21", "", "", "", ""] },
        { otherNames: [] }
      )
    ).toEqual({
      ok: true,
      value: { name: "Mujeres", scoring: { bestOf: 1, targets: [21] } },
    });
    expect(
      validateNewCategory(
        { name: "", bestOf: "2", targets: ["21", "", "", "", ""] },
        { otherNames: [] }
      )
    ).toEqual({
      ok: false,
      errors: [
        { field: "name", message: CATEGORY_MESSAGES.nameRequired },
        { field: "targets", message: SCORING_MESSAGES.targetCount(2, 1) },
      ],
    });
  });

  it("words a category's row", () => {
    expect(categoryScoringPhrase({ bestOf: 1, targets: [21] })).toBe(
      "al mejor de 1 a 21"
    );
    expect(categoryScoringPhrase({ bestOf: 3, targets: [12, 12, 7] })).toBe(
      "al mejor de 3 a 12 · 12 · 7"
    );
    expect([0, 1, 6].map(pairsCountLabel)).toEqual([
      "Sin parejas",
      "1 pareja",
      "6 parejas",
    ]);
  });

  it("finds the category a move trades places with", () => {
    const ordered = [{ id: 3 }, { id: 1 }, { id: 2 }];
    expect(moveNeighbor(ordered, 1, "up")).toEqual({ id: 3 });
    expect(moveNeighbor(ordered, 1, "down")).toEqual({ id: 2 });
    expect(moveNeighbor(ordered, 3, "up")).toBeUndefined();
    expect(moveNeighbor(ordered, 2, "down")).toBeUndefined();
    expect(moveNeighbor(ordered, 9, "up")).toBeUndefined();
  });
});
