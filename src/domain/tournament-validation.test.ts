import { describe, expect, it } from "vitest";

import { DEFAULT_SCORING, SCORING_MESSAGES } from "./tournament-scoring";
import {
  TOURNAMENT_MESSAGES,
  TOURNAMENT_NAME_MAX_LENGTH,
  validateNewTournament,
  validateTournamentDetails,
} from "./tournament-validation";

const clubIds = ["regatas", "villa-emilia"];
const federation = { bestOf: "3", targets: ["12", "12", "7", "", ""] };
const context = { existingSlugs: ["clausura-regatas-2026"], clubIds };

describe("validateNewTournament", () => {
  it("cleans the name and derives the slug from it", () => {
    expect(
      validateNewTournament(
        {
          name: "  Apertura ·  Villa Emilia ",
          clubId: "villa-emilia",
          ...federation,
        },
        context
      )
    ).toEqual({
      ok: true,
      value: {
        slug: "apertura-villa-emilia",
        name: "Apertura · Villa Emilia",
        clubId: "villa-emilia",
        scoring: DEFAULT_SCORING,
      },
    });
  });

  it("refuses a name whose slug already exists", () => {
    expect(
      validateNewTournament(
        { name: "Clausura Regatas 2026", clubId: "regatas", ...federation },
        context
      )
    ).toEqual({
      ok: false,
      errors: [{ field: "name", message: TOURNAMENT_MESSAGES.nameTaken }],
    });
  });

  it.each([
    ["empty", "   ", TOURNAMENT_MESSAGES.nameRequired],
    ["only punctuation", "· · ·", TOURNAMENT_MESSAGES.nameWithoutLetters],
    [
      "too long",
      "a".repeat(TOURNAMENT_NAME_MAX_LENGTH + 1),
      TOURNAMENT_MESSAGES.nameTooLong,
    ],
    ["the slug of a fixed page", "Nuevo", TOURNAMENT_MESSAGES.nameReserved],
  ])("refuses a name that is %s", (_, name, message) => {
    expect(
      validateNewTournament({ name, clubId: "regatas", ...federation }, context)
    ).toEqual({ ok: false, errors: [{ field: "name", message }] });
  });

  it.each([
    ["missing", "", TOURNAMENT_MESSAGES.clubRequired],
    ["unknown", "no-existe", TOURNAMENT_MESSAGES.clubUnknown],
  ])("refuses a club that is %s", (_, clubId, message) => {
    expect(
      validateNewTournament(
        { name: "Apertura", clubId, ...federation },
        context
      )
    ).toEqual({ ok: false, errors: [{ field: "clubId", message }] });
  });

  it("reports every field at once, the scoring included", () => {
    const result = validateNewTournament(
      { name: "", clubId: "", bestOf: "3", targets: ["12", "12"] },
      context
    );

    expect(result).toEqual({
      ok: false,
      errors: [
        { field: "name", message: TOURNAMENT_MESSAGES.nameRequired },
        { field: "clubId", message: TOURNAMENT_MESSAGES.clubRequired },
        { field: "targets", message: SCORING_MESSAGES.targetCount(3, 2) },
      ],
    });
  });
});

describe("validateTournamentDetails", () => {
  const otherSlugs = ["clausura-regatas-2026"];

  it("refuses a new name whose slug another tournament has, as on create", () => {
    expect(
      validateTournamentDetails(
        { name: "Clausura · Regatas 2026", clubId: "regatas" },
        { clubIds, otherSlugs }
      )
    ).toEqual({
      ok: false,
      errors: [{ field: "name", message: TOURNAMENT_MESSAGES.nameTaken }],
    });
  });

  it("accepts a changed spelling of its own name: its slug is not another's", () => {
    expect(
      validateTournamentDetails(
        { name: "Apertura  Regatas", clubId: "villa-emilia" },
        { clubIds, otherSlugs }
      )
    ).toEqual({
      ok: true,
      value: { name: "Apertura Regatas", clubId: "villa-emilia" },
    });
  });

  it("refuses an empty name and an unknown club", () => {
    expect(
      validateTournamentDetails(
        { name: " ", clubId: "no-existe" },
        { clubIds, otherSlugs }
      )
    ).toEqual({
      ok: false,
      errors: [
        { field: "name", message: TOURNAMENT_MESSAGES.nameRequired },
        { field: "clubId", message: TOURNAMENT_MESSAGES.clubUnknown },
      ],
    });
  });
});
