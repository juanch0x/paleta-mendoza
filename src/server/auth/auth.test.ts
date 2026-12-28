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
  type TestAuth,
} from "../../tests/auth-d1";
import { createOrRecoverAdmin } from "./accounts";
import { SESSION_SECONDS } from "./create-auth";
import { readSession } from "./session";
import { hashVerificationIdentifier } from "./verification-identifier";

// Better Auth configured as in production (./create-auth.ts), over a local D1
// with every migration applied.

let testAuth: TestAuth;
let counter = 0;
/** A fresh email per test, so tests sharing the database never collide. */
const freshEmail = () => `persona${++counter}@example.com`;
/** A fresh IP per test, so rate-limit buckets never collide. */
const freshIp = () => `198.51.100.${++counter}`;

beforeAll(async () => {
  testAuth = await createTestAuth();
}, 60_000);

afterAll(async () => {
  await testAuth.dispose();
});

afterEach(() => {
  vi.useRealTimers();
});

const signIn = (
  email: string,
  password: string,
  ip = freshIp(),
  auth = testAuth.make().auth
) => auth.handler(authRequest("/sign-in/email", { email, password }, { ip }));

const sessionOf = (cookie: string) =>
  readSession(testAuth.make().auth, new Headers({ Cookie: cookie }));

describe("sign-up", () => {
  it("is refused: nobody can create an account by themselves", async () => {
    const email = freshEmail();
    const response = await testAuth.make().auth.handler(
      authRequest("/sign-up/email", {
        email,
        password: "una clave larga",
        name: "Intruso",
      })
    );

    expect(response.ok).toBe(false);
    const context = await testAuth.make().auth.$context;
    await expect(
      context.internalAdapter.findUserByEmail(email)
    ).resolves.toBeNull();
  });
});

describe("password hashes", () => {
  it("are stored as PBKDF2, not scrypt", async () => {
    const email = freshEmail();
    const userId = await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });

    const row = await testAuth.db
      .prepare(
        "SELECT password FROM account WHERE user_id = ? AND provider_id = 'credential'"
      )
      .bind(userId)
      .first<{ password: string }>();
    expect(row?.password).toMatch(/^pbkdf2-sha256\$\d+\$/);
  });
});

describe("set-password links", () => {
  const issue = async (email: string) => {
    const service = testAuth.make();
    const { token } = await createOrRecoverAdmin(service, { email });
    return { service, token };
  };

  it("are stored hashed: the raw token is nowhere in the database", async () => {
    const { token } = await issue(freshEmail());

    const { results } = await testAuth.db
      .prepare("SELECT identifier, value FROM verification")
      .all<{ identifier: string; value: string }>();
    expect(results.length).toBeGreaterThan(0);
    for (const row of results) {
      expect(row.identifier).not.toContain(token);
      expect(row.value).not.toContain(token);
    }
    expect(results.map(row => row.identifier)).toContain(
      await hashVerificationIdentifier(`reset-password:${token}`)
    );
  });

  it("work once: a second use of the same link is refused (on D1, without transactions)", async () => {
    const { service, token } = await issue(freshEmail());

    await expect(
      service.auth.api.resetPassword({
        body: { token, newPassword: "primera clave" },
      })
    ).resolves.toEqual({ status: true });
    await expect(
      service.auth.api.resetPassword({
        body: { token, newPassword: "segunda clave" },
      })
    ).rejects.toMatchObject({ body: { code: "INVALID_TOKEN" } });
  });

  it("expire after 72 hours", async () => {
    const { service, token } = await issue(freshEmail());

    vi.useFakeTimers({
      toFake: ["Date"],
      now: Date.now() + 72 * 3600_000 + 60_000,
    });
    await expect(
      service.auth.api.resetPassword({
        body: { token, newPassword: "tarde ya" },
      })
    ).rejects.toMatchObject({ body: { code: "INVALID_TOKEN" } });
  });

  it("still work just before 72 hours", async () => {
    const { service, token } = await issue(freshEmail());

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 71 * 3600_000 });
    await expect(
      service.auth.api.resetPassword({
        body: { token, newPassword: "justo a tiempo" },
      })
    ).resolves.toEqual({ status: true });
  });

  it("refuse a password shorter than 8 characters and keep the link usable", async () => {
    const { service, token } = await issue(freshEmail());

    await expect(
      service.auth.api.resetPassword({
        body: { token, newPassword: "corta12" },
      })
    ).rejects.toMatchObject({ body: { code: "PASSWORD_TOO_SHORT" } });
    await expect(
      service.auth.api.resetPassword({
        body: { token, newPassword: "abcdefgh" },
      })
    ).resolves.toEqual({ status: true });
  });

  it("revoke the user's other sessions when used", async () => {
    const email = freshEmail();
    await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });
    const cookie = cookiesFrom(await signIn(email, "caballo azul"));
    expect((await sessionOf(cookie)).status).toBe("signed-in");

    const service = testAuth.make();
    const token = await service.issueSetPasswordToken(email);
    await service.auth.api.resetPassword({
      body: { token: token!, newPassword: "otra clave nueva" },
    });

    expect((await sessionOf(cookie)).status).toBe("anonymous");
  });

  it("cannot be requested over HTTP: only the server issues them", async () => {
    const email = freshEmail();
    await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });

    const response = await testAuth
      .make()
      .auth.handler(authRequest("/request-password-reset", { email }));

    expect(response.status).toBe(404);
  });
});

describe("sign-in", () => {
  it("opens a session for the right password and refuses a wrong one or an unknown email alike", async () => {
    const email = freshEmail();
    await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });

    const right = await signIn(email, "caballo azul");
    const wrong = await signIn(email, "caballo verde");
    const unknown = await signIn(freshEmail(), "caballo azul");

    expect(right.status).toBe(200);
    expect((await sessionOf(cookiesFrom(right))).status).toBe("signed-in");
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
  });
});

describe("rate limit", () => {
  it("refuses the sixth attempt from one IP within a minute, across isolates, while another IP still signs in", async () => {
    const email = freshEmail();
    await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });
    const ip = freshIp();

    // Each attempt on a new instance, as separate isolates would serve them.
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt++) {
      const response = await signIn(
        email,
        "clave equivocada",
        ip,
        testAuth.make().auth
      );
      statuses.push(response.status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
    // The count lives in D1, which every isolate shares, not in Worker memory.
    const row = await testAuth.db
      .prepare("SELECT count FROM rate_limit WHERE key LIKE ?")
      .bind(`%${ip}%`)
      .first<{ count: number }>();
    expect(row?.count).toBe(5);

    // Even the right password is refused from that IP for now...
    expect((await signIn(email, "caballo azul", ip)).status).toBe(429);
    // ...while another IP signs in.
    expect((await signIn(email, "caballo azul", freshIp())).status).toBe(200);
  });

  it("lets the IP try again after a minute", async () => {
    const email = freshEmail();
    await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });
    const ip = freshIp();
    for (let attempt = 0; attempt < 5; attempt++) {
      await signIn(email, "clave equivocada", ip);
    }
    expect((await signIn(email, "caballo azul", ip)).status).toBe(429);

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61_000 });
    expect((await signIn(email, "caballo azul", ip)).status).toBe(200);
  });

  it("keys buckets by cf-connecting-ip only: other headers, or none, never share its bucket", async () => {
    const email = freshEmail();
    await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });
    const ip = freshIp();
    for (let attempt = 0; attempt < 5; attempt++) {
      await signIn(email, "clave equivocada", ip);
    }
    expect((await signIn(email, "caballo azul", ip)).status).toBe(429);

    // The same IP in X-Forwarded-For (which a client can forge) is not read:
    // the request lands in the no-IP bucket, not the exhausted one.
    const withoutCfIp = (extra: Record<string, string>) =>
      testAuth.make().auth.handler(
        new Request(`${ORIGIN}/api/auth/sign-in/email`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: ORIGIN,
            ...extra,
          },
          body: JSON.stringify({ email, password: "caballo azul" }),
        })
      );
    expect((await withoutCfIp({ "X-Forwarded-For": ip })).status).toBe(200);
    expect((await withoutCfIp({})).status).toBe(200);
    // A second cf-connecting-ip value has its own bucket.
    expect((await signIn(email, "caballo azul", freshIp())).status).toBe(200);
  });

  it("writes rows only for sign-in: other and unknown paths never touch the table", async () => {
    const email = freshEmail();
    await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });
    const ip = freshIp();
    const cookie = cookiesFrom(await signIn(email, "caballo azul", ip));
    const rowsFor = async (address: string) =>
      (
        await testAuth.db
          .prepare("SELECT key FROM rate_limit WHERE key LIKE ?")
          .bind(`${address}|%`)
          .all<{ key: string }>()
      ).results.map(row => row.key);
    expect(await rowsFor(ip)).toEqual([`${ip}|/sign-in/email`]);

    const auth = testAuth.make().auth;
    const statuses: number[] = [];
    for (const path of [
      "/no-existe",
      "/get-session",
      "/admin/list-users",
      "/reset-password",
      "/sign-out",
    ]) {
      const response = await auth.handler(
        authRequest(path, {}, { ip, cookie })
      );
      statuses.push(response.status);
    }

    // None of them was rate limited, and none wrote a row.
    expect(statuses).not.toContain(429);
    expect(await rowsFor(ip)).toEqual([`${ip}|/sign-in/email`]);
  });
});

describe("session cookie", () => {
  it("on an https origin is __Secure-, HttpOnly, Secure and SameSite=Lax", async () => {
    const email = freshEmail();
    await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });
    const response = await signIn(email, "caballo azul");

    const session = response.headers
      .getSetCookie()
      .find(cookie => cookie.includes("session_token="));
    expect(session).toBeDefined();
    const [pair, ...attributes] = session!.split(";").map(part => part.trim());
    expect(pair.startsWith("__Secure-")).toBe(true);
    const lower = attributes.map(attribute => attribute.toLowerCase());
    expect(lower).toContain("httponly");
    expect(lower).toContain("secure");
    expect(lower).toContain("samesite=lax");
  });

  it("on http://localhost (development) has no __Secure- prefix", async () => {
    const email = freshEmail();
    await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });
    const local = "http://localhost:4321";
    const response = await testAuth.make(local).auth.handler(
      new Request(`${local}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: local,
          "cf-connecting-ip": freshIp(),
        },
        body: JSON.stringify({ email, password: "caballo azul" }),
      })
    );

    expect(response.status).toBe(200);
    const session = response.headers
      .getSetCookie()
      .find(cookie => cookie.includes("session_token="));
    expect(session?.startsWith("better-auth.session_token=")).toBe(true);
  });
});

describe("sessions", () => {
  const signedInCookie = async () => {
    const email = freshEmail();
    const userId = await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });
    const cookie = cookiesFrom(await signIn(email, "caballo azul"));
    return { cookie, userId };
  };

  const expiryOf = async (userId: string) => {
    const row = await testAuth.db
      .prepare("SELECT expires_at FROM session WHERE user_id = ?")
      .bind(userId)
      .first<{ expires_at: number }>();
    return row?.expires_at;
  };

  it("last 30 days from sign-in", async () => {
    const before = Date.now();
    const { userId } = await signedInCookie();

    const expires = await expiryOf(userId);
    expect(expires).toBeGreaterThanOrEqual(
      before + SESSION_SECONDS * 1000 - 1000
    );
    expect(expires).toBeLessThanOrEqual(
      Date.now() + SESSION_SECONDS * 1000 + 1000
    );
  });

  it("keep working when used within 30 days, and their expiry moves forward", async () => {
    const { cookie, userId } = await signedInCookie();
    const first = (await expiryOf(userId))!;

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 20 * 86_400_000 });
    const lookup = await sessionOf(cookie);

    expect(lookup.status).toBe("signed-in");
    expect((await expiryOf(userId))!).toBeGreaterThan(first + 19 * 86_400_000);
    // The renewed cookie goes back to the browser.
    expect(
      lookup.status === "signed-in" && lookup.headers.get("set-cookie")
    ).toBeTruthy();
  });

  it("end when unused for more than 30 days", async () => {
    const { cookie } = await signedInCookie();

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 31 * 86_400_000 });

    expect((await sessionOf(cookie)).status).toBe("anonymous");
  });

  it("end on sign-out: the old cookie no longer opens a session", async () => {
    const { cookie } = await signedInCookie();

    const response = await testAuth
      .make()
      .auth.handler(authRequest("/sign-out", {}, { cookie }));

    expect(response.status).toBe(200);
    expect((await sessionOf(cookie)).status).toBe("anonymous");
  });

  it("are not opened by a cookie signed with another secret", async () => {
    const { cookie } = await signedInCookie();
    const { createD1Auth } = await import("./d1");
    const other = createD1Auth(testAuth.db, {
      secret: "another-test-only-secret-abcdefghijklmnopqrstuvwxyz",
      origin: ORIGIN,
    });

    const lookup = await readSession(
      other.auth,
      new Headers({ Cookie: cookie })
    );
    expect(lookup.status).toBe("anonymous");
  });
});
