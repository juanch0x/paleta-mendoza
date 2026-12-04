import { describe, expect, it } from "vitest";

import {
  CLUB_ID_MAX_LENGTH,
  CLUB_MESSAGES,
  CLUB_NAME_MAX_LENGTH,
  validateClubChanges,
  validateNewClub,
} from "./club-validation";

const LOGOS = ["/images/clubs/regatas.png", "/images/clubs/villa-emilia.png"];
const context = { existingIds: ["regatas"], logoPaths: LOGOS };
const valid = {
  id: "villa-emilia",
  name: "Villa Emilia",
  logoPath: "/images/clubs/villa-emilia.png",
};

describe("validateNewClub", () => {
  it("accepts a valid club", () => {
    expect(validateNewClub(valid, context)).toEqual({ ok: true, value: valid });
  });

  it("trims and lowercases the id, and tidies spaces in the name", () => {
    const result = validateNewClub(
      { ...valid, id: "  Villa-Emilia ", name: "  Villa   Emilia " },
      context
    );

    expect(result).toEqual({ ok: true, value: valid });
  });

  it("rejects a missing id", () => {
    expect(validateNewClub({ ...valid, id: "  " }, context)).toEqual({
      ok: false,
      errors: [{ field: "id", message: CLUB_MESSAGES.idRequired }],
    });
  });

  it.each([
    "villa emilia",
    "maipú",
    "villa_emilia",
    "-regatas",
    "regatas-",
    "villa--emilia",
    "club/1",
  ])("rejects the badly formed id %j", id => {
    expect(validateNewClub({ ...valid, id }, context)).toEqual({
      ok: false,
      errors: [{ field: "id", message: CLUB_MESSAGES.idFormat }],
    });
  });

  it("rejects an id that is too long", () => {
    const id = "a".repeat(CLUB_ID_MAX_LENGTH + 1);

    expect(validateNewClub({ ...valid, id }, context)).toEqual({
      ok: false,
      errors: [{ field: "id", message: CLUB_MESSAGES.idTooLong }],
    });
  });

  it("rejects an id that already exists, whatever its case", () => {
    expect(validateNewClub({ ...valid, id: "Regatas" }, context)).toEqual({
      ok: false,
      errors: [{ field: "id", message: CLUB_MESSAGES.idTaken }],
    });
  });

  it("rejects a missing name", () => {
    expect(validateNewClub({ ...valid, name: " " }, context)).toEqual({
      ok: false,
      errors: [{ field: "name", message: CLUB_MESSAGES.nameRequired }],
    });
  });

  it("rejects a name that is too long", () => {
    const name = "a".repeat(CLUB_NAME_MAX_LENGTH + 1);

    expect(validateNewClub({ ...valid, name }, context)).toEqual({
      ok: false,
      errors: [{ field: "name", message: CLUB_MESSAGES.nameTooLong }],
    });
  });

  it("rejects a missing logo", () => {
    expect(validateNewClub({ ...valid, logoPath: "" }, context)).toEqual({
      ok: false,
      errors: [{ field: "logoPath", message: CLUB_MESSAGES.logoRequired }],
    });
  });

  it("rejects a logo that is not in the list", () => {
    const result = validateNewClub(
      { ...valid, logoPath: "https://example.com/logo.png" },
      context
    );

    expect(result).toEqual({
      ok: false,
      errors: [{ field: "logoPath", message: CLUB_MESSAGES.logoUnknown }],
    });
  });

  it("reports every invalid field at once, in form order", () => {
    const result = validateNewClub({ id: "", name: "", logoPath: "" }, context);

    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors.map(error => error.field)).toEqual([
      "id",
      "name",
      "logoPath",
    ]);
  });
});

describe("invisible characters", () => {
  it("treats a name of only zero-width and control characters as missing", () => {
    const result = validateNewClub(
      { ...valid, name: "\u200b\u200d\u2060\ufeff\u0000\t\n" },
      context
    );

    expect(result).toEqual({
      ok: false,
      errors: [{ field: "name", message: CLUB_MESSAGES.nameRequired }],
    });
  });

  it("removes zero-width characters from the name and turns control characters into spaces", () => {
    const result = validateNewClub(
      { ...valid, name: "\u200bVilla\u00ad\tEmilia\u200f" },
      context
    );

    expect(result).toEqual({ ok: true, value: valid });
  });

  it("counts the name length in code points", () => {
    const atLimit = "🏓".repeat(CLUB_NAME_MAX_LENGTH);

    expect(validateNewClub({ ...valid, name: atLimit }, context)).toEqual({
      ok: true,
      value: { ...valid, name: atLimit },
    });
    expect(
      validateNewClub({ ...valid, name: `${atLimit}🏓` }, context)
    ).toEqual({
      ok: false,
      errors: [{ field: "name", message: CLUB_MESSAGES.nameTooLong }],
    });
  });

  it("does not count stripped zero-width characters toward the name length", () => {
    const name = `${"a".repeat(CLUB_NAME_MAX_LENGTH)}\u200b\u200b`;

    expect(validateNewClub({ ...valid, name }, context)).toEqual({
      ok: true,
      value: { ...valid, name: "a".repeat(CLUB_NAME_MAX_LENGTH) },
    });
  });

  it("removes zero-width characters from the id", () => {
    const result = validateNewClub(
      { ...valid, id: "\u200bvilla-\u200demilia\ufeff" },
      context
    );

    expect(result).toEqual({ ok: true, value: valid });
  });

  it("treats an id of only invisible characters as missing", () => {
    expect(validateNewClub({ ...valid, id: "\u200b\u0000" }, context)).toEqual({
      ok: false,
      errors: [{ field: "id", message: CLUB_MESSAGES.idRequired }],
    });
  });

  it("rejects an id whose words a control character separates", () => {
    expect(validateNewClub({ ...valid, id: "villa\temilia" }, context)).toEqual(
      {
        ok: false,
        errors: [{ field: "id", message: CLUB_MESSAGES.idFormat }],
      }
    );
  });

  it("matches a taken id even when zero-width characters hide in it", () => {
    expect(validateNewClub({ ...valid, id: "rega\u200btas" }, context)).toEqual(
      {
        ok: false,
        errors: [{ field: "id", message: CLUB_MESSAGES.idTaken }],
      }
    );
  });

  it("applies the same rules to an edited name", () => {
    expect(
      validateClubChanges(
        { name: "\u200b\u200b", logoPath: LOGOS[0] },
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
