import type { APIContext } from "astro";
import {
  afterAll,
  beforeAll,
  beforeEach,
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
} from "./auth-d1";

// The /api/auth/* route (src/pages/api/auth/[...all].ts) on a local D1: only
// the allow-listed endpoints reach Better Auth; everything else is a 404 that
// writes nothing.

const env = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock("cloudflare:workers", () => ({ env }));

const { ALL } = await import("../pages/api/auth/[...all]");

let testAuth: TestAuth;
let operatorCookie: string;

beforeAll(async () => {
  testAuth = await createTestAuth();
  await createAccountWithPassword(testAuth, {
    email: "operador@example.com",
    password: "caballo azul",
    role: "user",
  });
  const response = await testAuth
    .make()
    .auth.handler(
      authRequest(
        "/sign-in/email",
        { email: "operador@example.com", password: "caballo azul" },
        { ip: "192.0.2.50" }
      )
    );
  operatorCookie = cookiesFrom(response);
}, 60_000);

afterAll(async () => {
  await testAuth.dispose();
});

beforeEach(() => {
  for (const key of Object.keys(env)) delete env[key];
  env.DB = testAuth.db;
  env.BETTER_AUTH_SECRET = TEST_SECRET;
});

const call = (request: Request) =>
  ALL({ request, url: new URL(request.url) } as unknown as APIContext);

const rateLimitRows = async () =>
  (await testAuth.db
    .prepare("SELECT COUNT(*) AS n FROM rate_limit")
    .first<{ n: number }>())!.n;

describe("/api/auth/*", () => {
  it("answers an unknown path with a 404 and writes no rate limit row", async () => {
    const before = await rateLimitRows();

    const responses = await Promise.all(
      ["/no-existe", "/sign-up/email", "/reset-password", "/x/y/z"].map(path =>
        call(authRequest(path, {}, { ip: "198.51.100.200" }))
      )
    );

    expect(responses.map(response => response.status)).toEqual([
      404, 404, 404, 404,
    ]);
    expect(await rateLimitRows()).toBe(before);
  });

  it("answers GET on the sign-in path with a 404: only POST is open", async () => {
    const response = await call(
      new Request(`${ORIGIN}/api/auth/sign-in/email`)
    );
    expect(response.status).toBe(404);
  });

  it.each([
    ["anonymous", undefined],
    ["a signed-in operator", "operator"],
  ])(
    "answers the admin plugin's endpoints with a 404 for %s",
    async (_who, as) => {
      const cookie = as ? operatorCookie : undefined;
      const responses = await Promise.all([
        call(
          new Request(`${ORIGIN}/api/auth/admin/list-users`, {
            headers: cookie ? { Cookie: cookie } : {},
          })
        ),
        call(
          authRequest(
            "/admin/set-role",
            { userId: "x", role: "admin" },
            { cookie }
          )
        ),
        call(
          authRequest(
            "/admin/create-user",
            { email: "intruso@example.com", password: "x", name: "x" },
            { cookie }
          )
        ),
      ]);
      expect(responses.map(response => response.status)).toEqual([
        404, 404, 404,
      ]);
    }
  );

  it("passes email sign-in on to Better Auth", async () => {
    const response = await call(
      authRequest(
        "/sign-in/email",
        { email: "operador@example.com", password: "caballo azul" },
        { ip: "198.51.100.201" }
      )
    );
    expect(response.status).toBe(200);
    expect(cookiesFrom(response)).toContain("session_token=");
  });

  it("answers email sign-in with a 503 while BETTER_AUTH_SECRET is unset", async () => {
    delete env.BETTER_AUTH_SECRET;
    const response = await call(
      authRequest("/sign-in/email", { email: "a@example.com", password: "x" })
    );
    expect(response.status).toBe(503);
  });
});
