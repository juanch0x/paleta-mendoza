import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  clubMarkClassName,
  clubs,
  DEFAULT_CLUB_MARK_CLASS_NAME,
  type ClubId,
} from "./clubs";

describe("clubs", () => {
  it("registers Club Social Maipú using the existing club mark convention", () => {
    const clubId: ClubId = "club-social-maipu";

    expect(clubs[clubId]).toEqual({
      name: "Club Social Maipú",
      logo: "/images/clubs/club-social-maipu.png",
    });
    expect(clubMarkClassName(clubId)).toBe(clubMarkClassName("regatas"));
  });

  it.each(Object.values(clubs))("provides a public logo for $name", club => {
    const asset = new URL(`../../public${club.logo}`, import.meta.url);

    expect(existsSync(asset)).toBe(true);
  });
});

describe("clubMarkClassName", () => {
  it("keeps the tighter padding for the Gimnasia y Esgrima logo", () => {
    expect(clubMarkClassName("gimnasia-y-esgrima")).toBe(
      "border-accent/70 bg-white p-0.5"
    );
  });

  it.each(["regatas", "club-social-maipu", "villa-emilia"])(
    "uses the default mark for %s",
    clubId => {
      expect(clubMarkClassName(clubId)).toBe(DEFAULT_CLUB_MARK_CLASS_NAME);
    }
  );

  it("falls back to the default mark for a club that only exists in D1", () => {
    expect(clubMarkClassName("club-nuevo")).toBe(DEFAULT_CLUB_MARK_CLASS_NAME);
  });
});
