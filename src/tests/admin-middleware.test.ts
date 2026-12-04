import type { APIContext, MiddlewareHandler } from "astro";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The Worker env, filled per test. No D1 is needed: every case here is
// refused before the admins lookup.
const env = vi.hoisted(() => ({}) as Record<string, unknown>);

vi.mock("cloudflare:workers", () => ({ env }));
vi.mock("astro:middleware", () => ({
  defineMiddleware: (handler: MiddlewareHandler) => handler,
}));

const { onRequest } = await import("../middleware");

type Options = {
  url: string;
  routePattern?: string;
  isPrerendered?: boolean;
  headers?: HeadersInit;
};

const call = async ({ url, routePattern, isPrerendered, headers }: Options) => {
  const next = vi.fn(async () => new Response("page"));
  const context = {
    url: new URL(url),
    request: new Request(url, { headers }),
    routePattern: routePattern ?? new URL(url).pathname,
    isPrerendered: isPrerendered ?? false,
    locals: {},
  } as unknown as APIContext;
  const response = (await onRequest(context, next)) as Response;
  return { response, next };
};

describe("admin middleware", () => {
  beforeEach(() => {
    for (const key of Object.keys(env)) delete env[key];
    env.ACCESS_TEAM_DOMAIN = "paleta-test.cloudflareaccess.com";
    env.ACCESS_AUD = "test-aud-tag";
  });

  it("passes public routes through untouched", async () => {
    const { response, next } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/torneos",
    });

    expect(next).toHaveBeenCalledOnce();
    await expect(response.text()).resolves.toBe("page");
  });

  it("refuses /admin without an Access token with a 403 page", async () => {
    const { response, next } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/admin",
    });

    expect(next).not.toHaveBeenCalled();
    expect(response.status).toBe(403);
    expect(response.headers.get("Content-Type")).toContain("text/html");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("refuses /api/admin without an Access token with a JSON 403", async () => {
    const { response, next } = await call({
      url: "https://feat-x-paleta-mendoza.thejuasz.workers.dev/api/admin/clubs",
    });

    expect(next).not.toHaveBeenCalled();
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toHaveProperty("error");
  });

  it("refuses a forged token header", async () => {
    const { response, next } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/admin",
      headers: { "Cf-Access-Jwt-Assertion": "e30.e30.c2ln" },
    });

    expect(next).not.toHaveBeenCalled();
    expect(response.status).toBe(403);
  });

  it("guards by the matched route even when the URL is spelled differently", async () => {
    const { response, next } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/Admin/",
      routePattern: "/admin",
    });

    expect(next).not.toHaveBeenCalled();
    expect(response.status).toBe(403);
  });

  it("does not honor the dev bypass on a deployed hostname", async () => {
    env.ACCESS_DEV_BYPASS_EMAIL = "owner@example.com";

    const { response, next } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/admin",
    });

    expect(next).not.toHaveBeenCalled();
    expect(response.status).toBe(403);
  });

  it("refuses with a 503 while Access is not configured", async () => {
    env.ACCESS_AUD = "";

    const { response, next } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/admin",
    });

    expect(next).not.toHaveBeenCalled();
    expect(response.status).toBe(503);
  });

  it("refuses an unknown admin path that Astro routes to the 404 page", async () => {
    const { response, next } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/api/admin/unknown",
      routePattern: "/404",
      isPrerendered: true,
    });

    expect(next).not.toHaveBeenCalled();
    expect(response.status).toBe(403);
  });

  it("fails the build if an admin route is prerendered", async () => {
    await expect(
      call({
        url: "https://paleta-mendoza.test/admin",
        isPrerendered: true,
      })
    ).rejects.toThrow(/prerender = false/);
  });
});
