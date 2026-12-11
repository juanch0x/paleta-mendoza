import { describe, expect, it } from "vitest";

import { panelMenu } from "./menu";

describe("panelMenu", () => {
  it("gives the admin Clubes, Jugadores and Operadores", () => {
    expect(panelMenu({ role: "admin" })).toEqual([
      { section: "clubs", label: "Clubes", href: "/admin/clubes" },
      { section: "players", label: "Jugadores", href: "/admin/jugadores" },
      { section: "operators", label: "Operadores", href: "/admin/operadores" },
    ]);
  });

  it("gives an operator none of the admin-only sections", () => {
    expect(panelMenu({ role: "user" })).toEqual([]);
  });

  it("gives a user with an unknown role nothing", () => {
    expect(panelMenu({ role: "superadmin" })).toEqual([]);
  });
});
