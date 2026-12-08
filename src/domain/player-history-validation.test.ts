import { describe, expect, it } from "vitest";

import {
  CATEGORY_ENTRY_MESSAGES,
  displayDate,
  findRepeatedCategory,
  isIsoDate,
  POSITION_MESSAGES,
  validateCategoryEntry,
  validateCategoryEntryDelete,
  validatePositionEntry,
} from "./player-validation";

// Category history and position rules of the players admin (issue 12).

const CATEGORIES = [
  { id: "primera", name: "Primera" },
  { id: "segunda", name: "Segunda" },
  { id: "tercera", name: "Tercera" },
  { id: "cuarta", name: "Cuarta" },
];
// Cuarta, then promoted to Tercera, then demoted back to Cuarta.
const HISTORY = [
  { since: "2025-01-01", categoryId: "cuarta" },
  { since: "2026-01-01", categoryId: "tercera" },
  { since: "2026-08-28", categoryId: "cuarta" },
];
const context = { history: HISTORY, categories: CATEGORIES };

describe("isIsoDate", () => {
  it.each(["2026-08-28", "2024-02-29", "2026-12-31"])(
    "accepts the real date %s",
    date => expect(isIsoDate(date)).toBe(true)
  );

  it.each([
    "2026-02-30",
    "2025-02-29",
    "2026-13-01",
    "2026-00-10",
    "2026-04-31",
    "2026-8-28",
    "28/08/2026",
    "2026-08-28T00:00",
    "",
  ])("refuses %j", date => expect(isIsoDate(date)).toBe(false));
});

describe("displayDate", () => {
  it("shows a stored date as DD/MM/YYYY", () => {
    expect(displayDate("2026-08-28")).toBe("28/08/2026");
  });
});

describe("findRepeatedCategory", () => {
  it("finds two consecutive entries by date with the same category", () => {
    expect(
      findRepeatedCategory([
        { since: "2026-08-28", categoryId: "tercera" },
        { since: "2025-01-01", categoryId: "cuarta" },
        { since: "2026-01-01", categoryId: "tercera" },
      ])
    ).toEqual([
      { since: "2026-01-01", categoryId: "tercera" },
      { since: "2026-08-28", categoryId: "tercera" },
    ]);
  });

  it("finds nothing when every entry changes the category", () => {
    expect(findRepeatedCategory(HISTORY)).toBeUndefined();
  });
});

describe("validateCategoryEntry", () => {
  it("accepts a new entry after the last one, trimmed", () => {
    expect(
      validateCategoryEntry(
        { since: " 2027-03-01 ", categoryId: " tercera " },
        context
      )
    ).toEqual({
      ok: true,
      value: { since: "2027-03-01", categoryId: "tercera" },
    });
  });

  it("refuses an empty date and an empty category", () => {
    expect(
      validateCategoryEntry({ since: "", categoryId: "" }, context)
    ).toEqual({
      ok: false,
      errors: [
        { field: "since", message: CATEGORY_ENTRY_MESSAGES.sinceRequired },
        {
          field: "categoryId",
          message: CATEGORY_ENTRY_MESSAGES.categoryRequired,
        },
      ],
    });
  });

  it("refuses an invalid date", () => {
    expect(
      validateCategoryEntry(
        { since: "2026-02-30", categoryId: "primera" },
        context
      )
    ).toEqual({
      ok: false,
      errors: [
        { field: "since", message: CATEGORY_ENTRY_MESSAGES.sinceInvalid },
      ],
    });
  });

  it("refuses an unknown category", () => {
    expect(
      validateCategoryEntry(
        { since: "2027-01-01", categoryId: "quinta" },
        context
      )
    ).toEqual({
      ok: false,
      errors: [
        {
          field: "categoryId",
          message: CATEGORY_ENTRY_MESSAGES.categoryUnknown,
        },
      ],
    });
  });

  it("refuses a date another entry already has", () => {
    expect(
      validateCategoryEntry(
        { since: "2026-01-01", categoryId: "primera" },
        context
      )
    ).toEqual({
      ok: false,
      errors: [
        {
          field: "since",
          message: CATEGORY_ENTRY_MESSAGES.sinceTaken("01/01/2026"),
        },
      ],
    });
  });

  it("refuses adding the same category as the neighbouring entry", () => {
    expect(
      validateCategoryEntry(
        { since: "2027-01-01", categoryId: "cuarta" },
        context
      )
    ).toEqual({
      ok: false,
      errors: [
        {
          field: "categoryId",
          message: CATEGORY_ENTRY_MESSAGES.sameAsNeighbour(
            "Cuarta",
            "28/08/2026",
            "01/01/2027"
          ),
        },
      ],
    });
  });

  it("refuses adding, between two entries, the category of one of them", () => {
    const result = validateCategoryEntry(
      { since: "2026-05-01", categoryId: "tercera" },
      context
    );
    expect(result).toEqual({
      ok: false,
      errors: [
        {
          field: "categoryId",
          message: CATEGORY_ENTRY_MESSAGES.sameAsNeighbour(
            "Tercera",
            "01/01/2026",
            "01/05/2026"
          ),
        },
      ],
    });
  });

  it("accepts editing an entry's date and category, keeping its own date free", () => {
    expect(
      validateCategoryEntry(
        { since: "2026-09-15", categoryId: "segunda" },
        { ...context, currentSince: "2026-08-28" }
      )
    ).toEqual({
      ok: true,
      value: { since: "2026-09-15", categoryId: "segunda" },
    });
    expect(
      validateCategoryEntry(
        { since: "2026-08-28", categoryId: "segunda" },
        { ...context, currentSince: "2026-08-28" }
      ).ok
    ).toBe(true);
  });

  it("refuses editing an entry to the same category as its neighbour", () => {
    expect(
      validateCategoryEntry(
        { since: "2026-01-01", categoryId: "cuarta" },
        { ...context, currentSince: "2026-01-01" }
      )
    ).toEqual({
      ok: false,
      errors: [
        {
          field: "categoryId",
          message: CATEGORY_ENTRY_MESSAGES.sameAsNeighbour(
            "Cuarta",
            "01/01/2025",
            "01/01/2026"
          ),
        },
      ],
    });
  });

  it("refuses editing an entry's date onto another entry's date", () => {
    expect(
      validateCategoryEntry(
        { since: "2025-01-01", categoryId: "tercera" },
        { ...context, currentSince: "2026-01-01" }
      )
    ).toMatchObject({ ok: false, errors: [{ field: "since" }] });
  });

  it("refuses moving an entry's date so it lands next to its own category", () => {
    // Moving Tercera (2026-01-01) after the last Cuarta leaves Cuarta, Cuarta.
    expect(
      validateCategoryEntry(
        { since: "2027-01-01", categoryId: "tercera" },
        { ...context, currentSince: "2026-01-01" }
      )
    ).toMatchObject({ ok: false, errors: [{ field: "categoryId" }] });
  });
});

describe("validateCategoryEntryDelete", () => {
  it("allows deleting the first or the last entry", () => {
    expect(validateCategoryEntryDelete("2025-01-01", context)).toEqual({
      ok: true,
    });
    expect(validateCategoryEntryDelete("2026-08-28", context)).toEqual({
      ok: true,
    });
  });

  it("refuses a delete that leaves the same category on both sides, naming the row to fix", () => {
    expect(validateCategoryEntryDelete("2026-01-01", context)).toEqual({
      ok: false,
      message: CATEGORY_ENTRY_MESSAGES.deleteLeavesSame(
        "Cuarta",
        "01/01/2025",
        "28/08/2026"
      ),
    });
    expect(CATEGORY_ENTRY_MESSAGES.deleteLeavesSame("Cuarta", "a", "b")).toBe(
      "No se puede borrar: quedarían dos filas seguidas con Cuarta (desde el a y desde el b). Primero cambiá la categoría de la fila desde el b, o borrala."
    );
  });

  it("allows deleting the only entry", () => {
    expect(
      validateCategoryEntryDelete("2026-01-01", {
        history: [{ since: "2026-01-01", categoryId: "tercera" }],
        categories: CATEGORIES,
      })
    ).toEqual({ ok: true });
  });
});

describe("validatePositionEntry", () => {
  const positions = [{ year: 2025, position: "zaguero" as const }];

  it("accepts a new year and position", () => {
    expect(
      validatePositionEntry(
        { year: " 2026 ", position: "delantero" },
        { positions }
      )
    ).toEqual({ ok: true, value: { year: 2026, position: "delantero" } });
  });

  it.each(["1999", "2101", "20x6", "2026.5", "-2026", "02026"])(
    "refuses the year %j",
    year => {
      expect(
        validatePositionEntry({ year, position: "zaguero" }, { positions })
      ).toEqual({
        ok: false,
        errors: [{ field: "year", message: POSITION_MESSAGES.yearInvalid }],
      });
    }
  );

  it("refuses an empty year", () => {
    expect(
      validatePositionEntry({ year: "", position: "zaguero" }, { positions })
    ).toEqual({
      ok: false,
      errors: [{ field: "year", message: POSITION_MESSAGES.yearRequired }],
    });
  });

  it("accepts the edges of the year range", () => {
    for (const year of ["2000", "2100"]) {
      expect(
        validatePositionEntry({ year, position: "zaguero" }, { positions }).ok
      ).toBe(true);
    }
  });

  it("refuses a year that already has a position", () => {
    expect(
      validatePositionEntry(
        { year: "2025", position: "delantero" },
        { positions }
      )
    ).toEqual({
      ok: false,
      errors: [{ field: "year", message: POSITION_MESSAGES.yearTaken(2025) }],
    });
  });

  it.each(["", "arquero", "Delantero"])("refuses the position %j", position => {
    expect(
      validatePositionEntry({ year: "2026", position }, { positions })
    ).toEqual({
      ok: false,
      errors: [
        { field: "position", message: POSITION_MESSAGES.positionInvalid },
      ],
    });
  });

  it("on edit, keeps the year of the row and ignores the typed year", () => {
    expect(
      validatePositionEntry(
        { year: "1900", position: "delantero" },
        { positions, currentYear: 2025 }
      )
    ).toEqual({ ok: true, value: { year: 2025, position: "delantero" } });
  });
});
