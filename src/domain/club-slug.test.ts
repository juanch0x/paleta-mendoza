import { describe, expect, it } from "vitest";

import { CLUB_ID_MAX_LENGTH, codePointLength, slugify } from "./club-slug";
import { CLUB_ID_PATTERN } from "./club-validation";

describe("slugify", () => {
  it.each([
    ["Club Social Maipú", "club-social-maipu"],
    ["Gimnasia y Esgrima", "gimnasia-y-esgrima"],
    ["Peñarol", "penarol"],
    ["ÁÉÍÓÚ äëïöü ÑÇ", "aeiou-aeiou-nc"],
    ["Club  Atlético   San Martín", "club-atletico-san-martin"],
    ["Regatas (Mendoza) S.A.", "regatas-mendoza-s-a"],
    ["  ¡Villa Emilia!  ", "villa-emilia"],
    ["Club 25 de Mayo", "club-25-de-mayo"],
    ["Villa—Emilia / Sur", "villa-emilia-sur"],
    ["Pelota 🏓 Club", "pelota-club"],
  ])("turns %j into %j", (name, slug) => {
    expect(slugify(name)).toBe(slug);
  });

  it("strips zero-width characters and treats control characters as spaces", () => {
    expect(slugify("Villa​­\tEmilia﻿")).toBe("villa-emilia");
    expect(slugify("Rega‍tas")).toBe("regatas");
  });

  it.each(["", "   ", "🏓🎾", "¡¿?!", "—…", "​\u0000"])(
    "is empty for a name without letters or digits (%j)",
    name => {
      expect(slugify(name)).toBe("");
    }
  );

  it("caps the slug length without leaving a hyphen at the end", () => {
    const slug = slugify(`${"a".repeat(CLUB_ID_MAX_LENGTH - 1)} bcd`);

    expect(slug).toBe("a".repeat(CLUB_ID_MAX_LENGTH - 1));
    expect(codePointLength(slugify("x".repeat(200)))).toBe(CLUB_ID_MAX_LENGTH);
  });

  it("always returns a valid id or an empty string", () => {
    for (const name of ["Ñandú-- Club", "--a--b--", "Ü", "a_b.c"]) {
      const slug = slugify(name);
      expect(slug === "" || CLUB_ID_PATTERN.test(slug)).toBe(true);
    }
  });
});
