import { describe, expect, it } from "vitest";

import {
  categoryConfirmation,
  confirmationParagraphs,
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
/** The form as loaded: the latest category and the position. */
const loaded: OfficialInput = { categoryId: "tercera", position: "zaguero" };
const plan = (input: Partial<OfficialInput>, overrides = {}) =>
  planOfficialChange({ ...loaded, ...input }, { ...context, ...overrides });

describe("planOfficialChange: category", () => {
  it("writes nothing when the category is left as loaded", () => {
    expect(plan({})).toEqual({ ok: true, writes: {}, changes: {} });
  });

  it("inserts a row from today when the category changes", () => {
    expect(plan({ categoryId: "segunda" })).toEqual({
      ok: true,
      writes: {
        category: {
          kind: "insert",
          row: { since: TODAY, categoryId: "segunda" },
        },
      },
      changes: { category: { fromId: "tercera", toId: "segunda" } },
    });
  });

  it("inserts a new row when going back to the previous category on a later day", () => {
    // The current row is from 2026-01-01: going back to Cuarta is a new
    // descenso from today, not an undo.
    expect(plan({ categoryId: "cuarta" })).toEqual({
      ok: true,
      writes: {
        category: {
          kind: "insert",
          row: { since: TODAY, categoryId: "cuarta" },
        },
      },
      changes: { category: { fromId: "tercera", toId: "cuarta" } },
    });
  });

  describe("on the day of the latest row", () => {
    // Tercera, then promoted to Segunda today.
    const history: CategoryRow[] = [
      ...HISTORY,
      { since: TODAY, categoryId: "segunda" },
    ];

    it("updates today's row instead of inserting a second one", () => {
      expect(plan({ categoryId: "primera" }, { history })).toEqual({
        ok: true,
        writes: {
          category: {
            kind: "update",
            since: TODAY,
            categoryId: "primera",
          },
        },
        // The result is a change from the row before today's.
        changes: { category: { fromId: "tercera", toId: "primera" } },
      });
    });

    it("deletes today's row when going back to the previous category (same-day undo)", () => {
      expect(plan({ categoryId: "tercera" }, { history })).toEqual({
        ok: true,
        writes: { category: { kind: "delete", since: TODAY } },
        changes: {
          category: { fromId: "segunda", toId: "tercera", mode: "revert" },
        },
      });
    });

    it("updates the player's only row, recorded today", () => {
      expect(
        plan(
          { categoryId: "segunda" },
          { history: [{ since: TODAY, categoryId: "tercera" }] }
        )
      ).toEqual({
        ok: true,
        writes: {
          category: {
            kind: "update",
            since: TODAY,
            categoryId: "segunda",
          },
        },
        changes: {
          category: { fromId: "tercera", toId: "segunda", mode: "replace" },
        },
      });
    });
  });

  it("refuses a change while the latest row starts after today (imported data)", () => {
    const history = [
      ...HISTORY,
      { since: "2027-01-01", categoryId: "segunda" },
    ];
    expect(plan({ categoryId: "segunda" }, { history })).toEqual({
      ok: true,
      writes: {},
      changes: {},
    });
    expect(plan({ categoryId: "primera" }, { history })).toEqual({
      ok: false,
      errors: [
        {
          field: "categoryId",
          message: OFFICIAL_MESSAGES.categoryStartsLater(
            "01/01/2027",
            "Segunda"
          ),
        },
      ],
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

  it("for a player without history: no category writes nothing, a category inserts the first row from today", () => {
    const empty = { history: [], positions: [] };
    expect(plan({ categoryId: "", position: "" }, empty)).toEqual({
      ok: true,
      writes: {},
      changes: {},
    });
    expect(plan({ categoryId: "cuarta", position: "" }, empty)).toEqual({
      ok: true,
      writes: {
        category: {
          kind: "insert",
          row: { since: TODAY, categoryId: "cuarta" },
        },
      },
      changes: { category: { toId: "cuarta" } },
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

  it("reads the first row as the position before its year", () => {
    const positions: PositionRow[] = [{ year: 2027, position: "zaguero" }];
    expect(plan({ position: "zaguero" }, { positions })).toEqual({
      ok: true,
      writes: {},
      changes: {},
    });
    expect(plan({ position: "delantero" }, { positions })).toMatchObject({
      writes: {
        position: {
          kind: "upsert",
          row: { year: 2026, position: "delantero" },
        },
      },
      changes: { position: { from: "zaguero", to: "delantero", year: 2026 } },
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
  it("describes a promotion and a demotion from sort_order, from today", () => {
    expect(
      categoryConfirmation({ from: "Tercera", to: "Segunda" }, CATEGORIES)
    ).toEqual([
      "Vas a registrar un ascenso de Tercera a Segunda a partir de hoy.",
      "Esto queda guardado en el historial del jugador y cambia en qué tabla anual aparece. Cambiá la categoría solo si el jugador ascendió o descendió.",
    ]);
    expect(
      categoryConfirmation({ from: "Segunda", to: "Tercera" }, CATEGORIES)[0]
    ).toBe("Vas a registrar un descenso de Segunda a Tercera a partir de hoy.");
  });

  it("describes a same-day undo and a correction of the only row", () => {
    expect(
      categoryConfirmation(
        { from: "Segunda", to: "Tercera", mode: "revert" },
        CATEGORIES
      )[0]
    ).toBe(
      "Vas a deshacer el cambio a Segunda registrado hoy. Vuelve a figurar en Tercera."
    );
    expect(
      categoryConfirmation(
        { from: "Tercera", to: "Segunda", mode: "replace" },
        CATEGORIES
      )[0]
    ).toBe(
      "Vas a corregir la categoría registrada hoy: pasa de Tercera a Segunda."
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

  it("describes a first category as also counting for past tournaments", () => {
    expect(categoryConfirmation({ to: "Cuarta" }, CATEGORIES)[0]).toBe(
      "Vas a registrar la categoría Cuarta. También cuenta para los torneos anteriores."
    );
  });

  it("describes a position change, and a first position as also counting for past tournaments", () => {
    expect(
      positionConfirmation({ from: "delantero", to: "zaguero", year: 2026 })
    ).toEqual([
      "Vas a cambiar la posición de Delantero a Zaguero desde 2026.",
      "Esto queda guardado en el historial del jugador. Cambiá la posición solo al comenzar el año, si el jugador va a jugar de zaguero en el circuito de la FMP.",
    ]);
    expect(positionConfirmation({ to: "delantero", year: 2026 })[0]).toBe(
      "Vas a registrar la posición Delantero. También cuenta para los torneos anteriores."
    );
  });

  it("joins both changes, category first", () => {
    const result = plan({ categoryId: "segunda", position: "delantero" });
    expect(
      result.ok && confirmationParagraphs(result.changes, CATEGORIES)
    ).toEqual([
      "Vas a registrar un ascenso de Tercera a Segunda a partir de hoy.",
      expect.stringContaining("tabla anual"),
      "Vas a cambiar la posición de Zaguero a Delantero desde 2026.",
      expect.stringContaining("jugar de delantero"),
    ]);
  });
});
