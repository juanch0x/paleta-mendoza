import { describe, expect, it } from "vitest";

import { panelHome, panelMenu } from "./menu";

describe("panelMenu", () => {
  it("gives the admin Clubes, Jugadores, Operadores and Torneos", () => {
    expect(panelMenu({ id: "u1", role: "admin" })).toEqual([
      { section: "clubs", label: "Clubes", href: "/admin/clubes" },
      { section: "players", label: "Jugadores", href: "/admin/jugadores" },
      { section: "operators", label: "Operadores", href: "/admin/operadores" },
      { section: "tournaments", label: "Torneos", href: "/admin/torneos" },
    ]);
  });

  it("gives an operator no entry: not even Torneos until issue 26", () => {
    expect(panelMenu({ id: "u2", role: "user" })).toEqual([]);
  });

  it("gives a user with an unknown role nothing", () => {
    expect(panelMenu({ id: "u3", role: "superadmin" })).toEqual([]);
  });
});

describe("panelHome (what /admin shows)", () => {
  it("shows an operator only the Torneos block, with the empty copy", () => {
    expect(panelHome({ id: "u2", role: "user" }, "operator")).toEqual({
      menu: [],
      tournaments: { emptyCopy: "Todavía no tenés torneos asignados." },
    });
  });

  it("shows the admin the menu and no operator Torneos block", () => {
    const home = panelHome({ id: "u1", role: "admin" }, "admin");

    expect(home.menu.map(item => item.label)).toEqual([
      "Clubes",
      "Jugadores",
      "Operadores",
      "Torneos",
    ]);
    expect(home.tournaments).toBeNull();
  });
});
