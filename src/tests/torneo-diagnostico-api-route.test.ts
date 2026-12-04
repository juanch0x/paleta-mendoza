import type { APIContext } from "astro";
import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({}) as Record<string, string | undefined>);

vi.mock("cloudflare:workers", () => ({ env }));

const { GET, prerender } = await import("../pages/api/torneo-diagnostico");

const callRoute = (headers?: HeadersInit) =>
  GET({
    request: new Request("https://example.test/api/torneo-diagnostico", {
      headers,
    }),
  } as APIContext);

describe("GET /api/torneo-diagnostico", () => {
  beforeEach(() => {
    for (const key of Object.keys(env)) delete env[key];
    env.TOURNAMENT_DIAGNOSTICS_TOKEN = "operator-token";
  });

  it("is rendered on demand", () => {
    expect(prerender).toBe(false);
  });

  it("returns 404 without an Authorization header", async () => {
    const response = await callRoute();

    expect(response.status).toBe(404);
  });

  it("returns 404 when the token does not match", async () => {
    const response = await callRoute({ Authorization: "Bearer wrong-token" });

    expect(response.status).toBe(404);
  });

  it("returns an uncached 503 when the token matches but Sheets is not configured", async () => {
    const response = await callRoute({
      Authorization: "Bearer operator-token",
    });

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: "El diagnóstico del torneo no está configurado.",
    });
  });
});
