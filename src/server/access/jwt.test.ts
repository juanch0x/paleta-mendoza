import { createRemoteJWKSet, customFetch, SignJWT, UnsecuredJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";

import {
  ACCESS_JWT_HEADER,
  readAccessConfig,
  readAccessToken,
  verifyAccessToken,
  type AccessConfig,
} from "./jwt";
import {
  createForgerSigner,
  createTestSigner,
  TEST_AUD,
  TEST_ISSUER,
  TEST_KID,
  type TestSigner,
} from "./test-tokens";

const config: AccessConfig = { issuer: TEST_ISSUER, audiences: [TEST_AUD] };

describe("verifyAccessToken", () => {
  let signer: TestSigner;

  beforeAll(async () => {
    signer = await createTestSigner();
  });

  it("accepts a valid token and returns its email in lowercase", async () => {
    const token = await signer.sign({ email: "Admin@Example.COM" });

    await expect(
      verifyAccessToken(token, config, signer.keys)
    ).resolves.toEqual({
      ok: true,
      identity: { email: "admin@example.com" },
    });
  });

  it("accepts a token whose aud includes one of several configured tags", async () => {
    const token = await signer.sign({ aud: ["previews-aud"] });

    const result = await verifyAccessToken(
      token,
      { ...config, audiences: [TEST_AUD, "previews-aud"] },
      signer.keys
    );

    expect(result.ok).toBe(true);
  });

  it("rejects a missing token", async () => {
    await expect(
      verifyAccessToken(undefined, config, signer.keys)
    ).resolves.toEqual({ ok: false, reason: "missing-token" });
  });

  it("rejects a token for another Access application (wrong aud)", async () => {
    const token = await signer.sign({ aud: ["another-app"] });

    await expect(
      verifyAccessToken(token, config, signer.keys)
    ).resolves.toEqual({ ok: false, reason: "invalid-token" });
  });

  it("rejects a token from another team (wrong iss)", async () => {
    const token = await signer.sign({
      iss: "https://someone-else.cloudflareaccess.com",
    });

    await expect(
      verifyAccessToken(token, config, signer.keys)
    ).resolves.toEqual({ ok: false, reason: "invalid-token" });
  });

  it("rejects an expired token", async () => {
    const token = await signer.sign({}, { expiresIn: "-1m" });

    await expect(
      verifyAccessToken(token, config, signer.keys)
    ).resolves.toEqual({ ok: false, reason: "invalid-token" });
  });

  it("rejects a token that is not valid yet (nbf in the future)", async () => {
    const token = await signer.sign({}, { notBefore: "10m" });

    await expect(
      verifyAccessToken(token, config, signer.keys)
    ).resolves.toEqual({ ok: false, reason: "invalid-token" });
  });

  it("rejects a token signed by another key with the same kid (bad signature)", async () => {
    const forge = await createForgerSigner();
    const token = await forge();

    await expect(
      verifyAccessToken(token, config, signer.keys)
    ).resolves.toEqual({ ok: false, reason: "invalid-token" });
  });

  it("rejects a token whose payload was edited after signing", async () => {
    const token = await signer.sign({ email: "someone@example.com" });
    const [header, , signature] = token.split(".");
    const payload = Buffer.from(
      JSON.stringify({
        email: "admin@example.com",
        iss: TEST_ISSUER,
        aud: [TEST_AUD],
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      })
    ).toString("base64url");

    await expect(
      verifyAccessToken(
        `${header}.${payload}.${signature}`,
        config,
        signer.keys
      )
    ).resolves.toEqual({ ok: false, reason: "invalid-token" });
  });

  it("rejects an unsigned token (alg none)", async () => {
    const token = new UnsecuredJWT({ email: "admin@example.com" })
      .setIssuer(TEST_ISSUER)
      .setAudience(TEST_AUD)
      .setIssuedAt()
      .setExpirationTime("1h")
      .encode();

    await expect(
      verifyAccessToken(token, config, signer.keys)
    ).resolves.toEqual({ ok: false, reason: "invalid-token" });
  });

  it("rejects an HMAC token (alg HS256)", async () => {
    const token = await new SignJWT({ email: "admin@example.com" })
      .setProtectedHeader({ alg: "HS256", kid: TEST_KID })
      .setIssuer(TEST_ISSUER)
      .setAudience(TEST_AUD)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("a-guessable-shared-secret-value!"));

    await expect(
      verifyAccessToken(token, config, signer.keys)
    ).resolves.toEqual({ ok: false, reason: "invalid-token" });
  });

  it("rejects a valid token without an email (a service token)", async () => {
    const token = await signer.sign({
      email: undefined,
      common_name: "ci.access",
    });

    await expect(
      verifyAccessToken(token, config, signer.keys)
    ).resolves.toEqual({ ok: false, reason: "no-email" });
  });

  it.each([
    ["is unreachable", () => Promise.reject(new TypeError("fetch failed"))],
    [
      "answers 500",
      () => Promise.resolve(new Response("oops", { status: 500 })),
    ],
    [
      "answers something that is not a key set",
      () => Promise.resolve(Response.json({ keys: "nope" })),
    ],
  ])(
    "reports keys-unavailable, not a valid login, when the certs endpoint %s",
    async (_case, fetchImpl) => {
      const token = await signer.sign();
      const keys = createRemoteJWKSet(
        new URL(`${TEST_ISSUER}/cdn-cgi/access/certs`),
        { [customFetch]: fetchImpl }
      );

      await expect(verifyAccessToken(token, config, keys)).resolves.toEqual({
        ok: false,
        reason: "keys-unavailable",
      });
    }
  );

  it("reports invalid-token, not keys-unavailable, for an unknown kid", async () => {
    const token = await signer.sign();
    const keys = createRemoteJWKSet(
      new URL(`${TEST_ISSUER}/cdn-cgi/access/certs`),
      { [customFetch]: () => Promise.resolve(Response.json({ keys: [] })) }
    );

    await expect(verifyAccessToken(token, config, keys)).resolves.toEqual({
      ok: false,
      reason: "invalid-token",
    });
  });

  it("rejects a token that is not a JWT", async () => {
    await expect(
      verifyAccessToken("not-a-jwt", config, signer.keys)
    ).resolves.toEqual({ ok: false, reason: "invalid-token" });
  });
});

describe("readAccessToken", () => {
  it("reads the Cf-Access-Jwt-Assertion header", () => {
    const request = new Request("https://example.test/admin", {
      headers: { [ACCESS_JWT_HEADER]: "header.token.value" },
    });

    expect(readAccessToken(request)).toBe("header.token.value");
  });

  it("ignores the CF_Authorization cookie", () => {
    const request = new Request("https://example.test/admin", {
      headers: { Cookie: "CF_Authorization=cookie.token.value" },
    });

    expect(readAccessToken(request)).toBeUndefined();
  });
});

describe("readAccessConfig", () => {
  it("builds the issuer from a bare team domain", () => {
    expect(
      readAccessConfig({
        ACCESS_TEAM_DOMAIN: "Paleta.cloudflareaccess.com",
        ACCESS_AUD: "aud-1",
      })
    ).toEqual({
      issuer: "https://paleta.cloudflareaccess.com",
      audiences: ["aud-1"],
    });
  });

  it("accepts an https team domain with a trailing slash and several AUD tags", () => {
    expect(
      readAccessConfig({
        ACCESS_TEAM_DOMAIN: "https://paleta.cloudflareaccess.com/",
        ACCESS_AUD: " aud-1 , aud-2 ,",
      })
    ).toEqual({
      issuer: "https://paleta.cloudflareaccess.com",
      audiences: ["aud-1", "aud-2"],
    });
  });

  it("is undefined when a value is missing or empty", () => {
    expect(readAccessConfig({})).toBeUndefined();
    expect(
      readAccessConfig({ ACCESS_TEAM_DOMAIN: "", ACCESS_AUD: "aud-1" })
    ).toBeUndefined();
    expect(
      readAccessConfig({
        ACCESS_TEAM_DOMAIN: "paleta.cloudflareaccess.com",
        ACCESS_AUD: " , ",
      })
    ).toBeUndefined();
  });

  it("refuses a team domain that is not a cloudflareaccess.com host", () => {
    expect(
      readAccessConfig({
        ACCESS_TEAM_DOMAIN: "https://evil.example.com",
        ACCESS_AUD: "aud-1",
      })
    ).toBeUndefined();
    expect(
      readAccessConfig({
        ACCESS_TEAM_DOMAIN: "http://paleta.cloudflareaccess.com",
        ACCESS_AUD: "aud-1",
      })
    ).toBeUndefined();
  });
});
