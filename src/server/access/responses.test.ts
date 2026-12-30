import { describe, expect, it } from "vitest";

import { panelNav } from "../admin/menu";
import { refuseAdminRequest } from "./responses";

describe("refuseAdminRequest", () => {
  it("answers a page with a 401 page that links to the login, without a browser prompt", async () => {
    const response = refuseAdminRequest({ status: "unauthenticated" }, false);

    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toBeNull();
    expect(response.headers.get("Content-Type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain("Tenés que iniciar sesión");
    expect(html).toContain('href="/ingresar"');
    expect(html).not.toContain("Recargá");
  });

  it("answers API routes with a JSON 401", async () => {
    const response = refuseAdminRequest({ status: "unauthenticated" }, true);

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: "Tenés que iniciar sesión",
    });
  });

  it("answers a signed-in user who is not the admin with a 403", async () => {
    const page = refuseAdminRequest({ status: "forbidden" }, false);
    const api = refuseAdminRequest({ status: "forbidden" }, true);

    expect(page.status).toBe(403);
    await expect(page.text()).resolves.toContain("No tenés acceso");
    expect(api.status).toBe(403);
    await expect(api.json()).resolves.toEqual({ error: "No tenés acceso" });
  });

  it("answers an operator on an admin-only section with a 403 that links back to the panel", async () => {
    const page = refuseAdminRequest({ status: "admin-only" }, false);
    const api = refuseAdminRequest({ status: "admin-only" }, true);

    expect(page.status).toBe(403);
    const html = await page.text();
    expect(html).toContain("Esta sección es solo para el administrador.");
    expect(html).toContain('href="/admin"');
    expect(api.status).toBe(403);
    await expect(api.json()).resolves.toEqual({
      error: "No tenés acceso a esta sección",
    });
  });

  it.each(["admin-only", "not-your-tournament", "not-your-evento"] as const)(
    "keeps the operator's whole menu on a %s refusal",
    async status => {
      const html = await refuseAdminRequest({ status }, false).text();
      const nav = html.match(/<nav aria-label="Panel">.*<\/nav>/s)?.[0] ?? "";
      const links = [...nav.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)];
      const { bar } = panelNav({ id: "u2", role: "user" }, "/admin");

      expect(links.map(([, href, label]) => [label, href])).toEqual(
        bar.map(item => [item.label, item.href])
      );
    }
  );

  it.each([
    "unauthenticated",
    "forbidden",
    "misconfigured",
    "cross-site",
    "error",
  ] as const)("shows no menu on a %s refusal", async status => {
    const html = await refuseAdminRequest({ status }, false).text();

    expect(html).not.toContain("<nav");
  });

  it.each([
    "unauthenticated",
    "forbidden",
    "admin-only",
    "misconfigured",
    "cross-site",
    "error",
  ] as const)("sends the security headers on a %s refusal", status => {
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
  });

  it("refuses a cross-site write with a 403", () => {
    const response = refuseAdminRequest({ status: "cross-site" }, true);

    expect(response.status).toBe(403);
  });

  it("uses 503 when checking access failed", () => {
    const response = refuseAdminRequest({ status: "error" }, false);

    expect(response.status).toBe(503);
  });

  it("uses 503 while the login is not configured", () => {
    const response = refuseAdminRequest({ status: "misconfigured" }, true);

    expect(response.status).toBe(503);
  });
});
