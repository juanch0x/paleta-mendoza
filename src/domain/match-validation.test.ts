import { describe, expect, it } from "vitest";

import {
  dayButtonLabel,
  dayChipParts,
  dayHeading,
  dayOf,
  isRealDay,
  isRealTime,
  mendozaToday,
  timeOf,
} from "./match-schedule";
import {
  checkMatch,
  MATCH_MESSAGES,
  repeatedPairing,
  sameTimeMatch,
  zonesOf,
  type MatchFormInput,
  type MatchInput,
  type MatchPairing,
  type MatchSlot,
  type MatchState,
} from "./match-validation";

/** Tercera has zones A (10, 11) and B (12); Cuarta has none. */
const state = (overrides: Partial<MatchState> = {}): MatchState => ({
  categories: [
    { id: "tercera", name: "Tercera" },
    { id: "cuarta", name: "Cuarta" },
  ],
  stages: [
    { id: "grupo", name: "Grupo" },
    { id: "semifinal", name: "Semifinal" },
  ],
  pairs: [
    { id: 10, categoryId: "tercera", zone: "A" },
    { id: 11, categoryId: "tercera", zone: "A" },
    { id: 12, categoryId: "tercera", zone: "B" },
    { id: 20, categoryId: "cuarta", zone: null },
    { id: 21, categoryId: "cuarta", zone: null },
  ],
  today: "2027-02-10",
  timetable: [],
  ...overrides,
});

const form = (overrides: Partial<MatchFormInput> = {}): MatchFormInput => ({
  categoryId: "tercera",
  stageId: "grupo",
  zone: "a",
  scheduledAt: "2027-02-13T18:30",
  sideA: "",
  sideB: "",
  note: "",
  ...overrides,
});

const errorsOf = (result: ReturnType<typeof checkMatch>) =>
  result.ok ? [] : result.errors;

const editingOf = (
  overrides: Partial<NonNullable<MatchState["editing"]>> = {}
): NonNullable<MatchState["editing"]> => ({
  id: 2,
  hasResult: false,
  categoryId: "tercera",
  sideA: null,
  sideB: null,
  scheduledAt: "2027-02-13T18:30",
  ...overrides,
});

describe("checkMatch", () => {
  it("accepts a match with both sides a definir and cleans what was typed", () => {
    expect(checkMatch(form({ note: "  Cancha 2 " }), state())).toEqual({
      ok: true,
      value: {
        categoryId: "tercera",
        stageId: "grupo",
        zone: "A",
        scheduledAt: "2027-02-13T18:30",
        sideA: null,
        sideB: null,
        note: "Cancha 2",
      },
    });
  });

  it("accepts two pairs of the match's category and zone", () => {
    const result = checkMatch(form({ sideA: "10", sideB: "11" }), state());
    expect(result).toMatchObject({ ok: true, value: { sideA: 10, sideB: 11 } });
  });

  it("refuses a side from another category next to that side", () => {
    expect(errorsOf(checkMatch(form({ sideB: "20" }), state()))).toEqual([
      { field: "sideB", message: MATCH_MESSAGES.sideWrongCategory("Tercera") },
    ]);
  });

  it("refuses a side that is not a pair of the tournament", () => {
    expect(errorsOf(checkMatch(form({ sideA: "99" }), state()))).toEqual([
      { field: "sideA", message: MATCH_MESSAGES.sideUnknown },
    ]);
    expect(errorsOf(checkMatch(form({ sideA: "x" }), state()))).toEqual([
      { field: "sideA", message: MATCH_MESSAGES.sideUnknown },
    ]);
  });

  it("refuses the same pair on both sides", () => {
    expect(
      errorsOf(checkMatch(form({ sideA: "10", sideB: "10" }), state()))
    ).toEqual([{ field: "sideB", message: MATCH_MESSAGES.sameSides }]);
  });

  describe("the zone", () => {
    it("requires a zone for a group match of a category with zones", () => {
      expect(errorsOf(checkMatch(form({ zone: " " }), state()))).toEqual([
        { field: "zone", message: MATCH_MESSAGES.zoneRequired },
      ]);
    });

    it("refuses a zone none of the category's pairs has", () => {
      for (const zone of ["C", "AB"]) {
        expect(errorsOf(checkMatch(form({ zone }), state()))).toEqual([
          { field: "zone", message: MATCH_MESSAGES.zoneUnknown("Tercera") },
        ]);
      }
    });

    it("refuses a side of another zone of the category", () => {
      expect(
        errorsOf(checkMatch(form({ sideA: "10", sideB: "12" }), state()))
      ).toEqual([
        { field: "sideB", message: MATCH_MESSAGES.sideWrongZone("A") },
      ]);
      expect(
        checkMatch(form({ zone: "B", sideA: "12" }), state())
      ).toMatchObject({ ok: true, value: { zone: "B", sideA: 12 } });
    });

    it("stores no zone for any other stage, whatever was posted", () => {
      expect(
        checkMatch(
          form({ stageId: "semifinal", zone: "b", sideA: "10", sideB: "12" }),
          state()
        )
      ).toMatchObject({
        ok: true,
        value: { zone: null, sideA: 10, sideB: 12 },
      });
    });

    it("refuses a group match in a category without zones", () => {
      expect(
        errorsOf(checkMatch(form({ categoryId: "cuarta", zone: "" }), state()))
      ).toEqual([
        {
          field: "stageId",
          message: MATCH_MESSAGES.groupWithoutZones("Cuarta"),
        },
      ]);
      expect(
        checkMatch(
          form({ categoryId: "cuarta", stageId: "semifinal", zone: "" }),
          state()
        )
      ).toMatchObject({ ok: true, value: { zone: null } });
    });
  });

  describe("the day and time", () => {
    it("requires them and refuses an impossible one", () => {
      expect(errorsOf(checkMatch(form({ scheduledAt: " " }), state()))).toEqual(
        [{ field: "scheduledAt", message: MATCH_MESSAGES.scheduledAtRequired }]
      );
      for (const scheduledAt of [
        "2027-02-30T18:30",
        "2027-02-13T24:00",
        "2027-02-13T18:30:00",
        "2027-02-13",
        "13/2/2027 18:30",
        "2100-01-01T10:00",
      ]) {
        expect(errorsOf(checkMatch(form({ scheduledAt }), state()))).toEqual([
          { field: "scheduledAt", message: MATCH_MESSAGES.scheduledAtInvalid },
        ]);
      }
    });

    it("accepts today at any hour, and refuses yesterday", () => {
      for (const scheduledAt of ["2027-02-10T00:00", "2027-02-10T23:59"])
        expect(checkMatch(form({ scheduledAt }), state()).ok).toBe(true);
      expect(
        errorsOf(checkMatch(form({ scheduledAt: "2027-02-09T23:59" }), state()))
      ).toEqual([
        { field: "scheduledAt", message: MATCH_MESSAGES.scheduledAtPast },
      ]);
    });

    it("lets an edit keep a past date, even with a new time, but not move to another past day", () => {
      const editing = editingOf({ scheduledAt: "2027-02-01T18:30" });
      for (const scheduledAt of ["2027-02-01T18:30", "2027-02-01T20:00"])
        expect(
          checkMatch(
            form({ scheduledAt, note: "Cancha 3" }),
            state({ editing })
          ).ok
        ).toBe(true);
      expect(
        errorsOf(
          checkMatch(
            form({ scheduledAt: "2027-02-02T18:30" }),
            state({ editing })
          )
        )
      ).toEqual([
        { field: "scheduledAt", message: MATCH_MESSAGES.scheduledAtPast },
      ]);
    });
  });

  describe("two matches at the same time", () => {
    /** One Cuarta match on Saturday at 18:30, and one with no time yet. */
    const timetable: MatchSlot[] = [
      {
        id: 7,
        scheduledAt: "2027-02-13T18:30",
        label: "Cuarta · Eva Ruiz / Ana Díaz vs A definir",
      },
      { id: 8, scheduledAt: null, label: "Cuarta · A definir vs A definir" },
    ];
    const sameTime = {
      field: "scheduledAt",
      message:
        "Ya hay un partido a esa hora: Cuarta · Eva Ruiz / Ana Díaz vs A definir. Elegí otro horario.",
    };

    it("refuses a new match at the same day and minute as another, of any category", () => {
      expect(errorsOf(checkMatch(form(), state({ timetable })))).toEqual([
        sameTime,
      ]);
      expect(MATCH_MESSAGES.sameTime(timetable[0].label)).toBe(
        sameTime.message
      );
    });

    it("accepts another minute of the same day", () => {
      expect(
        checkMatch(
          form({ scheduledAt: "2027-02-13T18:31" }),
          state({ timetable })
        ).ok
      ).toBe(true);
    });

    it("does not compare a match with itself on an edit", () => {
      const editing = editingOf({ id: 7, scheduledAt: "2027-02-13T20:00" });
      expect(checkMatch(form(), state({ timetable, editing })).ok).toBe(true);
    });

    it("refuses an edit that moves a match to a taken time", () => {
      const editing = editingOf({ scheduledAt: "2027-02-13T20:00" });
      expect(
        errorsOf(checkMatch(form(), state({ timetable, editing })))
      ).toEqual([sameTime]);
    });

    it("refuses an edit that keeps a past day but moves to a taken minute of it", () => {
      const past: MatchSlot[] = [
        {
          id: 7,
          scheduledAt: "2027-02-01T18:30",
          label: "Cuarta · A definir vs A definir",
        },
      ];
      const editing = editingOf({ scheduledAt: "2027-02-01T20:00" });
      expect(
        errorsOf(
          checkMatch(
            form({ scheduledAt: "2027-02-01T18:30" }),
            state({ timetable: past, editing })
          )
        )
      ).toEqual([
        {
          field: "scheduledAt",
          message: MATCH_MESSAGES.sameTime("Cuarta · A definir vs A definir"),
        },
      ]);
    });

    it("lets an edit that keeps its time save, even if another match was already there", () => {
      const editing = editingOf({ scheduledAt: "2027-02-13T18:30" });
      expect(
        checkMatch(form({ note: "Cancha 3" }), state({ timetable, editing })).ok
      ).toBe(true);
    });

    it("never counts a match with no time as a clash", () => {
      expect(sameTimeMatch("2027-02-13T18:31", timetable)).toBeUndefined();
      expect(sameTimeMatch("2027-02-13T18:30", timetable)?.id).toBe(7);
      expect(sameTimeMatch("2027-02-13T18:30", timetable, 7)).toBeUndefined();
    });
  });

  describe("a correction to a finished tournament (issue 30)", () => {
    const finished = (editing = editingOf()) =>
      state({ finished: true, editing });

    it("accepts a past date, new or kept", () => {
      expect(
        checkMatch(form({ scheduledAt: "2026-11-02T10:00" }), finished()).ok
      ).toBe(true);
    });

    it("lets the sides of a match with a result change, both of them chosen", () => {
      const editing = editingOf({ hasResult: true, sideA: 10, sideB: 11 });
      expect(
        checkMatch(form({ sideA: "11", sideB: "10" }), finished(editing)).ok
      ).toBe(true);
      expect(
        errorsOf(
          checkMatch(form({ sideA: "10", sideB: "" }), finished(editing))
        )
      ).toEqual([
        { field: "sideB", message: MATCH_MESSAGES.sidesRequiredWithResult },
      ]);
    });

    it("still refuses a pair of another category", () => {
      const editing = editingOf({ hasResult: true, sideA: 10, sideB: 11 });
      expect(
        errorsOf(
          checkMatch(
            form({
              categoryId: "cuarta",
              stageId: "semifinal",
              zone: "",
              sideA: "10",
              sideB: "20",
            }),
            finished(editing)
          )
        )
      ).toEqual([
        { field: "sideA", message: MATCH_MESSAGES.sideWrongCategory("Cuarta") },
      ]);
    });
  });

  it("accepts a note of exactly 200 characters", () => {
    expect(checkMatch(form({ note: "x".repeat(200) }), state()).ok).toBe(true);
  });

  describe("a match with a result", () => {
    const editing = editingOf({ hasResult: true, sideA: 10, sideB: 11 });
    const edited = (overrides: Partial<MatchFormInput>) =>
      checkMatch(
        form({ sideA: "10", sideB: "11", ...overrides }),
        state({ editing })
      );

    it("accepts the same sides, with other edits", () => {
      expect(
        edited({ scheduledAt: "2027-02-13T21:00", note: "Cancha 3" }).ok
      ).toBe(true);
    });

    it("refuses swapping the sides, which would flip the winner", () => {
      expect(errorsOf(edited({ sideA: "11", sideB: "10" }))).toEqual([
        { field: "sideA", message: MATCH_MESSAGES.sidesLocked },
        { field: "sideB", message: MATCH_MESSAGES.sidesLocked },
      ]);
    });

    it("refuses replacing or emptying a side", () => {
      expect(errorsOf(edited({ sideB: "" }))).toEqual([
        { field: "sideB", message: MATCH_MESSAGES.sidesLocked },
      ]);
      expect(
        errorsOf(edited({ zone: "", stageId: "semifinal", sideB: "12" }))
      ).toEqual([{ field: "sideB", message: MATCH_MESSAGES.sidesLocked }]);
    });

    it("refuses a category change", () => {
      expect(
        errorsOf(edited({ categoryId: "cuarta" })).map(e => e.field)
      ).toEqual(["categoryId", "stageId", "sideA", "sideB"]);
      expect(errorsOf(edited({ categoryId: "cuarta" }))[0]).toEqual({
        field: "categoryId",
        message: MATCH_MESSAGES.sidesLocked,
      });
    });
  });

  it("refuses an unknown category or stage and a note that is too long", () => {
    expect(
      errorsOf(
        checkMatch(
          form({
            categoryId: "quinta",
            stageId: "octavos",
            note: "x".repeat(201),
          }),
          state()
        )
      )
    ).toEqual([
      { field: "categoryId", message: MATCH_MESSAGES.categoryUnknown },
      { field: "stageId", message: MATCH_MESSAGES.stageUnknown },
      { field: "note", message: MATCH_MESSAGES.noteTooLong },
    ]);
  });

  it("lists every error once, in form order", () => {
    const errors = errorsOf(
      checkMatch(
        form({
          categoryId: "",
          stageId: "",
          scheduledAt: "",
          sideA: "10",
          sideB: "10",
        }),
        state()
      )
    );
    expect(errors.map(error => error.field)).toEqual([
      "categoryId",
      "stageId",
      "scheduledAt",
      "sideB",
    ]);
  });
});

describe("zonesOf", () => {
  it("lists a category's pair zones once, in order, and none for a category without zones", () => {
    const { pairs } = state();
    expect(zonesOf([...pairs].reverse(), "tercera")).toEqual(["A", "B"]);
    expect(zonesOf(pairs, "cuarta")).toEqual([]);
  });
});

describe("repeatedPairing", () => {
  const value = (overrides: Partial<MatchInput> = {}): MatchInput => ({
    categoryId: "tercera",
    stageId: "grupo",
    zone: "A",
    scheduledAt: "2027-02-14T10:00",
    sideA: 10,
    sideB: 11,
    note: null,
    ...overrides,
  });
  const stored: MatchPairing = {
    id: 1,
    categoryId: "tercera",
    stageId: "grupo",
    zone: "A",
    sideA: 11,
    sideB: 10,
  };

  it("finds the same two pairs in either order in the same category, stage and zone", () => {
    expect(repeatedPairing(value(), [stored])).toBe(stored);
    expect(repeatedPairing(value({ sideA: 11, sideB: 10 }), [stored])).toBe(
      stored
    );
  });

  it("finds nothing in another stage, zone or category, or with a side a definir", () => {
    expect(
      repeatedPairing(value({ stageId: "semifinal", zone: null }), [stored])
    ).toBeUndefined();
    expect(
      repeatedPairing(value(), [{ ...stored, zone: "B" }])
    ).toBeUndefined();
    expect(
      repeatedPairing(value(), [{ ...stored, categoryId: "cuarta" }])
    ).toBeUndefined();
    expect(
      repeatedPairing(value({ sideB: null }), [{ ...stored, sideA: null }])
    ).toBeUndefined();
  });

  it("on an edit, asks only when the sides change, and never about the match itself", () => {
    const edited = { id: 2, sideA: 10, sideB: 11 };
    const both = [stored, { ...stored, id: 2, sideA: 10, sideB: 11 }];
    expect(repeatedPairing(value(), both, edited)).toBeUndefined();
    expect(
      repeatedPairing(value(), both, { id: 2, sideA: 10, sideB: null })
    ).toBe(stored);
    expect(
      repeatedPairing(value(), [{ ...stored, id: 2 }], {
        id: 2,
        sideA: null,
        sideB: null,
      })
    ).toBeUndefined();
  });
});

describe("mendozaToday", () => {
  it("is the date in Mendoza (UTC-3), not the server's UTC date", () => {
    expect(mendozaToday(new Date("2027-02-11T02:59:00Z"))).toBe("2027-02-10");
    expect(mendozaToday(new Date("2027-02-11T03:00:00Z"))).toBe("2027-02-11");
  });
});

describe("match schedule", () => {
  it("knows real days and times", () => {
    expect(isRealDay("2028-02-29")).toBe(true);
    expect(isRealDay("2027-02-29")).toBe(false);
    expect(isRealDay("2027-2-1")).toBe(false);
    expect(isRealTime("00:00")).toBe(true);
    expect(isRealTime("23:59")).toBe(true);
    expect(isRealTime("23:60")).toBe(false);
    expect(isRealTime("24:00")).toBe(false);
    expect(isRealTime("18:30:00")).toBe(false);
  });

  it("keeps match dates in 2000 to 2099", () => {
    expect(isRealDay("2000-01-01")).toBe(true);
    expect(isRealDay("2099-12-31")).toBe(true);
    expect(isRealDay("0050-02-13")).toBe(false);
    expect(isRealDay("1999-12-31")).toBe(false);
    expect(isRealDay("2100-01-01")).toBe(false);
    expect(isRealDay("10000-01-01")).toBe(false);
  });

  it("splits a stored scheduled_at into its day and time", () => {
    expect(dayOf("2027-02-13T18:30")).toBe("2027-02-13");
    expect(timeOf("2027-02-13T18:30")).toBe("18:30");
    expect(dayOf(null)).toBeUndefined();
  });

  it("names a day by its weekday, whatever the server's time zone", () => {
    expect(dayHeading("2027-02-13")).toBe("Sábado 13 de febrero");
    expect(dayButtonLabel("2027-02-14")).toBe("Domingo 14/2");
    expect(dayChipParts("2027-10-07")).toEqual({
      weekday: "Jue",
      date: "7/10",
    });
    expect(dayChipParts("2027-02-13")).toEqual({
      weekday: "Sáb",
      date: "13/2",
    });
  });
});
