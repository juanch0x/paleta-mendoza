import { describe, expect, it } from "vitest";

import type { SessionLookup } from "../auth/session";
import {
  adminAccess,
  adminRouteKind,
  isLoginRoute,
  isOperatorRoute,
  LEGACY_OPERATOR_PATH,
  panelRouteAccess,
  panelSectionOf,
} from "./admin-guard";
import { PERMISSION_REASONS } from "./permissions";

describe("adminRouteKind", () => {
  it.each([
    ["/admin", "page"],
    ["/admin/", "page"],
    ["/admin/clubes", "page"],
    ["/Admin", "page"],
    ["/ADMIN", "page"],
    ["//admin", "page"],
    ["/%61dmin", "page"],
    ["/api/admin", "api"],
    ["/api/admin/clubs", "api"],
    ["/API/Admin/clubs", "api"],
  ])("treats %s as an admin %s", (path, kind) => {
    expect(adminRouteKind(path)).toBe(kind);
  });

  it.each([
    "/",
    "/administrador",
    "/torneos/admin",
    "/api/torneos/clausura-regatas-2026.json",
    "/api/torneos/[slug].json",
  ])("leaves %s public", path => {
    expect(adminRouteKind(path)).toBeUndefined();
  });
});

describe("isLoginRoute", () => {
  it.each([
    "/ingresar",
    "/ingresar/",
    "/Ingresar",
    "/crear-contrasena",
    "/cerrar-sesion",
    "/api/auth/sign-in/email",
    "/api/auth/get-session",
    "/API/Auth/sign-out",
    "//api/auth/sign-in/email",
  ])("treats %s as a login route", path => {
    expect(isLoginRoute(path)).toBe(true);
  });

  it.each(["/", "/ingresarx", "/api/authors", "/admin", "/torneos"])(
    "leaves %s alone",
    path => {
      expect(isLoginRoute(path)).toBe(false);
    }
  );
});

describe("isOperatorRoute", () => {
  it("guards the URL operators may have saved", () => {
    expect(LEGACY_OPERATOR_PATH).toBe("/operador");
  });

  it.each([
    LEGACY_OPERATOR_PATH,
    "/operador/",
    "/Operador",
    "//operador",
    "/%6Fperador",
  ])("treats %s as the operator page", path => {
    expect(isOperatorRoute(path)).toBe(true);
  });

  it.each(["/", "/operadores", "/admin/operadores", "/torneos/operador"])(
    "leaves %s alone",
    path => {
      expect(isOperatorRoute(path)).toBe(false);
    }
  );
});

describe("adminAccess", () => {
  const user = (role: string | null) => ({
    id: "u1",
    name: "Dueño",
    email: "owner@example.com",
    role,
  });
  const signedIn = (role: string | null): SessionLookup => ({
    status: "signed-in",
    user: user(role),
    headers: new Headers(),
  });

  it("lets a signed-in admin in", () => {
    expect(adminAccess(signedIn("admin"))).toEqual({
      status: "admin",
      user: user("admin"),
    });
  });

  it("tells an operator apart, so the panel can check their sections", () => {
    expect(adminAccess(signedIn("user"))).toEqual({
      status: "operator",
      user: user("user"),
    });
  });

  it.each([
    ["a user without a role", null],
    ["an unknown role", "superadmin"],
  ])("forbids %s", (_case, role) => {
    expect(adminAccess(signedIn(role))).toEqual({ status: "forbidden" });
  });

  it("asks for a login when there is no session", () => {
    expect(
      adminAccess({ status: "anonymous", headers: new Headers() })
    ).toEqual({ status: "unauthenticated" });
  });

  it("fails closed while the login is not configured", () => {
    expect(adminAccess({ status: "misconfigured" })).toEqual({
      status: "misconfigured",
    });
  });
});

describe("panelSectionOf", () => {
  it.each([
    ["/admin", "home"],
    ["/admin/", "home"],
    ["/Admin", "home"],
    ["/admin/torneos", "tournaments"],
    ["/admin/torneos/clausura-2027/partidos", "tournaments"],
    ["/admin/clubes", "clubs"],
    ["/admin/clubes/[id]/editar", "clubs"],
    ["/admin/jugadores/nuevo", "players"],
    ["/ADMIN/Jugadores/agustin-flores/editar", "players"],
    ["/admin/operadores", "operators"],
    ["/admin/operadores/[id]/enlace-nuevo", "operators"],
    ["//admin//operadores", "operators"],
    ["/%61dmin/%63lubes", "clubs"],
    ["/api/admin/torneos", "tournaments"],
    ["/api/admin/torneos/clausura-2027", "tournaments"],
    ["/api/admin/clubes", "clubs"],
    ["/admin/mas", "more"],
    ["/admin/eventos", "eventos"],
    ["/admin/eventos/nucleo-gye-2026/categorias/3/puntuacion", "eventos"],
  ])("puts %s in the %s section", (path, section) => {
    expect(panelSectionOf(path)).toBe(section);
  });

  it.each([
    "/admin/[...path]",
    "/admin/otra-cosa",
    "/admin/torneosx",
    "/api/admin",
    "/api/admin/[...path]",
    "/api/admin/clubs",
    "/torneos",
  ])("puts %s in no section", path => {
    expect(panelSectionOf(path)).toBeUndefined();
  });
});

describe("panelRouteAccess", () => {
  const admin = { id: "u1", role: "admin" };
  const operator = { id: "u2", role: "user" };
  const refused = {
    allowed: false,
    kind: "never",
    reason: PERMISSION_REASONS.adminOnly,
  };

  it.each([
    ["/admin"],
    ["/admin/clubes"],
    ["/admin/[...path]", "/admin/no-existe"],
    ["/api/admin/[...path]", "/api/admin/clubs"],
  ])("lets the admin open %s", (...paths) => {
    expect(panelRouteAccess(admin, paths)).toEqual({ allowed: true });
  });

  it.each([
    ["/admin"],
    ["/admin/mas"],
    ["/admin/torneos"],
    ["/api/admin/torneos/x"],
  ])("lets an operator open %s", (...paths) => {
    expect(panelRouteAccess(operator, paths)).toEqual({ allowed: true });
  });

  it.each([
    ["/admin/clubes"],
    ["/admin/jugadores/[slug]/editar", "/admin/jugadores/a/editar"],
    ["/admin/operadores/nuevo"],
    ["/admin/[...path]", "/admin/no-existe"],
    ["/api/admin/[...path]", "/api/admin/operators"],
  ])("refuses an operator on %s", (...paths) => {
    expect(panelRouteAccess(operator, paths)).toEqual(refused);
  });

  it.each([
    "/admin/otra-cosa",
    "/admin/otra-cosa/nuevo",
    "/admin/torneosx",
    "/api/admin/otra-cosa",
    "/api/admin/tournaments",
    "/api/admin",
  ])("fails closed on %s: an unknown first segment is admin only", path => {
    expect(panelRouteAccess(admin, [path])).toEqual({ allowed: true });
    expect(panelRouteAccess(operator, [path])).toEqual(refused);
  });

  it("refuses an operator when any spelling of the route is admin only", () => {
    expect(
      panelRouteAccess(operator, ["/admin/[...path]", "/admin/torneos"])
    ).toEqual(refused);
    expect(
      panelRouteAccess(operator, ["/admin/torneos", "/admin/clubes"])
    ).toEqual(refused);
  });

  it.each([
    "/admin/torneos/x%2F..%2Fclubes",
    "/admin/torneos/%2e%2e/clubes",
    "/admin/torneos/./nuevo",
    "/api/admin/torneos/x%2F..%2F..%2Fapi%2Fadmin%2Fclubes",
  ])(
    "refuses an operator on %s, which has a dot segment once decoded",
    path => {
      expect(panelSectionOf(path)).toBeUndefined();
      expect(
        panelRouteAccess(operator, ["/admin/torneos/[slug]", path])
      ).toEqual(refused);
    }
  );

  it("refuses when there is no route to check", () => {
    expect(panelRouteAccess(admin, []).allowed).toBe(false);
  });
});
