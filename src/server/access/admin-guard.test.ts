import { describe, expect, it } from "vitest";

import type { AdminRepository } from "../../data/repositories/types";
import {
  adminRouteKind,
  devBypassEmail,
  resolveAdminAccess,
  type AdminGuardEnv,
} from "./admin-guard";
import type { IdentityResolver } from "./basic-auth";

const PASSWORD = "correct-horse-battery-staple";
const env: AdminGuardEnv = { ADMIN_PASSWORD: PASSWORD };

/** An in-memory stand-in for the D1 `admins` table. */
const admins = (...emails: string[]): AdminRepository => ({
  async isAdmin(email) {
    return emails.includes(email.trim().toLowerCase());
  },
});

const basic = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`, "utf8").toString("base64")}`;

const request = (url: string, authorization?: string) =>
  new Request(url, {
    headers: authorization ? { Authorization: authorization } : {},
  });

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

describe("devBypassEmail", () => {
  const bypassEnv: AdminGuardEnv = {
    ADMIN_DEV_BYPASS_EMAIL: "Dev@Example.com",
  };

  it("signs in as the .dev.vars email in the dev server on localhost", () => {
    expect(
      devBypassEmail({
        isDev: true,
        env: bypassEnv,
        url: new URL("http://localhost:4321/admin"),
      })
    ).toBe("dev@example.com");
  });

  it("also works on 127.0.0.1 and [::1]", () => {
    for (const host of ["127.0.0.1:4321", "[::1]:4321"]) {
      expect(
        devBypassEmail({
          isDev: true,
          env: bypassEnv,
          url: new URL(`http://${host}/admin`),
        })
      ).toBe("dev@example.com");
    }
  });

  it("is off in a built Worker, even on localhost with the variable set", () => {
    expect(
      devBypassEmail({
        isDev: false,
        env: bypassEnv,
        url: new URL("http://localhost:8787/admin"),
      })
    ).toBeUndefined();
  });

  it.each([
    "https://paleta-mendoza.thejuasz.workers.dev/admin",
    "https://feat-x-paleta-mendoza.thejuasz.workers.dev/admin",
    "https://paletamendoza.com.ar/admin",
    "https://localhost.example.com/admin",
  ])("is off on a non-local hostname (%s), even in dev", url => {
    expect(
      devBypassEmail({ isDev: true, env: bypassEnv, url: new URL(url) })
    ).toBeUndefined();
  });

  it("is off when .dev.vars does not set the variable", () => {
    expect(
      devBypassEmail({
        isDev: true,
        env: {},
        url: new URL("http://localhost:4321/admin"),
      })
    ).toBeUndefined();
  });
});

describe("resolveAdminAccess", () => {
  const resolve = (
    req: Request,
    options: { env?: AdminGuardEnv; isDev?: boolean } = {}
  ) =>
    resolveAdminAccess({
      request: req,
      env: options.env ?? env,
      isDev: options.isDev ?? false,
      admins: admins("owner@example.com"),
    });

  it("lets in an admin with the right password", async () => {
    await expect(
      resolve(
        request(
          "https://paleta-mendoza.test/admin",
          basic("owner@example.com", PASSWORD)
        )
      )
    ).resolves.toEqual({ status: "admin", email: "owner@example.com" });
  });

  it("normalizes the email before the admins lookup", async () => {
    await expect(
      resolve(
        request(
          "https://paleta-mendoza.test/admin",
          basic(" OWNER@example.com ", PASSWORD)
        )
      )
    ).resolves.toEqual({ status: "admin", email: "owner@example.com" });
  });

  it("refuses an unknown email with the right password as unauthenticated", async () => {
    await expect(
      resolve(
        request(
          "https://paleta-mendoza.test/admin",
          basic("visitor@example.com", PASSWORD)
        )
      )
    ).resolves.toEqual({ status: "unauthenticated" });
  });

  it("refuses an admin email with a wrong password", async () => {
    await expect(
      resolve(
        request(
          "https://paleta-mendoza.test/admin",
          basic("owner@example.com", "wrong-password-123456")
        )
      )
    ).resolves.toEqual({ status: "unauthenticated" });
  });

  it("refuses a request without credentials, on any hostname", async () => {
    for (const url of [
      "https://paleta-mendoza.thejuasz.workers.dev/admin",
      "https://feat-x-paleta-mendoza.thejuasz.workers.dev/api/admin/clubs",
    ]) {
      await expect(resolve(request(url))).resolves.toEqual({
        status: "unauthenticated",
      });
    }
  });

  it("refuses everything while ADMIN_PASSWORD is not set", async () => {
    await expect(
      resolve(
        request(
          "https://paleta-mendoza.test/admin",
          basic("owner@example.com", PASSWORD)
        ),
        { env: {} }
      )
    ).resolves.toEqual({ status: "misconfigured" });
  });

  it("ignores the dev bypass outside the dev server and asks for credentials", async () => {
    await expect(
      resolve(request("http://localhost:8787/admin"), {
        env: { ...env, ADMIN_DEV_BYPASS_EMAIL: "owner@example.com" },
      })
    ).resolves.toEqual({ status: "unauthenticated" });
  });

  it("lets the dev bypass in without a password in the dev server", async () => {
    await expect(
      resolve(request("http://localhost:4321/admin"), {
        env: { ADMIN_DEV_BYPASS_EMAIL: "owner@example.com" },
        isDev: true,
      })
    ).resolves.toEqual({ status: "admin", email: "owner@example.com" });
  });

  it("still checks admins for the dev bypass email", async () => {
    await expect(
      resolve(request("http://localhost:4321/admin"), {
        env: { ADMIN_DEV_BYPASS_EMAIL: "visitor@example.com" },
        isDev: true,
      })
    ).resolves.toEqual({ status: "unauthenticated" });
  });

  it("accepts another identity resolver in place of Basic Auth", async () => {
    const fromHeader: IdentityResolver<AdminGuardEnv> = async req => {
      const email = req.headers.get("X-Test-Email");
      return email ? { status: "identified", email } : { status: "anonymous" };
    };

    await expect(
      resolveAdminAccess({
        request: new Request("https://paleta-mendoza.test/admin", {
          headers: { "X-Test-Email": "owner@example.com" },
        }),
        env: {},
        isDev: false,
        admins: admins("owner@example.com"),
        resolveIdentity: fromHeader,
      })
    ).resolves.toEqual({ status: "admin", email: "owner@example.com" });
  });
});
