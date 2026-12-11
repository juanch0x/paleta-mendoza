import { describe, expect, it } from "vitest";

import {
  dayButtonLabel,
  dayHeading,
  dayOf,
  isRealDay,
  isRealTime,
  timeOf,
} from "./match-schedule";
import {
  checkMatch,
  cleanDay,
  cleanTime,
  MATCH_MESSAGES,
  nextMatchNumber,
  type MatchFormInput,
  type MatchState,
} from "./match-validation";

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
    { id: 10, categoryId: "tercera" },
    { id: 11, categoryId: "tercera" },
    { id: 20, categoryId: "cuarta" },
  ],
  matches: [
    { id: 1, number: 1 },
    { id: 2, number: 4 },
  ],
  ...overrides,
});

const form = (overrides: Partial<MatchFormInput> = {}): MatchFormInput => ({
  categoryId: "tercera",
  stageId: "grupo",
  zone: "a",
  number: "5",
  date: "2027-02-13",
  time: "18:30",
  sideA: "",
  sideB: "",
  note: "",
  ...overrides,
});

const errorsOf = (result: ReturnType<typeof checkMatch>) =>
  result.ok ? [] : result.errors;

describe("checkMatch", () => {
  it("accepts a match with both sides a definir and cleans what was typed", () => {
    expect(checkMatch(form({ note: "  Cancha 2 " }), state())).toEqual({
      ok: true,
      value: {
        categoryId: "tercera",
        stageId: "grupo",
        zone: "A",
        number: 5,
        scheduledAt: "2027-02-13T18:30",
        sideA: null,
        sideB: null,
        note: "Cancha 2",
      },
    });
  });

  it("accepts two pairs of the match's category", () => {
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

  it("refuses a grupo match with no zone, and allows another stage without one", () => {
    expect(errorsOf(checkMatch(form({ zone: " " }), state()))).toEqual([
      { field: "zone", message: MATCH_MESSAGES.zoneRequired },
    ]);
    expect(
      checkMatch(form({ stageId: "semifinal", zone: "" }), state())
    ).toMatchObject({ ok: true, value: { zone: null } });
  });

  it("refuses a zone that is not one letter or digit", () => {
    expect(errorsOf(checkMatch(form({ zone: "AB" }), state()))).toEqual([
      { field: "zone", message: MATCH_MESSAGES.zoneInvalid },
    ]);
  });

  it("refuses an impossible date and time", () => {
    expect(
      errorsOf(checkMatch(form({ date: "2027-02-30", time: "24:10" }), state()))
    ).toEqual([
      { field: "date", message: MATCH_MESSAGES.dateInvalid },
      { field: "time", message: MATCH_MESSAGES.timeInvalid },
    ]);
  });

  it("reads a date typed as day/month/year and a time with one hour digit", () => {
    expect(
      checkMatch(form({ date: "5/2/2027", time: "9:05" }), state())
    ).toMatchObject({ ok: true, value: { scheduledAt: "2027-02-05T09:05" } });
  });

  it("requires a date and a time", () => {
    expect(errorsOf(checkMatch(form({ date: "", time: "" }), state()))).toEqual(
      [
        { field: "date", message: MATCH_MESSAGES.dateRequired },
        { field: "time", message: MATCH_MESSAGES.timeRequired },
      ]
    );
  });

  it("accepts 00:00 and 23:59, and refuses 24:00 and a time with seconds", () => {
    expect(checkMatch(form({ time: "00:00" }), state()).ok).toBe(true);
    expect(checkMatch(form({ time: "23:59" }), state()).ok).toBe(true);
    for (const time of ["24:00", "18:30:00"]) {
      expect(errorsOf(checkMatch(form({ time }), state()))).toEqual([
        { field: "time", message: MATCH_MESSAGES.timeInvalid },
      ]);
    }
  });

  it("refuses dates in other shapes or out of range", () => {
    for (const date of ["5-2-2027", "5/2/27", "0050-02-13", "10000-02-13"]) {
      expect(errorsOf(checkMatch(form({ date }), state()))).toEqual([
        { field: "date", message: MATCH_MESSAGES.dateInvalid },
      ]);
    }
  });

  it("keeps a zone on a stage other than grupo", () => {
    expect(
      checkMatch(form({ stageId: "semifinal", zone: "b" }), state())
    ).toMatchObject({ ok: true, value: { zone: "B" } });
  });

  it("accepts a note of exactly 200 characters", () => {
    expect(checkMatch(form({ note: "x".repeat(200) }), state()).ok).toBe(true);
  });

  it("refuses a used number and suggests the next free one", () => {
    expect(errorsOf(checkMatch(form({ number: "4" }), state()))).toEqual([
      { field: "number", message: MATCH_MESSAGES.numberTaken(4, 5) },
    ]);
  });

  it("lets an edited match keep its own number", () => {
    expect(
      checkMatch(
        form({ number: "4" }),
        state({
          editing: {
            id: 2,
            hasResult: false,
            categoryId: "tercera",
            sideA: null,
            sideB: null,
          },
        })
      ).ok
    ).toBe(true);
  });

  it("refuses a number that is not a whole number above 0", () => {
    for (const number of ["0", "-1", "2.5", "doce"]) {
      expect(errorsOf(checkMatch(form({ number }), state()))).toEqual([
        { field: "number", message: MATCH_MESSAGES.numberInvalid },
      ]);
    }
    expect(errorsOf(checkMatch(form({ number: "" }), state()))).toEqual([
      { field: "number", message: MATCH_MESSAGES.numberRequired },
    ]);
  });

  describe("a match with a result", () => {
    const editing = {
      id: 2,
      hasResult: true,
      categoryId: "tercera",
      sideA: 10,
      sideB: 11,
    };
    const edited = (overrides: Partial<MatchFormInput>) =>
      checkMatch(
        form({ number: "4", sideA: "10", sideB: "11", ...overrides }),
        state({ editing })
      );

    it("accepts the same sides, with other edits", () => {
      expect(edited({ time: "21:00", note: "Cancha 3" }).ok).toBe(true);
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
        errorsOf(
          checkMatch(
            form({ number: "4", sideA: "10", sideB: "12" }),
            state({
              editing,
              pairs: [...state().pairs, { id: 12, categoryId: "tercera" }],
            })
          )
        )
      ).toEqual([{ field: "sideB", message: MATCH_MESSAGES.sidesLocked }]);
    });

    it("refuses a category change", () => {
      expect(
        errorsOf(edited({ categoryId: "cuarta" })).map(e => e.field)
      ).toEqual(["categoryId", "sideA", "sideB"]);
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
          number: "",
          date: "",
          time: "",
          sideA: "10",
          sideB: "10",
        }),
        state()
      )
    );
    expect(errors.map(error => error.field)).toEqual([
      "categoryId",
      "stageId",
      "number",
      "date",
      "time",
      "sideB",
    ]);
  });
});

describe("nextMatchNumber", () => {
  it("is one more than the highest number, or 1 for none", () => {
    expect(nextMatchNumber([3, 1, 7])).toBe(8);
    expect(nextMatchNumber([])).toBe(1);
  });
});

describe("cleanDay and cleanTime", () => {
  it("leave anything they cannot read as typed, for the checks to refuse", () => {
    expect(cleanDay(" 13/2/2027 ")).toBe("2027-02-13");
    expect(cleanDay("mañana")).toBe("mañana");
    expect(cleanTime("7:30")).toBe("07:30");
    expect(cleanTime("7.30")).toBe("7.30");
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
  });
});
