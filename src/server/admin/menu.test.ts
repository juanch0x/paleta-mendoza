import { describe, expect, it } from "vitest";

import { panelHome, panelMenu } from "./menu";

describe("panelMenu", () => {
  it("gives the admin Clubes, Jugadores, Operadores, Torneos and Eventos", () => {
    expect(panelMenu({ id: "u1", role: "admin" })).toEqual([
      { section: "clubs", label: "Clubes", href: "/admin/clubes" },
      { section: "players", label: "Jugadores", href: "/admin/jugadores" },
      { section: "operators", label: "Operadores", href: "/admin/operadores" },
      { section: "tournaments", label: "Torneos", href: "/admin/torneos" },
      { section: "eventos", label: "Eventos", href: "/admin/eventos" },
    ]);
  });

  it("gives an operator only Torneos (their assigned tournaments), no Eventos until issue 38", () => {
    expect(panelMenu({ id: "u2", role: "user" })).toEqual([
      { section: "tournaments", label: "Torneos", href: "/admin/torneos" },
    ]);
  });

  it("gives a user with an unknown role nothing", () => {
    expect(panelMenu({ id: "u3", role: "superadmin" })).toEqual([]);
  });
});

describe("panelHome (what /admin shows)", () => {
  it("shows an operator the Torneos entry only", () => {
    expect(
      panelHome({ id: "u2", role: "user" }).menu.map(i => i.label)
    ).toEqual(["Torneos"]);
  });

  it("shows the admin the whole menu", () => {
    expect(
      panelHome({ id: "u1", role: "admin" }).menu.map(i => i.label)
    ).toEqual(["Clubes", "Jugadores", "Operadores", "Torneos", "Eventos"]);
  });
});
