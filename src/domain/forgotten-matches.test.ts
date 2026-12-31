import { describe, expect, it } from "vitest";

import { forgottenMatches } from "./forgotten-matches";
import { mendozaToday } from "./match-schedule";

const TODAY = "2027-02-13";

/** A match without a result, unless `played`. */
const match = (id: number, scheduledAt: string | null, played = false) => ({
  id,
  scheduledAt,
  sets: played ? ([[12, 8]] as [number, number][]) : null,
});

const forgotten = (matches: ReturnType<typeof match>[], today = TODAY) =>
  [...forgottenMatches(matches, today)].sort();

describe("forgottenMatches", () => {
  it("forgets no match of today while no later one has a result, however late it is", () => {
    expect(
      forgotten([
        match(1, "2027-02-13T00:05"),
        match(2, "2027-02-13T09:00"),
        match(3, "2027-02-13T23:00"),
      ])
    ).toEqual([]);
  });

  it("forgets a match once a later one has a result, the same day or another", () => {
    expect(
      forgotten([
        match(1, "2027-02-13T09:00"),
        match(2, "2027-02-13T10:00", true),
      ])
    ).toEqual([1]);
    expect(
      forgotten([
        match(1, "2027-02-13T09:00"),
        match(2, "2027-02-14T08:00", true),
      ])
    ).toEqual([1]);
    expect(
      forgotten([
        match(1, "2027-02-14T09:00"),
        match(2, "2027-02-15T08:00", true),
      ])
    ).toEqual([1]);
  });

  it("does not depend on the order the matches come in", () => {
    expect(
      forgotten([
        match(2, "2027-02-13T10:00", true),
        match(1, "2027-02-13T09:00"),
      ])
    ).toEqual([1]);
  });

  it("is not moved by the result of an earlier match, nor of one at the same time", () => {
    expect(
      forgotten([
        match(1, "2027-02-13T09:00", true),
        match(2, "2027-02-13T10:00"),
        match(3, "2027-02-13T10:00", true),
      ])
    ).toEqual([]);
  });

  it("forgets every match before the last one with a result, and none after it", () => {
    expect(
      forgotten([
        match(1, "2027-02-13T09:00"),
        match(2, "2027-02-13T10:00"),
        match(3, "2027-02-13T11:00", true),
        match(4, "2027-02-13T12:00"),
      ])
    ).toEqual([1, 2]);
  });

  it("forgets a match whose day is before today, with no result loaded at all", () => {
    expect(
      forgotten([match(1, "2027-02-12T23:59"), match(2, "2027-02-13T00:00")])
    ).toEqual([1]);
  });

  it("turns the day at midnight in Mendoza, not in UTC", () => {
    const matches = [match(1, "2027-02-13T20:00")];

    // 23:59 on the 13th in Mendoza, though UTC is already on the 14th.
    expect(
      forgotten(matches, mendozaToday(new Date("2027-02-14T02:59:00Z")))
    ).toEqual([]);
    expect(
      forgotten(matches, mendozaToday(new Date("2027-02-14T03:00:00Z")))
    ).toEqual([1]);
  });

  it("never forgets a match with no date, and its result proves nothing", () => {
    expect(
      forgotten([match(1, null), match(2, "2027-02-13T09:00", true)])
    ).toEqual([]);
    expect(
      forgotten([match(1, "2027-02-13T09:00"), match(2, null, true)])
    ).toEqual([]);
  });

  it("counts an empty result (sets: []) as none", () => {
    const empty = (id: number, scheduledAt: string) => ({
      ...match(id, scheduledAt),
      sets: [],
    });

    expect(
      forgotten([
        empty(1, "2027-02-13T09:00"),
        match(2, "2027-02-13T10:00", true),
      ])
    ).toEqual([1]);
    expect(
      forgotten([match(1, "2027-02-13T09:00"), empty(2, "2027-02-13T10:00")])
    ).toEqual([]);
  });

  it("no longer forgets a match once the later result is cleared", () => {
    const earlier = match(1, "2027-02-13T09:00");

    expect(forgotten([earlier, match(2, "2027-02-13T10:00", true)])).toEqual([
      1,
    ]);
    expect(forgotten([earlier, match(2, "2027-02-13T10:00")])).toEqual([]);
  });
});
