import { describe, expect, it } from "vitest";

import { eventoRobots, isListedEvento, isPublicEvento } from "./evento-listing";

describe("evento listing rule (issue 44)", () => {
  it.each([
    ["in_progress", true, true, true],
    ["finished", true, true, true],
    ["in_progress", false, true, false],
    ["finished", false, true, false],
    ["draft", true, false, false],
    ["draft", false, false, false],
  ] as const)(
    "a %s evento with listed=%s is public by link: %s, listed: %s",
    (status, listed, isPublic, isListed) => {
      expect(isPublicEvento({ status })).toBe(isPublic);
      expect(isListedEvento({ status, listed })).toBe(isListed);
    }
  );
});

describe("eventoRobots (issue 44)", () => {
  it("is noindex for an unlisted evento only", () => {
    expect(eventoRobots({ listed: false })).toBe("noindex");
    expect(eventoRobots({ listed: true })).toBeUndefined();
  });

  it("is none for a record without a listing (a federation tournament)", () => {
    expect(eventoRobots({})).toBeUndefined();
  });
});
