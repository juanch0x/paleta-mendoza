import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  authRequest,
  cookiesFrom,
  createAccountWithPassword,
  createTestAuth,
  ORIGIN,
  TEST_SECRET,
  type TestAuth,
} from "../../tests/auth-d1";
import { createD1SessionStore } from "./d1-session";
import { readSession } from "./session";
import {
  readSessionQuickly,
  sessionCookieNames,
  SESSION_SECONDS,
  SESSION_UPDATE_AGE_SECONDS,
} from "./session-store";

// The session read without Better Auth must answer exactly as Better Auth
// would, or hand the request to Better Auth. Real sessions on a local D1.
// `lookupSession` (./worker.ts) runs with the Worker env filled with the
// test database and secret.

const env = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock("cloudflare:workers", () => ({ env }));
const { lookupSession } = await import("./worker");

let testAuth: TestAuth;
let counter = 0;
const freshEmail = () => `sesion${++counter}@example.invalid`;
const freshIp = () => `198.51.100.${100 + ++counter}`;

beforeAll(async () => {
  testAuth = await createTestAuth();
  env.DB = testAuth.db;
  env.BETTER_AUTH_SECRET = TEST_SECRET;
}, 60_000);

afterAll(async () => {
  await testAuth.dispose();
});

afterEach(() => {
  vi.useRealTimers();
});

async function signedInCookie(role = "admin") {
  const email = freshEmail();
  const password = "caballo azul";
  const userId = await createAccountWithPassword(testAuth, {
    email,
    password,
    role,
  });
  const response = await testAuth
    .make()
    .auth.handler(
      authRequest("/sign-in/email", { email, password }, { ip: freshIp() })
    );
  expect(response.status).toBe(200);
  return { cookie: cookiesFrom(response), userId, email };
}

const quick = (cookie: string | undefined, secret = TEST_SECRET) =>
  readSessionQuickly(
    createD1SessionStore(testAuth.db),
    { secret, secureCookies: true },
    new Headers(cookie ? { Cookie: cookie } : {})
  );

const betterAuth = (cookie: string) =>
  readSession(testAuth.make().auth, new Headers({ Cookie: cookie }));

describe("reading the session without Better Auth", () => {
  it("uses Better Auth's cookie names on https and on http", async () => {
    for (const origin of [ORIGIN, "http://localhost:4321"]) {
      const context = await testAuth.make(origin).auth.$context;
      const names = sessionCookieNames(origin.startsWith("https://"));
      expect(names.sessionToken).toBe(context.authCookies.sessionToken.name);
      expect(names.sessionData).toBe(context.authCookies.sessionData.name);
      expect(names.dontRemember).toBe(
        context.authCookies.dontRememberToken.name
      );
    }
  });

  it("uses Better Auth's session lifetime and renewal age", async () => {
    const { sessionConfig } = await testAuth.make().auth.$context;
    expect(sessionConfig.expiresIn).toBe(SESSION_SECONDS);
    expect(sessionConfig.updateAge).toBe(SESSION_UPDATE_AGE_SECONDS);
  });

  it("finds the signed-in user, as Better Auth does, with one query and no cookie to set", async () => {
    const { cookie, userId, email } = await signedInCookie();

    const lookup = await quick(cookie);
    const expected = await betterAuth(cookie);

    expect(lookup).toEqual({
      status: "signed-in",
      user: { id: userId, name: email, email, role: "admin" },
      headers: new Headers(),
    });
    expect(expected.status === "signed-in" && expected.user).toEqual(
      lookup.status === "signed-in" && lookup.user
    );
  });

  it("reads the operator role too (the guard decides, not the session read)", async () => {
    const { cookie } = await signedInCookie("operator");
    const lookup = await quick(cookie);
    expect(lookup.status === "signed-in" && lookup.user.role).toBe("operator");
  });

  it("answers anonymous without a cookie, or with a forged or foreign-secret one", async () => {
    const { cookie } = await signedInCookie();
    const [name, value] = cookie.split("=");
    const token = decodeURIComponent(value).split(".")[0];

    expect((await quick(undefined)).status).toBe("anonymous");
    expect((await quick(`${name}=forged.value`)).status).toBe("anonymous");
    expect((await quick(`${name}=${token}.${"A".repeat(43)}=`)).status).toBe(
      "anonymous"
    );
    expect(
      (
        await quick(
          cookie,
          "another-test-only-secret-abcdefghijklmnopqrstuvwxyz"
        )
      ).status
    ).toBe("anonymous");
    // Better Auth agrees on the forged one.
    expect((await betterAuth(`${name}=forged.value`)).status).toBe("anonymous");
  });

  it("hands a session due to slide forward to Better Auth, which renews it", async () => {
    const { cookie } = await signedInCookie();

    vi.useFakeTimers({
      toFake: ["Date"],
      now: Date.now() + (SESSION_UPDATE_AGE_SECONDS + 60) * 1000,
    });

    expect((await quick(cookie)).status).toBe("needs-better-auth");
    const renewed = await betterAuth(cookie);
    expect(renewed.status).toBe("signed-in");
    expect(
      renewed.status === "signed-in" && renewed.headers.get("set-cookie")
    ).toBeTruthy();
    // Once renewed, the quick read takes it again.
    expect((await quick(cookie)).status).toBe("signed-in");
  });

  it("reads a session renewed less than a day ago without Better Auth", async () => {
    const { cookie } = await signedInCookie();
    vi.useFakeTimers({
      toFake: ["Date"],
      now: Date.now() + (SESSION_UPDATE_AGE_SECONDS - 60) * 1000,
    });
    expect((await quick(cookie)).status).toBe("signed-in");
  });

  it("hands an expired session to Better Auth, which ends it", async () => {
    const { cookie } = await signedInCookie();
    vi.useFakeTimers({
      toFake: ["Date"],
      now: Date.now() + (SESSION_SECONDS + 60) * 1000,
    });

    expect((await quick(cookie)).status).toBe("needs-better-auth");
    expect((await betterAuth(cookie)).status).toBe("anonymous");
  });

  it("hands a signed-out (deleted) session to Better Auth, which clears the cookie", async () => {
    const { cookie } = await signedInCookie();
    await testAuth
      .make()
      .auth.handler(authRequest("/sign-out", {}, { cookie }));

    expect((await quick(cookie)).status).toBe("needs-better-auth");
    expect((await betterAuth(cookie)).status).toBe("anonymous");
  });

  it("hands a cookie cache or a don't-remember cookie to Better Auth", async () => {
    const { cookie } = await signedInCookie();
    const names = sessionCookieNames(true);

    expect((await quick(`${cookie}; ${names.sessionData}=stale`)).status).toBe(
      "needs-better-auth"
    );
    expect(
      (await quick(`${cookie}; ${names.sessionData}.0=stale`)).status
    ).toBe("needs-better-auth");
    expect((await quick(`${cookie}; ${names.dontRemember}=x`)).status).toBe(
      "needs-better-auth"
    );
  });
});

describe("cookie parsing, as better-call parses it", () => {
  /** `name` and the decoded `token.signature` of a signed-in cookie. */
  async function signedValue() {
    const { cookie } = await signedInCookie();
    const [name, encoded] = cookie.split("=");
    return { name, value: decodeURIComponent(encoded) };
  }

  it("takes the first of two session_token cookies", async () => {
    const { name, value } = await signedValue();
    const good = `${name}=${encodeURIComponent(value)}`;
    const forged = `${name}=forged.value`;

    expect((await quick(`${good}; ${forged}`)).status).toBe("signed-in");
    expect((await quick(`${forged}; ${good}`)).status).toBe("anonymous");
  });

  it("decodes a percent-encoded signed value (%2E, %3D)", async () => {
    const { name, value } = await signedValue();
    const encoded = value.replaceAll(".", "%2E").replaceAll("=", "%3D");
    expect(encoded).toContain("%2E");
    expect(encoded).toContain("%3D");

    expect((await quick(`${name}=${encoded}`)).status).toBe("signed-in");
  });

  it("strips the quotes around a quoted value", async () => {
    const { name, value } = await signedValue();
    const quoted = `${name}="${encodeURIComponent(value)}"`;
    expect((await quick(quoted)).status).toBe("signed-in");
  });

  it("reads only the __Secure- cookie on https, and only the plain one on http", async () => {
    const { value } = await signedValue();
    const read = (secureCookies: boolean, name: string) =>
      readSessionQuickly(
        createD1SessionStore(testAuth.db),
        { secret: TEST_SECRET, secureCookies },
        new Headers({ Cookie: `${name}=${encodeURIComponent(value)}` })
      );
    const secure = sessionCookieNames(true).sessionToken;
    const plain = sessionCookieNames(false).sessionToken;
    expect(secure).toBe(`__Secure-${plain}`);

    expect((await read(true, secure)).status).toBe("signed-in");
    expect((await read(false, plain)).status).toBe("signed-in");
    expect((await read(true, plain)).status).toBe("anonymous");
    expect((await read(false, secure)).status).toBe("anonymous");
  });
});

describe("bans (defence in depth: banUser already deletes the sessions)", () => {
  async function banWithLiveSession(banExpires: Date | null) {
    const { cookie, userId } = await signedInCookie();
    const context = await testAuth.make().auth.$context;
    // Straight to the row, so the session survives (as if banUser had failed
    // to delete it).
    await context.internalAdapter.updateUser(userId, {
      banned: true,
      banExpires,
    });
    return cookie;
  }

  it("treats a banned user with a live session as anonymous, without asking Better Auth", async () => {
    const cookie = await banWithLiveSession(null);

    expect(await quick(cookie)).toEqual({
      status: "anonymous",
      headers: new Headers(),
    });
    // Better Auth's getSession lets it in; our wrapper of it refuses it too.
    const raw = await testAuth
      .make()
      .auth.api.getSession({ headers: new Headers({ Cookie: cookie }) });
    expect(raw?.user.banned).toBe(true);
    expect((await betterAuth(cookie)).status).toBe("anonymous");
  });

  it("refuses it on the Better Auth fallback too (a don't-remember or cookie-cache cookie)", async () => {
    const names = sessionCookieNames(true);
    const extras = [`${names.dontRemember}=x`, `${names.sessionData}=stale`];

    // Control: without a ban, the same requests go through the fallback and sign in.
    const { cookie: unbanned } = await signedInCookie();
    for (const extra of extras) {
      const request = new Request(`${ORIGIN}/admin`, {
        headers: { Cookie: `${unbanned}; ${extra}` },
      });
      expect((await quick(`${unbanned}; ${extra}`)).status).toBe(
        "needs-better-auth"
      );
      expect((await lookupSession(request)).status).toBe("signed-in");
    }

    const cookie = await banWithLiveSession(null);
    for (const extra of extras) {
      const request = new Request(`${ORIGIN}/admin`, {
        headers: { Cookie: `${cookie}; ${extra}` },
      });
      expect((await lookupSession(request)).status).toBe("anonymous");
    }
  });

  it("refuses a ban that has not expired yet", async () => {
    const cookie = await banWithLiveSession(new Date(Date.now() + 3600_000));
    expect((await quick(cookie)).status).toBe("anonymous");
  });

  it("does not refuse a ban that has expired", async () => {
    const cookie = await banWithLiveSession(new Date(Date.now() - 60_000));
    expect((await quick(cookie)).status).toBe("signed-in");
  });
});
