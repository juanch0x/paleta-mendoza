import { describe, expect, it } from "vitest";

import {
  cleanPlayerName,
  findPlayerWithSameName,
  PLAYER_MESSAGES,
  PLAYER_NAME_MAX_LENGTH,
  validateNewPlayer,
  validatePlayerChanges,
} from "./player-validation";

const FLORES = { slug: "agustin-flores", name: "Agustín Flores" };
// Renamed after creation: the slug kept the first name.
const RENAMED = { slug: "juan-perez", name: "Juan Pérez (Regatas)" };
const context = {
  players: [FLORES, RENAMED],
  clubIds: ["regatas", "villa-emilia"],
};
const input = { name: "Alma Astesiano", clubId: "regatas" };

describe("cleanPlayerName", () => {
  it("strips invisible characters, trims and collapses spaces", () => {
    expect(cleanPlayerName(" Alma​\t  Astesiano﻿ ")).toBe("Alma Astesiano");
  });
});

describe("validateNewPlayer", () => {
  it("accepts a valid player and derives the slug from the name", () => {
    expect(validateNewPlayer(input, context)).toEqual({
      ok: true,
      value: {
        slug: "alma-astesiano",
        name: "Alma Astesiano",
        clubId: "regatas",
      },
    });
  });

  it("accepts a player without a club", () => {
    expect(validateNewPlayer({ ...input, clubId: "" }, context)).toEqual({
      ok: true,
      value: { slug: "alma-astesiano", name: "Alma Astesiano", clubId: null },
    });
  });

  it("derives the slug without accents and tidies spaces", () => {
    const result = validateNewPlayer(
      { ...input, name: "  Íñigo   Peña " },
      context
    );

    expect(result).toEqual({
      ok: true,
      value: { slug: "inigo-pena", name: "Íñigo Peña", clubId: "regatas" },
    });
  });

  it("rejects an empty name", () => {
    expect(validateNewPlayer({ ...input, name: "   " }, context)).toEqual({
      ok: false,
      errors: [{ field: "name", message: PLAYER_MESSAGES.nameRequired }],
    });
  });

  it("rejects a name made only of invisible characters", () => {
    expect(validateNewPlayer({ ...input, name: "​﻿\t" }, context)).toEqual({
      ok: false,
      errors: [{ field: "name", message: PLAYER_MESSAGES.nameRequired }],
    });
  });

  it("rejects a name that is too long, counting code points", () => {
    const fits = "🏓a".repeat(PLAYER_NAME_MAX_LENGTH / 2);
    expect(validateNewPlayer({ ...input, name: fits }, context).ok).toBe(true);

    const name = "a".repeat(PLAYER_NAME_MAX_LENGTH + 1);
    expect(validateNewPlayer({ ...input, name }, context)).toEqual({
      ok: false,
      errors: [{ field: "name", message: PLAYER_MESSAGES.nameTooLong }],
    });
  });

  it("rejects a name without letters or digits, which gives no slug", () => {
    expect(validateNewPlayer({ ...input, name: "🏓 ¡!" }, context)).toEqual({
      ok: false,
      errors: [{ field: "name", message: PLAYER_MESSAGES.nameWithoutLetters }],
    });
  });

  it("rejects a duplicate name and points to the existing player", () => {
    expect(
      validateNewPlayer({ ...input, name: " AGUSTIN  flores " }, context)
    ).toEqual({
      ok: false,
      errors: [
        {
          field: "name",
          message: PLAYER_MESSAGES.nameTaken,
          existing: FLORES,
        },
      ],
    });
  });

  it("rejects the slug a renamed player kept, and their current name", () => {
    for (const name of ["Juan Perez", "Juan Pérez (Regatas)"]) {
      const result = validateNewPlayer({ ...input, name }, context);
      expect(result).toEqual({
        ok: false,
        errors: [
          {
            field: "name",
            message: PLAYER_MESSAGES.nameTaken,
            existing: RENAMED,
          },
        ],
      });
    }
  });

  it("rejects an unknown club", () => {
    expect(
      validateNewPlayer({ ...input, clubId: "no-existe" }, context)
    ).toEqual({
      ok: false,
      errors: [{ field: "clubId", message: PLAYER_MESSAGES.clubUnknown }],
    });
  });

  it("reports every invalid field at once", () => {
    const result = validateNewPlayer(
      { name: "", clubId: "no-existe" },
      context
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.map(error => error.field)).toEqual([
        "name",
        "clubId",
      ]);
    }
  });
});

describe("validatePlayerChanges", () => {
  const edit = { ...context, slug: FLORES.slug };

  it("accepts a rename without touching the slug", () => {
    expect(
      validatePlayerChanges({ name: "Agustín Flores Díaz", clubId: "" }, edit)
    ).toEqual({
      ok: true,
      value: { name: "Agustín Flores Díaz", clubId: null },
    });
  });

  it("accepts the player's own name, in any spelling", () => {
    expect(
      validatePlayerChanges(
        { name: "agustin flores", clubId: "villa-emilia" },
        edit
      )
    ).toEqual({
      ok: true,
      value: { name: "agustin flores", clubId: "villa-emilia" },
    });
  });

  it("rejects a rename to another player's name", () => {
    expect(
      validatePlayerChanges({ name: "Juan Pérez", clubId: "" }, edit)
    ).toEqual({
      ok: false,
      errors: [
        {
          field: "name",
          message: PLAYER_MESSAGES.nameTaken,
          existing: RENAMED,
        },
      ],
    });
  });

  it("rejects an empty name and an unknown club", () => {
    expect(
      validatePlayerChanges({ name: " ", clubId: "no-existe" }, edit)
    ).toEqual({
      ok: false,
      errors: [
        { field: "name", message: PLAYER_MESSAGES.nameRequired },
        { field: "clubId", message: PLAYER_MESSAGES.clubUnknown },
      ],
    });
  });
});

describe("findPlayerWithSameName", () => {
  it("skips the player being edited", () => {
    expect(
      findPlayerWithSameName("agustin-flores", [FLORES], "agustin-flores")
    ).toBeUndefined();
    expect(findPlayerWithSameName("agustin-flores", [FLORES])).toEqual(FLORES);
  });
});
