import { beforeAll, describe, expect, it } from "vitest";

import type { AdminRepository } from "../../data/repositories/types";
import {
  adminRouteKind,
  devBypassEmail,
  resolveAdminAccess,
  type AdminGuardEnv,
} from "./admin-guard";
import { ACCESS_JWT_HEADER } from "./jwt";
import {
  createTestSigner,
  TEST_AUD,
  TEST_ISSUER,
  type TestSigner,
} from "./test-tokens";

const env: AdminGuardEnv = {
  ACCESS_TEAM_DOMAIN: TEST_ISSUER,
  ACCESS_AUD: TEST_AUD,
};

/** An in-memory stand-in for the D1 `admins` table. */
const admins = (...emails: string[]): AdminRepository => ({
  async isAdmin(email) {
    return emails.includes(email.trim().toLowerCase());
  },
});

const request = (url: string, token?: string) =>
  new Request(url, {
    headers: token ? { [ACCESS_JWT_HEADER]: token } : {},
  });

describe("adminRouteKind", () => {
  it.each([
    ["/admin", "page"],
    ["/admin/", "page"],
    ["/admin/clubes", "page"],
    ["/Admin", "page"],
    ["//admin", "page"],
    ["/%61dmin", "page"],
    ["/api/admin", "api"],
    ["/api/admin/clubs", "api"],
    ["/API/Admin/clubs", "api"],
  ])("treats %s as an admin %s", (path, kind) => {
    expect(adminRouteKind(path)).toBe(kind);
  });

  it.each(["/", "/administrador", "/torneos/admin", "/api/torneo-diagnostico"])(
    "leaves %s public",
    path => {
      expect(adminRouteKind(path)).toBeUndefined();
    }
  );
});

describe("devBypassEmail", () => {
  const bypassEnv: AdminGuardEnv = {
    ACCESS_DEV_BYPASS_EMAIL: "Dev@Example.com",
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
  let signer: TestSigner;

  beforeAll(async () => {
    signer = await createTestSigner();
  });

  it("lets in a verified email that is in admins", async () => {
    const token = await signer.sign({ email: "Owner@Example.com" });

    await expect(
      resolveAdminAccess({
        request: request("https://paleta-mendoza.test/admin", token),
        env,
        isDev: false,
        admins: admins("owner@example.com"),
        keys: signer.keys,
      })
    ).resolves.toEqual({ status: "admin", email: "owner@example.com" });
  });

  it("refuses a verified email that is not in admins", async () => {
    const token = await signer.sign({ email: "visitor@example.com" });

    await expect(
      resolveAdminAccess({
        request: request("https://paleta-mendoza.test/admin", token),
        env,
        isDev: false,
        admins: admins("owner@example.com"),
        keys: signer.keys,
      })
    ).resolves.toEqual({ status: "not-admin", email: "visitor@example.com" });
  });

  it("refuses a request without a token, on any hostname", async () => {
    for (const url of [
      "https://paleta-mendoza.thejuasz.workers.dev/admin",
      "https://feat-x-paleta-mendoza.thejuasz.workers.dev/api/admin/clubs",
    ]) {
      await expect(
        resolveAdminAccess({
          request: request(url),
          env,
          isDev: false,
          admins: admins("owner@example.com"),
          keys: signer.keys,
        })
      ).resolves.toEqual({ status: "unauthenticated" });
    }
  });

  it("refuses with keys-unavailable when the Access keys cannot be fetched", async () => {
    const token = await signer.sign({ email: "owner@example.com" });

    await expect(
      resolveAdminAccess({
        request: request("https://paleta-mendoza.test/admin", token),
        env,
        isDev: false,
        admins: admins("owner@example.com"),
        keys: () => Promise.reject(new TypeError("fetch failed")),
      })
    ).resolves.toEqual({ status: "keys-unavailable" });
  });

  it("refuses everything while Access is not configured", async () => {
    const token = await signer.sign({ email: "owner@example.com" });

    await expect(
      resolveAdminAccess({
        request: request("https://paleta-mendoza.test/admin", token),
        env: { ACCESS_TEAM_DOMAIN: "", ACCESS_AUD: "" },
        isDev: false,
        admins: admins("owner@example.com"),
        keys: signer.keys,
      })
    ).resolves.toEqual({ status: "misconfigured" });
  });

  it("ignores the dev bypass outside the dev server and asks for a token", async () => {
    await expect(
      resolveAdminAccess({
        request: request("http://localhost:8787/admin"),
        env: { ...env, ACCESS_DEV_BYPASS_EMAIL: "owner@example.com" },
        isDev: false,
        admins: admins("owner@example.com"),
        keys: signer.keys,
      })
    ).resolves.toEqual({ status: "unauthenticated" });
  });

  it("still checks admins for the dev bypass email", async () => {
    await expect(
      resolveAdminAccess({
        request: request("http://localhost:4321/admin"),
        env: { ACCESS_DEV_BYPASS_EMAIL: "visitor@example.com" },
        isDev: true,
        admins: admins("owner@example.com"),
        keys: signer.keys,
      })
    ).resolves.toEqual({ status: "not-admin", email: "visitor@example.com" });
  });
});
