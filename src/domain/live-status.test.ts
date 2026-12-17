import { describe, expect, it } from "vitest";

import {
  delaySentence,
  hasLiveStatus,
  LIVE_STATUS_MESSAGES,
  liveStatusSummary,
  NOTICE_MAX_LENGTH,
  noticeHeading,
  noticeTime,
  noticeUpdatedAt,
  validateLiveStatus,
} from "./live-status";

describe("validateLiveStatus", () => {
  it("takes a whole number of minutes", () => {
    expect(validateLiveStatus({ delay: " 20 ", notice: "" })).toEqual({
      ok: true,
      value: { delayMinutes: 20, notice: null },
    });
  });

  it.each([
    ["empty", ""],
    ["blank", "   "],
    ["zero", "0"],
    ["zeros", "00"],
  ])("stores no delay for %s", (_, delay) => {
    expect(validateLiveStatus({ delay, notice: "" })).toEqual({
      ok: true,
      value: { delayMinutes: null, notice: null },
    });
  });

  it.each([
    ["a negative number", "-5"],
    ["text", "veinte"],
    ["a decimal", "2.5"],
    ["a decimal with a comma", "2,5"],
    ["a number with units", "20 min"],
  ])("refuses %s", (_, delay) => {
    expect(validateLiveStatus({ delay, notice: "" })).toEqual({
      ok: false,
      errors: [{ field: "delay", message: LIVE_STATUS_MESSAGES.delayNotWhole }],
    });
  });

  it("refuses a delay longer than ten hours", () => {
    expect(validateLiveStatus({ delay: "601", notice: "" })).toEqual({
      ok: false,
      errors: [{ field: "delay", message: LIVE_STATUS_MESSAGES.delayTooLong }],
    });
    expect(validateLiveStatus({ delay: "600", notice: "" })).toMatchObject({
      ok: true,
      value: { delayMinutes: 600 },
    });
  });

  it("cleans the notice: invisible characters, line breaks and extra spaces", () => {
    expect(
      validateLiveStatus({
        delay: "",
        notice: "  Cancha 2​\n\nsin   luz  ",
      })
    ).toEqual({
      ok: true,
      value: { delayMinutes: null, notice: "Cancha 2 sin luz" },
    });
  });

  it("takes a notice of exactly the cap, counted in characters", () => {
    const notice = "🏓".repeat(NOTICE_MAX_LENGTH);

    expect(validateLiveStatus({ delay: "", notice })).toEqual({
      ok: true,
      value: { delayMinutes: null, notice },
    });
  });

  it("refuses a notice over the cap", () => {
    expect(
      validateLiveStatus({
        delay: "",
        notice: "a".repeat(NOTICE_MAX_LENGTH + 1),
      })
    ).toEqual({
      ok: false,
      errors: [
        { field: "notice", message: LIVE_STATUS_MESSAGES.noticeTooLong },
      ],
    });
  });

  it("reports both fields at once", () => {
    const result = validateLiveStatus({
      delay: "-1",
      notice: "a".repeat(NOTICE_MAX_LENGTH + 1),
    });

    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors.map(error => error.field)).toEqual([
      "delay",
      "notice",
    ]);
  });
});

describe("noticeUpdatedAt", () => {
  const now = new Date("2026-12-17T18:40:00.000Z");
  const stored = {
    notice: "Llueve",
    noticeUpdatedAt: "2026-12-17T15:00:00.000Z",
  };

  it("is now for a new notice", () => {
    expect(noticeUpdatedAt(stored, "Cancha 2 sin luz", now)).toBe(
      "2026-12-17T18:40:00.000Z"
    );
  });

  it("keeps the stored time when the notice did not change", () => {
    expect(noticeUpdatedAt(stored, "Llueve", now)).toBe(
      "2026-12-17T15:00:00.000Z"
    );
  });

  it("is none without a notice", () => {
    expect(noticeUpdatedAt(stored, null, now)).toBeNull();
  });
});

describe("the public text", () => {
  it.each([
    [20, "Los partidos vienen con ~20 min de demora"],
    [60, "Los partidos vienen con ~1 h de demora"],
    [90, "Los partidos vienen con ~1 h 30 min de demora"],
  ])("says a %i-minute delay as %s", (minutes, sentence) => {
    expect(delaySentence(minutes)).toBe(sentence);
  });

  it("shows the notice time in Argentina time", () => {
    expect(noticeTime("2026-12-17T18:40:00.000Z")).toBe("15:40");
    expect(noticeTime("2026-12-18T02:05:00.000Z")).toBe("23:05");
    // Midnight is 00, not 24.
    expect(noticeTime("2026-12-17T03:05:00.000Z")).toBe("00:05");
    expect(noticeHeading("2026-12-17T18:40:00.000Z")).toBe(
      "Aviso (actualizado 15:40):"
    );
  });

  it("drops an unreadable time", () => {
    expect(noticeTime("no es una fecha")).toBe("");
    expect(noticeHeading("no es una fecha")).toBe("Aviso:");
    expect(noticeHeading(null)).toBe("Aviso:");
  });

  it("has something to show with a delay, a notice or both", () => {
    expect(hasLiveStatus({ delayMinutes: 20, notice: null })).toBe(true);
    expect(hasLiveStatus({ delayMinutes: null, notice: "Llueve" })).toBe(true);
    expect(hasLiveStatus({ delayMinutes: null, notice: null })).toBe(false);
    expect(hasLiveStatus(undefined)).toBe(false);
  });
});

describe("liveStatusSummary", () => {
  it.each([
    [
      { delayMinutes: 20, notice: "Cancha 2 sin luz" },
      "Demora: 20 min · Aviso: Cancha 2 sin luz",
    ],
    [{ delayMinutes: 20, notice: null }, "Demora: 20 min"],
    [{ delayMinutes: null, notice: "Llueve" }, "Aviso: Llueve"],
    [{ delayMinutes: null, notice: null }, "Sin demora ni aviso"],
  ])("summarizes %o as %s", (status, summary) => {
    expect(liveStatusSummary(status)).toBe(summary);
  });
});
