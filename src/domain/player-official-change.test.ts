import { describe, expect, it } from "vitest";

import {
  categoryConfirmation,
  confirmationParagraphs,
  isIsoDate,
  OFFICIAL_MESSAGES,
  planOfficialChange,
  positionConfirmation,
  type CategoryRow,
  type OfficialInput,
  type PositionRow,
} from "./player-official-change";

const CATEGORIES = [
  { id: "primera", name: "Primera", sortOrder: 10 },
  { id: "segunda", name: "Segunda", sortOrder: 20 },
  { id: "tercera", name: "Tercera", sortOrder: 30 },
  { id: "cuarta", name: "Cuarta", sortOrder: 40 },
];
const TODAY = "2026-12-08";
// Cuarta, then promoted to Tercera (the current row).
const HISTORY: CategoryRow[] = [
  { since: "2026-01-01", categoryId: "tercera" },
  { since: "2025-01-01", categoryId: "cuarta" },
];
const POSITIONS: PositionRow[] = [{ year: 2025, position: "zaguero" }];
const context = {
  categories: CATEGORIES,
  history: HISTORY,
  positions: POSITIONS,
  today: TODAY,
};
/** The form as loaded: the latest category with its date, and the position. */
const loaded: OfficialInput = {
  categoryId: "tercera",
  since: "2026-01-01",
  position: "zaguero",
};
const plan = (input: Partial<OfficialInput>, overrides = {}) =>
  planOfficialChange({ ...loaded, ...input }, { ...context, ...overrides });

describe("isIsoDate", () => {
  it.each(["2026-08-28", "2024-02-29"])("accepts %s", date =>
    expect(isIsoDate(date)).toBe(true)
  );
  it.each([
    "2026-02-30",
    "2025-02-29",
    "2026-13-01",
    "2026-8-28",
    "28/08/2026",
  ])("refuses %s", date => expect(isIsoDate(date)).toBe(false));
});

describe("planOfficialChange: category", () => {
  it("writes nothing when the category and Desde are left as loaded", () => {
    expect(plan({})).toEqual({ ok: true, writes: {}, changes: {} });
  });

  it("writes nothing when Desde is cleared", () => {
    expect(plan({ since: "" })).toEqual({ ok: true, writes: {}, changes: {} });
  });

  it("corrects the current row's date to today", () => {
    expect(plan({ since: TODAY })).toMatchObject({
      ok: true,
      writes: {
        category: {
          kind: "update",
          since: "2026-01-01",
          row: { since: TODAY, categoryId: "tercera" },
        },
      },
      changes: {},
    });
  });

  it("plans against the latest row even when it starts after today (imported data)", () => {
    const history = [
      ...HISTORY,
      { since: "2027-01-01", categoryId: "segunda" },
    ];
    expect(
      plan({ categoryId: "segunda", since: "2027-01-01" }, { history })
    ).toEqual({ ok: true, writes: {}, changes: {} });
    expect(plan({ categoryId: "primera", since: TODAY }, { history })).toEqual({
      ok: false,
      errors: [
        {
          field: "since",
          message: OFFICIAL_MESSAGES.sinceNotAfter("01/01/2027", "Segunda"),
        },
      ],
    });
  });

  it("inserts a new row when the category changes from a later date", () => {
    expect(plan({ categoryId: "segunda", since: "2026-08-28" })).toEqual({
      ok: true,
      writes: {
        category: {
          kind: "insert",
          row: { since: "2026-08-28", categoryId: "segunda" },
        },
      },
      changes: {
        category: { fromId: "tercera", toId: "segunda", since: "2026-08-28" },
      },
    });
  });

  it("updates the current row when the category changes on that row's own date", () => {
    expect(plan({ categoryId: "segunda", since: "2026-01-01" })).toMatchObject({
      ok: true,
      writes: {
        category: {
          kind: "update",
          since: "2026-01-01",
          row: { since: "2026-01-01", categoryId: "segunda" },
        },
      },
      changes: { category: { toId: "segunda", mode: "replace" } },
    });
  });

  it("deletes the current row when going back to the previous category on its date (revert)", () => {
    expect(plan({ categoryId: "cuarta", since: "2026-01-01" })).toMatchObject({
      ok: true,
      writes: { category: { kind: "delete", since: "2026-01-01" } },
      changes: {
        category: { fromId: "tercera", toId: "cuarta", mode: "revert" },
      },
    });
  });

  it("corrects the current row's date when only Desde changes", () => {
    expect(plan({ since: "2026-02-15" })).toEqual({
      ok: true,
      writes: {
        category: {
          kind: "update",
          since: "2026-01-01",
          row: { since: "2026-02-15", categoryId: "tercera" },
        },
      },
      changes: {},
    });
  });

  it("refuses a corrected date on or before the previous row's date", () => {
    for (const since of ["2025-01-01", "2024-06-01"]) {
      expect(plan({ since })).toEqual({
        ok: false,
        errors: [
          {
            field: "since",
            message: OFFICIAL_MESSAGES.sinceNotAfter("01/01/2025", "Cuarta"),
          },
        ],
      });
    }
  });

  it("refuses a new category from before the current row's date", () => {
    expect(plan({ categoryId: "segunda", since: "2025-06-01" })).toEqual({
      ok: false,
      errors: [
        {
          field: "since",
          message: OFFICIAL_MESSAGES.sinceNotAfter("01/01/2026", "Tercera"),
        },
      ],
    });
  });

  it("refuses an invalid, empty or future date when the category changes", () => {
    const sinceError = (since: string) =>
      plan({ categoryId: "segunda", since });
    expect(sinceError("2026-02-30")).toEqual({
      ok: false,
      errors: [{ field: "since", message: OFFICIAL_MESSAGES.sinceInvalid }],
    });
    expect(sinceError("")).toEqual({
      ok: false,
      errors: [{ field: "since", message: OFFICIAL_MESSAGES.sinceRequired }],
    });
    expect(sinceError("2026-12-09")).toEqual({
      ok: false,
      errors: [{ field: "since", message: OFFICIAL_MESSAGES.sinceInFuture }],
    });
  });

  it("refuses an unknown category, and no category once the player has one", () => {
    expect(plan({ categoryId: "quinta" })).toEqual({
      ok: false,
      errors: [
        { field: "categoryId", message: OFFICIAL_MESSAGES.categoryUnknown },
      ],
    });
    expect(plan({ categoryId: "" })).toEqual({
      ok: false,
      errors: [
        { field: "categoryId", message: OFFICIAL_MESSAGES.categoryRequired },
      ],
    });
  });

  it("for a player without history: no category writes nothing, a category inserts the first row", () => {
    const empty = { history: [], positions: [] };
    expect(plan({ categoryId: "", position: "" }, empty)).toEqual({
      ok: true,
      writes: {},
      changes: {},
    });
    expect(
      plan({ categoryId: "cuarta", since: "2026-03-01", position: "" }, empty)
    ).toEqual({
      ok: true,
      writes: {
        category: {
          kind: "insert",
          row: { since: "2026-03-01", categoryId: "cuarta" },
        },
      },
      changes: {
        category: { fromId: undefined, toId: "cuarta", since: "2026-03-01" },
      },
    });
  });

  it("never touches rows older than the current one", () => {
    const result = plan({ categoryId: "primera", since: "2026-06-01" });
    expect(result).toMatchObject({
      writes: { category: { kind: "insert" } },
    });
  });
});

describe("planOfficialChange: position", () => {
  it("writes nothing when the position in effect is kept, even from an earlier year", () => {
    expect(plan({ position: "zaguero" })).toEqual({
      ok: true,
      writes: {},
      changes: {},
    });
  });

  it("writes this year's row when the position changes", () => {
    expect(plan({ position: "delantero" })).toEqual({
      ok: true,
      writes: {
        position: {
          kind: "upsert",
          row: { year: 2026, position: "delantero" },
        },
      },
      changes: { position: { from: "zaguero", to: "delantero", year: 2026 } },
    });
  });

  it("overwrites this year's row when it already exists", () => {
    expect(
      plan(
        { position: "zaguero" },
        {
          positions: [
            { year: 2024, position: "delantero" },
            { year: 2026, position: "delantero" },
          ],
        }
      )
    ).toMatchObject({
      writes: {
        position: { kind: "upsert", row: { year: 2026, position: "zaguero" } },
      },
    });
  });

  it("deletes this year's row when going back to the previous year's position", () => {
    expect(
      plan(
        { position: "zaguero" },
        {
          positions: [
            { year: 2025, position: "zaguero" },
            { year: 2026, position: "delantero" },
          ],
        }
      )
    ).toMatchObject({
      writes: { position: { kind: "delete", year: 2026 } },
      changes: {
        position: { from: "delantero", to: "zaguero", revert: true },
      },
    });
  });

  it("refuses an invalid position, and no position once the player has one", () => {
    expect(plan({ position: "arquero" })).toEqual({
      ok: false,
      errors: [
        { field: "position", message: OFFICIAL_MESSAGES.positionInvalid },
      ],
    });
    expect(plan({ position: "" })).toEqual({
      ok: false,
      errors: [
        { field: "position", message: OFFICIAL_MESSAGES.positionRequired },
      ],
    });
  });

  it("reports category and position errors together", () => {
    const result = plan({ categoryId: "quinta", position: "arquero" });
    expect(result.ok ? [] : result.errors.map(error => error.field)).toEqual([
      "categoryId",
      "position",
    ]);
  });
});

describe("confirmation texts", () => {
  it("describes a promotion and a demotion from sort_order", () => {
    expect(
      categoryConfirmation(
        { from: "Tercera", to: "Segunda", since: "2026-08-28" },
        CATEGORIES
      )
    ).toEqual([
      "Vas a registrar un ascenso de Tercera a Segunda desde el 28/08/2026.",
      "Esto queda guardado en el historial del jugador y cambia en qué tabla anual aparece. Cambiá la categoría solo si el jugador ascendió o descendió.",
    ]);
    expect(
      categoryConfirmation(
        { from: "Segunda", to: "Tercera", since: "2026-08-28" },
        CATEGORIES
      )[0]
    ).toBe(
      "Vas a registrar un descenso de Segunda a Tercera desde el 28/08/2026."
    );
  });

  it("describes a revert and a change of the current row", () => {
    expect(
      categoryConfirmation(
        { from: "Tercera", to: "Cuarta", since: "2026-08-28", mode: "revert" },
        CATEGORIES
      )[0]
    ).toBe(
      "Vas a deshacer el cambio a Tercera (se borra el registro del 28/08/2026). Vuelve a figurar en Cuarta."
    );
    expect(
      categoryConfirmation(
        {
          from: "Tercera",
          to: "Segunda",
          since: "2026-08-28",
          mode: "replace",
        },
        CATEGORIES
      )[0]
    ).toBe(
      "Vas a corregir el registro del 28/08/2026: pasa de Tercera a Segunda."
    );
    expect(
      positionConfirmation({
        from: "delantero",
        to: "zaguero",
        year: 2026,
        revert: true,
      })[0]
    ).toBe(
      "Vas a deshacer el cambio a Delantero (se borra el registro de 2026). Vuelve a figurar como Zaguero."
    );
  });

  it("describes a first category", () => {
    expect(
      categoryConfirmation({ to: "Cuarta", since: "2026-03-01" }, CATEGORIES)[0]
    ).toBe("Vas a registrar la categoría Cuarta desde el 01/03/2026.");
  });

  it("describes a position change and a first position", () => {
    expect(
      positionConfirmation({ from: "delantero", to: "zaguero", year: 2026 })
    ).toEqual([
      "Vas a cambiar la posición de Delantero a Zaguero desde 2026.",
      "Esto queda guardado en el historial del jugador. Cambiá la posición solo al comenzar el año, si el jugador va a jugar de zaguero en el circuito de la FMP.",
    ]);
    expect(positionConfirmation({ to: "delantero", year: 2026 })[0]).toBe(
      "Vas a registrar la posición Delantero desde 2026."
    );
  });

  it("joins both changes, category first", () => {
    const result = plan({
      categoryId: "segunda",
      since: "2026-08-28",
      position: "delantero",
    });
    expect(
      result.ok && confirmationParagraphs(result.changes, CATEGORIES)
    ).toEqual([
      "Vas a registrar un ascenso de Tercera a Segunda desde el 28/08/2026.",
      expect.stringContaining("tabla anual"),
      "Vas a cambiar la posición de Zaguero a Delantero desde 2026.",
      expect.stringContaining("jugar de delantero"),
    ]);
  });
});
