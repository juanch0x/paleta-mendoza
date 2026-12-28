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

  it("marks no section link active on the home page", () => {
    for (const link of ["/posts", "/torneos", "/eventos", "/estadisticas"])
      expect(isActiveNav("/", link)).toBe(false);
  });

  it("marks the home link active only on the home page", () => {
    expect(isActiveNav("/", "/")).toBe(true);
    expect(isActiveNav("/posts/", "/")).toBe(false);
    expect(isActiveNav("/eventos/nucleo-gye-2026/", "/")).toBe(false);
  });

  it("matches whole path segments, so /torneo is apart from /torneos", () => {
    expect(isActiveNav("/torneo/", "/torneos")).toBe(false);
    expect(isActiveNav("/torneo/agenda/", "/torneos")).toBe(false);
    expect(isActiveNav("/torneos/", "/torneo")).toBe(false);
  });

  it.each([
    ["/eventos/", "/eventos"],
    ["/eventos", "/eventos/"],
    ["/eventos/", "/eventos/"],
  ])("ignores a trailing slash (%s for %s)", (pathname, link) => {
    expect(isActiveNav(pathname, link)).toBe(true);
  });
});
