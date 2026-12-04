import { describe, expect, it } from "vitest";

import {
  constantTimeEqual,
  readAdminPassword,
  readBasicCredentials,
  resolveBasicAuthIdentity,
} from "./basic-auth";

const PASSWORD = "correct-horse-battery-staple";
const env = { ADMIN_PASSWORD: PASSWORD };

/** `Basic base64(user:password)`, UTF-8 encoded as RFC 7617 asks. */
const basic = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`, "utf8").toString("base64")}`;

const request = (authorization?: string) =>
  new Request("https://paleta-mendoza.test/admin", {
    headers: authorization ? { Authorization: authorization } : {},
  });

describe("readAdminPassword", () => {
  it("returns a secret of at least 24 characters", () => {
    expect(readAdminPassword({ ADMIN_PASSWORD: "x".repeat(24) })).toBe(
      "x".repeat(24)
    );
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["shorter than 24 characters", "x".repeat(23)],
    ["not a string", 1234567890123456],
  ])("treats a %s secret as unset", (_case, value) => {
    expect(readAdminPassword({ ADMIN_PASSWORD: value })).toBeUndefined();
  });
});

describe("readBasicCredentials", () => {
  it("reads the user and password", () => {
    expect(
      readBasicCredentials(request(basic("owner@example.com", PASSWORD)))
    ).toEqual({ user: "owner@example.com", password: PASSWORD });
  });

  it("accepts the scheme in any case", () => {
    const header = basic("owner@example.com", PASSWORD).replace(
      "Basic",
      "bAsIc"
    );
    expect(readBasicCredentials(request(header))?.user).toBe(
      "owner@example.com"
    );
  });

  it("splits at the first colon, so the password may contain colons", () => {
    expect(
      readBasicCredentials(request(basic("owner@example.com", "a:b:c")))
    ).toEqual({ user: "owner@example.com", password: "a:b:c" });
  });

  it("decodes UTF-8 passwords", () => {
    expect(
      readBasicCredentials(request(basic("owner@example.com", "contraseña")))
        ?.password
    ).toBe("contraseña");
  });

  it.each([
    ["no header", undefined],
    ["another scheme", "Bearer abc.def.ghi"],
    ["the scheme alone", "Basic"],
    ["bad base64", "Basic %%%not-base64%%%"],
    ["base64 of an impossible length", "Basic abcde"],
    ["base64 that is not valid UTF-8", `Basic ${btoa("\xff\xfe:\xff")}`],
    ["no colon", `Basic ${btoa("owner@example.com")}`],
  ])("returns nothing for %s", (_case, header) => {
    expect(readBasicCredentials(request(header))).toBeUndefined();
  });
});

describe("constantTimeEqual", () => {
  it("is true only for identical strings", async () => {
    await expect(constantTimeEqual(PASSWORD, PASSWORD)).resolves.toBe(true);
    await expect(constantTimeEqual(PASSWORD, `${PASSWORD}x`)).resolves.toBe(
      false
    );
    await expect(constantTimeEqual(PASSWORD, "")).resolves.toBe(false);
  });
});

describe("resolveBasicAuthIdentity", () => {
  it("identifies the email when the password is right", async () => {
    await expect(
      resolveBasicAuthIdentity(
        request(basic("owner@example.com", PASSWORD)),
        env
      )
    ).resolves.toEqual({ status: "identified", email: "owner@example.com" });
  });

  it("normalizes the email's case and surrounding whitespace", async () => {
    await expect(
      resolveBasicAuthIdentity(
        request(basic("  Owner@Example.COM ", PASSWORD)),
        env
      )
    ).resolves.toEqual({ status: "identified", email: "owner@example.com" });
  });

  it("does not trim or fold the password", async () => {
    for (const password of [` ${PASSWORD}`, PASSWORD.toUpperCase()]) {
      await expect(
        resolveBasicAuthIdentity(
          request(basic("owner@example.com", password)),
          env
        )
      ).resolves.toEqual({ status: "anonymous" });
    }
  });

  it.each([
    ["no header", undefined],
    ["a malformed header", "Basic"],
    ["bad base64", "Basic !!!"],
    ["a wrong password", basic("owner@example.com", "wrong-password-123456")],
    ["an empty password", basic("owner@example.com", "")],
    ["a user that is not an email", basic("owner", PASSWORD)],
  ])("is anonymous with %s", async (_case, header) => {
    await expect(
      resolveBasicAuthIdentity(request(header), env)
    ).resolves.toEqual({ status: "anonymous" });
  });

  it.each([
    ["unset", {}],
    ["empty", { ADMIN_PASSWORD: "" }],
    ["too short", { ADMIN_PASSWORD: "short" }],
  ])(
    "is misconfigured while ADMIN_PASSWORD is %s, even with matching credentials",
    async (_case, misconfigured) => {
      await expect(
        resolveBasicAuthIdentity(
          request(basic("owner@example.com", "short")),
          misconfigured
        )
      ).resolves.toEqual({ status: "misconfigured" });
    }
  );
});
