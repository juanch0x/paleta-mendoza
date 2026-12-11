import { describe, expect, it } from "vitest";

import { landingPathFor } from "./paths";

describe("landingPathFor", () => {
  it.each([
    ["/admin", "/admin"],
    ["/admin/clubes?creado=regatas", "/admin/clubes?creado=regatas"],
    ["/admin/operadores", "/admin/operadores"],
  ])("lands the admin on the page asked for (%s)", (asked, landing) => {
    expect(landingPathFor("admin", asked)).toBe(landing);
  });

  it.each([
    ["/admin", "/admin"],
    // The Torneos section is open to operators, so the landing keeps the
    // path. Until issue 21 adds the /admin/torneos routes, Astro matches the
    // catch-all /admin/[...path], and the middleware answers 403 there.
    ["/admin/torneos/clausura-2027", "/admin/torneos/clausura-2027"],
    ["/admin/clubes", "/admin"],
    ["/admin/jugadores/agustin-flores/editar", "/admin"],
    ["/admin/operadores?x=1", "/admin"],
    ["/admin/no-existe", "/admin"],
  ])("lands an operator who asked for %s on %s", (asked, landing) => {
    expect(landingPathFor("user", asked)).toBe(landing);
  });

  it.each([undefined, null, "superadmin"])(
    "lands a user with role %s on /admin",
    role => {
      expect(landingPathFor(role, "/admin/clubes")).toBe("/admin");
    }
  );
});
