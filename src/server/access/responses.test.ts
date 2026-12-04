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

  it.each(["unauthenticated", "misconfigured", "cross-site", "error"] as const)(
    "sends the security headers on a %s refusal",
    status => {
      for (const isApi of [false, true]) {
        const response = refuseAdminRequest({ status }, isApi);
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
        expect(response.headers.get("X-Frame-Options")).toBe("DENY");
        expect(response.headers.get("Content-Security-Policy")).toBe(
          "frame-ancestors 'none'"
        );
        expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
        expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
      }
    }
  );

  it("refuses a cross-site write with a 403 and no login prompt", () => {
    const response = refuseAdminRequest({ status: "cross-site" }, true);

    expect(response.status).toBe(403);
    expect(response.headers.get("WWW-Authenticate")).toBeNull();
  });

  it("uses 503 without a login prompt when checking access failed", () => {
    const response = refuseAdminRequest({ status: "error" }, false);

    expect(response.status).toBe(503);
    expect(response.headers.get("WWW-Authenticate")).toBeNull();
  });

  it("uses 503 without a login prompt while the login is not configured", () => {
    const response = refuseAdminRequest({ status: "misconfigured" }, true);

    expect(response.status).toBe(503);
    expect(response.headers.get("WWW-Authenticate")).toBeNull();
  });
});
