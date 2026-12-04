import { describe, expect, it } from "vitest";

import { refuseAdminRequest } from "./responses";

const CHALLENGE = 'Basic realm="Paleta Mendoza admin", charset="UTF-8"';

describe("refuseAdminRequest", () => {
  it("asks the browser for credentials with a 401 page", async () => {
    const response = refuseAdminRequest({ status: "unauthenticated" }, false);

    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toBe(CHALLENGE);
    expect(response.headers.get("Content-Type")).toContain("text/html");
    await expect(response.text()).resolves.toContain(
      "Tenés que iniciar sesión"
    );
  });

  it("answers API routes with a JSON 401 and the same challenge", async () => {
    const response = refuseAdminRequest({ status: "unauthenticated" }, true);

    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toBe(CHALLENGE);
    await expect(response.json()).resolves.toEqual({
      error: "Tenés que iniciar sesión",
    });
  });

  it("is never cached or indexed", () => {
    for (const refusal of [
      { status: "unauthenticated" },
      { status: "misconfigured" },
    ] as const) {
      const response = refuseAdminRequest(refusal, false);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
    }
  });

  it("uses 503 without a login prompt while the login is not configured", () => {
    const response = refuseAdminRequest({ status: "misconfigured" }, true);

    expect(response.status).toBe(503);
    expect(response.headers.get("WWW-Authenticate")).toBeNull();
  });
});
