import type { APIContext, MiddlewareHandler } from "astro";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The Worker env, filled per test, and an in-memory `admins` table in place
// of D1.
const env = vi.hoisted(() => ({}) as Record<string, unknown>);
const adminEmails = vi.hoisted(() => new Set<string>());

vi.mock("cloudflare:workers", () => ({ env }));
vi.mock("astro:middleware", () => ({
  defineMiddleware: (handler: MiddlewareHandler) => handler,
}));
vi.mock("@/data/repositories/d1", () => ({
  createD1AdminRepository: () => ({
    isAdmin: async (email: string) => adminEmails.has(email),
  }),
}));

const { onRequest } = await import("../middleware");

const PASSWORD = "correct-horse-battery-staple";
const CHALLENGE = 'Basic realm="Paleta Mendoza admin", charset="UTF-8"';

const basic = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`, "utf8").toString("base64")}`;

type Options = {
  url: string;
  routePattern?: string;
  isPrerendered?: boolean;
  authorization?: string;
};

const call = async ({
  url,
  routePattern,
  isPrerendered,
  authorization,
}: Options) => {
  const next = vi.fn(async () => new Response("page"));
  const context = {
    url: new URL(url),
    request: new Request(url, {
      headers: authorization ? { Authorization: authorization } : {},
    }),
    routePattern: routePattern ?? new URL(url).pathname,
    isPrerendered: isPrerendered ?? false,
    locals: {} as App.Locals,
  } as unknown as APIContext;
  const response = (await onRequest(context, next)) as Response;
  return { response, next, locals: context.locals };
};

const expectChallenge = (response: Response) => {
  expect(response.status).toBe(401);
  expect(response.headers.get("WWW-Authenticate")).toBe(CHALLENGE);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
};

describe("admin middleware", () => {
  beforeEach(() => {
    for (const key of Object.keys(env)) delete env[key];
    env.ADMIN_PASSWORD = PASSWORD;
    adminEmails.clear();
    adminEmails.add("owner@example.com");
  });

  it("passes public routes through untouched", async () => {
    const { response, next } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/torneos",
    });

    expect(next).toHaveBeenCalledOnce();
    await expect(response.text()).resolves.toBe("page");
  });

  it("lets an admin with the right password in, uncached", async () => {
    const { response, next, locals } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/admin",
      authorization: basic("owner@example.com", PASSWORD),
    });

    expect(next).toHaveBeenCalledOnce();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(locals.admin).toEqual({ email: "owner@example.com" });
  });

  it("normalizes the email's case and whitespace", async () => {
    const { response, locals } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/admin",
      authorization: basic("  Owner@EXAMPLE.com", PASSWORD),
    });

    expect(response.status).toBe(200);
    expect(locals.admin).toEqual({ email: "owner@example.com" });
  });

  it("challenges /admin without an Authorization header with a 401 page", async () => {
    const { response, next } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/admin",
    });

    expect(next).not.toHaveBeenCalled();
    expectChallenge(response);
    expect(response.headers.get("Content-Type")).toContain("text/html");
  });

  it("challenges /api/admin without an Authorization header with a JSON 401", async () => {
    const { response, next } = await call({
      url: "https://feat-x-paleta-mendoza.thejuasz.workers.dev/api/admin/clubs",
    });

    expect(next).not.toHaveBeenCalled();
    expectChallenge(response);
    await expect(response.json()).resolves.toHaveProperty("error");
  });

  it.each([
    ["a malformed header", "Basic"],
    ["another scheme", "Bearer e30.e30.c2ln"],
    ["bad base64", "Basic ***"],
    ["a wrong password", basic("owner@example.com", "wrong-password-123456")],
  ])("challenges %s", async (_case, authorization) => {
    const { response, next } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/admin",
      authorization,
    });

    expect(next).not.toHaveBeenCalled();
    expectChallenge(response);
  });

  it("answers an unknown email exactly like a wrong password", async () => {
    const unknown = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/admin",
      authorization: basic("visitor@example.com", PASSWORD),
    });
    const wrong = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/admin",
      authorization: basic("owner@example.com", "wrong-password-123456"),
    });

    expect(unknown.next).not.toHaveBeenCalled();
    expectChallenge(unknown.response);
    await expect(unknown.response.text()).resolves.toBe(
      await wrong.response.text()
    );
  });

  it("guards by the matched route even when the URL is spelled differently", async () => {
    const { response, next } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/Admin/",
      routePattern: "/admin",
    });

    expect(next).not.toHaveBeenCalled();
    expectChallenge(response);
  });

  it.each(["/ADMIN", "/%61dmin", "//admin/clubes", "/API/ADMIN/clubs"])(
    "guards %s even when Astro routes it to the 404 page",
    async path => {
      const { response, next } = await call({
        url: `https://paleta-mendoza.thejuasz.workers.dev${path}`,
        routePattern: "/404",
        isPrerendered: true,
      });

      expect(next).not.toHaveBeenCalled();
      expectChallenge(response);
    }
  );

  it("guards an unknown admin path that Astro routes to the 404 page", async () => {
    const { response, next } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/api/admin/unknown",
      routePattern: "/404",
      isPrerendered: true,
    });

    expect(next).not.toHaveBeenCalled();
    expectChallenge(response);
  });

  it("does not honor the dev bypass on a deployed hostname", async () => {
    env.ADMIN_DEV_BYPASS_EMAIL = "owner@example.com";

    const { response, next } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/admin",
    });

    expect(next).not.toHaveBeenCalled();
    expectChallenge(response);
  });

  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["shorter than 16 characters", "short-secret"],
  ])(
    "refuses with a 503 while ADMIN_PASSWORD is %s",
    async (_case, password) => {
      if (password === undefined) delete env.ADMIN_PASSWORD;
      else env.ADMIN_PASSWORD = password;

      const { response, next } = await call({
        url: "https://paleta-mendoza.thejuasz.workers.dev/admin",
        authorization: basic("owner@example.com", password ?? ""),
      });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(503);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.get("WWW-Authenticate")).toBeNull();
    }
  );

  it("fails the build if an admin route is prerendered", async () => {
    await expect(
      call({
        url: "https://paleta-mendoza.test/admin",
        isPrerendered: true,
      })
    ).rejects.toThrow(/prerender = false/);
  });
});
