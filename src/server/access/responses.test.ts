import { describe, expect, it } from "vitest";

import { refuseAdminRequest } from "./responses";

describe("refuseAdminRequest", () => {
  it("tells a signed-in non-admin which email they used, in a 403 page", async () => {
    const response = refuseAdminRequest(
      { status: "not-admin", email: "visitor@example.com" },
      false
    );
    const html = await response.text();

    expect(response.status).toBe(403);
    expect(html).toContain("No tenés permiso para entrar");
    expect(html).toContain("visitor@example.com");
  });

  it("escapes the email in the page", async () => {
    const response = refuseAdminRequest(
      { status: "not-admin", email: "<script>@example.com" },
      false
    );

    const html = await response.text();
    expect(html).not.toContain("<script>@");
    expect(html).toContain("&lt;script&gt;@example.com");
  });

  it("answers API routes with JSON", async () => {
    const response = refuseAdminRequest(
      { status: "not-admin", email: "visitor@example.com" },
      true
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: "No tenés permiso para entrar",
      email: "visitor@example.com",
    });
  });

  it("is never cached or indexed", () => {
    const response = refuseAdminRequest({ status: "unauthenticated" }, false);

    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
  });

  it("uses a retryable 503 when the Access keys cannot be fetched", async () => {
    const response = refuseAdminRequest({ status: "keys-unavailable" }, false);

    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("30");
    await expect(response.text()).resolves.toContain("Probá de nuevo");
  });

  it("uses 503 while Access is not configured", () => {
    expect(refuseAdminRequest({ status: "misconfigured" }, true).status).toBe(
      503
    );
  });
});
