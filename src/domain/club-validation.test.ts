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
