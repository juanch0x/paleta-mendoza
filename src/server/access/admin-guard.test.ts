import { describe, expect, it } from "vitest";

import type { SessionLookup } from "../auth/session";
import { OPERATOR_HOME_PATH } from "../auth/paths";
import {
  adminAccess,
  adminRouteKind,
  isLoginRoute,
  isOperatorRoute,
} from "./admin-guard";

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
    "/api/torneo-diagnostico",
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
  it.each([
    OPERATOR_HOME_PATH,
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

  it("tells an operator apart, so they can be sent to their own page", () => {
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
