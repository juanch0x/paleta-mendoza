import { describe, expect, it } from "vitest";

import {
  CLUB_MESSAGES,
  CLUB_NAME_MAX_LENGTH,
  validateClubChanges,
  validateNewClub,
} from "./club-validation";

const LOGOS = ["/images/clubs/regatas.png", "/images/clubs/villa-emilia.png"];
const context = { existingIds: ["regatas"], logoPaths: LOGOS };
const input = {
  name: "Villa Emilia",
  logoPath: "/images/clubs/villa-emilia.png",
};
const valid = { id: "villa-emilia", ...input };

describe("validateNewClub", () => {
  it("accepts a valid club and derives its id from the name", () => {
    expect(validateNewClub(input, context)).toEqual({ ok: true, value: valid });
  });

  it("derives the id without accents", () => {
    const result = validateNewClub(
      { ...input, name: "Club Social Maipú" },
      context
    );

    expect(result).toEqual({
      ok: true,
      value: { ...input, id: "club-social-maipu", name: "Club Social Maipú" },
    });
  });

  it("tidies spaces in the name", () => {
    const result = validateNewClub(
      { ...input, name: "  Villa   Emilia " },
      context
    );

    expect(result).toEqual({ ok: true, value: valid });
  });

  it("rejects a missing name", () => {
    expect(validateNewClub({ ...input, name: " " }, context)).toEqual({
      ok: false,
      errors: [{ field: "name", message: CLUB_MESSAGES.nameRequired }],
    });
  });

  it("rejects a name that is too long", () => {
    const name = "a".repeat(CLUB_NAME_MAX_LENGTH + 1);

    expect(validateNewClub({ ...input, name }, context)).toEqual({
      ok: false,
      errors: [{ field: "name", message: CLUB_MESSAGES.nameTooLong }],
    });
  });

  it("rejects a name without letters or digits, which gives no id", () => {
    expect(validateNewClub({ ...input, name: "🏓 ¡!" }, context)).toEqual({
      ok: false,
      errors: [{ field: "name", message: CLUB_MESSAGES.nameWithoutLetters }],
    });
  });

  it("rejects a name equivalent to an existing club's (same id)", () => {
    expect(validateNewClub({ ...input, name: "  REGATÁS! " }, context)).toEqual(
      {
        ok: false,
        errors: [{ field: "name", message: CLUB_MESSAGES.nameTaken }],
      }
    );
  });

  it("rejects a missing logo", () => {
    expect(validateNewClub({ ...input, logoPath: "" }, context)).toEqual({
      ok: false,
      errors: [{ field: "logoPath", message: CLUB_MESSAGES.logoRequired }],
    });
  });

  it("rejects a logo that is not in the list", () => {
    const result = validateNewClub(
      { ...input, logoPath: "https://example.com/logo.png" },
      context
    );

    expect(result).toEqual({
      ok: false,
      errors: [{ field: "logoPath", message: CLUB_MESSAGES.logoUnknown }],
    });
  });

  it("reports every invalid field at once, in form order", () => {
    const result = validateNewClub({ name: "", logoPath: "" }, context);

    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors.map(error => error.field)).toEqual([
      "name",
      "logoPath",
    ]);
  });
});

describe("invisible characters", () => {
  it("treats a name of only zero-width and control characters as missing", () => {
    const result = validateNewClub(
      { ...input, name: "​‍⁠﻿\u0000\t\n" },
      context
    );

    expect(result).toEqual({
      ok: false,
      errors: [{ field: "name", message: CLUB_MESSAGES.nameRequired }],
    });
  });

  it("removes zero-width characters from the name and turns control characters into spaces", () => {
    const result = validateNewClub(
      { ...input, name: "​Villa­\tEmilia‏" },
      context
    );

    expect(result).toEqual({ ok: true, value: valid });
  });

  it("counts the name length in code points", () => {
    const atLimit = `a${"🏓".repeat(CLUB_NAME_MAX_LENGTH - 1)}`;

    expect(validateNewClub({ ...input, name: atLimit }, context)).toEqual({
      ok: true,
      value: { ...input, id: "a", name: atLimit },
    });
    expect(
      validateNewClub({ ...input, name: `${atLimit}🏓` }, context)
    ).toEqual({
      ok: false,
      errors: [{ field: "name", message: CLUB_MESSAGES.nameTooLong }],
    });
  });

  it("does not count stripped zero-width characters toward the name length", () => {
    const name = `${"a".repeat(CLUB_NAME_MAX_LENGTH)}​​`;

    expect(validateNewClub({ ...input, name }, context)).toMatchObject({
      ok: true,
      value: { name: "a".repeat(CLUB_NAME_MAX_LENGTH) },
    });
  });

  it("matches an existing club even when zero-width characters hide in the name", () => {
    expect(validateNewClub({ ...input, name: "Rega​tas" }, context)).toEqual({
      ok: false,
      errors: [{ field: "name", message: CLUB_MESSAGES.nameTaken }],
    });
  });

  it("applies the same rules to an edited name", () => {
    expect(
      validateClubChanges(
        { name: "​​", logoPath: LOGOS[0] },
        { logoPaths: LOGOS }
      )
    ).toEqual({
      ok: false,
      errors: [{ field: "name", message: CLUB_MESSAGES.nameRequired }],
    });
  });
});

describe("validateClubChanges", () => {
  it("accepts a new name and logo", () => {
    const result = validateClubChanges(
      { name: " Regatas  Mendoza ", logoPath: "/images/clubs/regatas.png" },
      { logoPaths: LOGOS }
    );

    expect(result).toEqual({
      ok: true,
      value: { name: "Regatas Mendoza", logoPath: "/images/clubs/regatas.png" },
    });
  });

  it("rejects a missing name and an unknown logo", () => {
    const result = validateClubChanges(
      { name: "", logoPath: "/images/clubs/otro.png" },
      { logoPaths: LOGOS }
    );

    expect(result).toEqual({
      ok: false,
      errors: [
        { field: "name", message: CLUB_MESSAGES.nameRequired },
        { field: "logoPath", message: CLUB_MESSAGES.logoUnknown },
      ],
    });
  });
});
