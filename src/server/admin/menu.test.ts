import { describe, expect, it } from "vitest";

import { panelHome, panelMenu } from "./menu";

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

describe("panelHome (what /admin shows)", () => {
  it("shows an operator only the Torneos block, with the empty copy", () => {
    expect(panelHome({ role: "user" }, "operator")).toEqual({
      menu: [],
      tournaments: { emptyCopy: "Todavía no tenés torneos asignados." },
    });
  });

  it("shows the admin the menu and no operator Torneos block", () => {
    const home = panelHome({ role: "admin" }, "admin");

    expect(home.menu.map(item => item.label)).toEqual([
      "Clubes",
      "Jugadores",
      "Operadores",
    ]);
    expect(home.tournaments).toBeNull();
  });
});
