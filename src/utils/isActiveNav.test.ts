import { describe, expect, it } from "vitest";

import { isActiveNav } from "./isActiveNav";

describe("isActiveNav", () => {
  it.each([
    "/eventos",
    "/eventos/",
    "/eventos/nucleo-gye-2026/",
    "/eventos/nucleo-gye-2026/agenda/",
  ])("marks Eventos active on %s", pathname => {
    expect(isActiveNav(pathname, "/eventos")).toBe(true);
  });

  it.each(["/", "/torneos/", "/torneos/clausura-regatas-2026/", "/posts"])(
    "does not mark Eventos active on %s",
    pathname => {
      expect(isActiveNav(pathname, "/eventos")).toBe(false);
    }
  );

  it("keeps Torneos apart from Eventos", () => {
    expect(isActiveNav("/eventos/nucleo-gye-2026/", "/torneos")).toBe(false);
    expect(isActiveNav("/torneos/", "/torneos")).toBe(true);
  });
});
