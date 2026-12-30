import { describe, expect, it } from "vitest";

import { moreSections, panelAccount, panelMenu, panelNav } from "./menu";

const admin = { id: "u1", role: "admin" };
const operator = { id: "u2", role: "user" };

describe("panelMenu", () => {
  it("gives the admin Torneos, Eventos, Jugadores, Clubes and Operadores", () => {
    expect(panelMenu(admin)).toEqual([
      { section: "tournaments", label: "Torneos", href: "/admin/torneos" },
      { section: "eventos", label: "Eventos", href: "/admin/eventos" },
      { section: "players", label: "Jugadores", href: "/admin/jugadores" },
      { section: "clubs", label: "Clubes", href: "/admin/clubes" },
      { section: "operators", label: "Operadores", href: "/admin/operadores" },
    ]);
  });

  it("gives an operator Torneos and Eventos (their assigned ones, issue 38)", () => {
    expect(panelMenu(operator)).toEqual([
      { section: "tournaments", label: "Torneos", href: "/admin/torneos" },
      { section: "eventos", label: "Eventos", href: "/admin/eventos" },
    ]);
  });

  it("gives a user with an unknown role nothing", () => {
    expect(panelMenu({ id: "u3", role: "superadmin" })).toEqual([]);
  });
});

describe("panelNav (the fixed menu)", () => {
  const labels = (items: { label: string }[]) => items.map(i => i.label);
  /** The marked entries, as `label: aria-current`. */
  const marked = (items: { label: string; current?: string }[]) =>
    items.filter(i => i.current).map(i => `${i.label}: ${i.current}`);

  it.each([
    ["the admin", admin],
    ["an operator", operator],
  ])(
    "gives %s Inicio, Torneos, Eventos and Más in the bottom bar",
    (_, who) => {
      const { bar } = panelNav(who, "/admin");

      expect(labels(bar)).toEqual(["Inicio", "Torneos", "Eventos", "Más"]);
      expect(bar.map(i => i.href)).toEqual([
        "/admin",
        "/admin/torneos",
        "/admin/eventos",
        "/admin/mas",
      ]);
    }
  );

  it("splits the sidebar: the daily entries, then the admin's own sections", () => {
    const { daily, more } = panelNav(admin, "/admin");

    expect(labels(daily)).toEqual(["Inicio", "Torneos", "Eventos"]);
    expect(labels(more)).toEqual(["Jugadores", "Clubes", "Operadores"]);
  });

  it("gives an operator no other section", () => {
    const { daily, more } = panelNav(operator, "/admin");

    expect(labels(daily)).toEqual(["Inicio", "Torneos", "Eventos"]);
    expect(more).toEqual([]);
  });

  it("gives a user with an unknown role nothing", () => {
    expect(panelNav({ id: "u3", role: "superadmin" }, "/admin")).toEqual({
      daily: [],
      more: [],
      bar: [],
    });
  });

  it.each([
    ["/admin", "Inicio: page", "Inicio: page"],
    ["/admin/", "Inicio: page", "Inicio: page"],
    ["/admin/torneos", "Torneos: page", "Torneos: page"],
    ["/admin/torneos/x/partidos/3/resultado", "Torneos: true", "Torneos: true"],
    ["/admin/eventos/x", "Eventos: true", "Eventos: true"],
    ["/admin/jugadores", "Jugadores: page", "Más: true"],
    ["/admin/clubes/regatas/editar", "Clubes: true", "Más: true"],
    ["/admin/operadores/nuevo", "Operadores: true", "Más: true"],
  ])(
    "on %s marks one entry: %s in the sidebar, %s in the bottom bar",
    (path, inSidebar, inBar) => {
      const { daily, more, bar } = panelNav(admin, path);

      expect(marked([...daily, ...more])).toEqual([inSidebar]);
      expect(marked(bar)).toEqual([inBar]);
    }
  );

  it("marks Más on its own page, for both roles", () => {
    expect(marked(panelNav(admin, "/admin/mas").bar)).toEqual(["Más: page"]);
    expect(marked(panelNav(operator, "/admin/mas").bar)).toEqual(["Más: page"]);
  });

  it("marks nothing on a path in no section", () => {
    const { daily, more, bar } = panelNav(admin, "/admin/no-existe");

    expect(marked([...daily, ...more, ...bar])).toEqual([]);
  });
});

describe("moreSections (the rows of /admin/mas)", () => {
  it("gives the admin Jugadores, Clubes and Operadores, each with a line", () => {
    expect(moreSections(admin).map(i => [i.label, i.about, i.href])).toEqual([
      ["Jugadores", "Registro y categorías", "/admin/jugadores"],
      ["Clubes", "Sedes de los torneos", "/admin/clubes"],
      ["Operadores", "Cuentas para cargar resultados", "/admin/operadores"],
    ]);
  });

  it("gives an operator none", () => {
    expect(moreSections(operator)).toEqual([]);
  });
});

describe("panelAccount", () => {
  it.each([
    ["admin", "Administrador"],
    ["operator", "Operador"],
  ] as const)("says the name and the role of an %s", (role, roleLabel) => {
    expect(
      panelAccount({
        user: { name: " Ana Díaz ", email: "a@example.com" },
        role,
      })
    ).toEqual({ name: "Ana Díaz", roleLabel });
  });

  it("falls back to the email when the account has no name", () => {
    expect(
      panelAccount({
        user: { name: " ", email: "a@example.com" },
        role: "operator",
      }).name
    ).toBe("a@example.com");
  });
});
