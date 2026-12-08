import type { APIContext, MiddlewareHandler } from "astro";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The Worker env, filled per test, and an in-memory `admins` table in place
// of D1 (which can be told to fail, as D1 does when it is unreachable).
const env = vi.hoisted(() => ({}) as Record<string, unknown>);
const adminsTable = vi.hoisted(() => ({
  emails: new Set<string>(),
  fails: false,
}));

vi.mock("cloudflare:workers", () => ({ env }));
vi.mock("astro:middleware", () => ({
  defineMiddleware: (handler: MiddlewareHandler) => handler,
}));
vi.mock("@/data/repositories/d1", () => ({
  createD1AdminRepository: () => ({
    isAdmin: async (email: string) => {
      if (adminsTable.fails) {
        throw new Error("D1_ERROR: internal detail that must not leak");
      }
      return adminsTable.emails.has(email);
    },
  }),
}));

const { onRequest } = await import("../middleware");

const ORIGIN = "https://paleta-mendoza.thejuasz.workers.dev";
const PASSWORD = "correct-horse-battery-staple";
const CHALLENGE = 'Basic realm="Paleta Mendoza admin", charset="UTF-8"';
const SECURITY_HEADERS = {
  "Cache-Control": "no-store",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

const basic = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`, "utf8").toString("base64")}`;

type Options = {
  url: string;
  routePattern?: string;
  isPrerendered?: boolean;
  authorization?: string;
  method?: string;
  headers?: Record<string, string>;
};

const call = async ({
  url,
  routePattern,
  isPrerendered,
  authorization,
  method,
  headers,
}: Options) => {
  const next = vi.fn(async () => new Response("page"));
  const context = {
    url: new URL(url),
    request: new Request(url, {
      method: method ?? "GET",
      headers: {
        ...headers,
        ...(authorization ? { Authorization: authorization } : {}),
      },
    }),
    routePattern: routePattern ?? new URL(url).pathname,
    isPrerendered: isPrerendered ?? false,
    locals: {} as App.Locals,
  } as unknown as APIContext;
  const response = (await onRequest(context, next)) as Response;
  return { response, next, locals: context.locals };
};

const expectSecurityHeaders = (response: Response) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    expect(response.headers.get(name), name).toBe(value);
  }
};

const expectChallenge = (response: Response) => {
  expect(response.status).toBe(401);
  expect(response.headers.get("WWW-Authenticate")).toBe(CHALLENGE);
  expectSecurityHeaders(response);
};

describe("admin middleware", () => {
  beforeEach(() => {
    for (const key of Object.keys(env)) delete env[key];
    env.ADMIN_PASSWORD = PASSWORD;
    adminsTable.emails.clear();
    adminsTable.emails.add("owner@example.com");
    adminsTable.fails = false;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("passes public routes through untouched", async () => {
    const { response, next } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/torneos",
    });

    expect(next).toHaveBeenCalledOnce();
    await expect(response.text()).resolves.toBe("page");
  });

  it("lets an admin with the right password in, with the security headers", async () => {
    const { response, next, locals } = await call({
      url: "https://paleta-mendoza.thejuasz.workers.dev/admin",
      authorization: basic("owner@example.com", PASSWORD),
    });

    expect(next).toHaveBeenCalledOnce();
    expect(response.status).toBe(200);
    expectSecurityHeaders(response);
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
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
    ["shorter than 24 characters", "x".repeat(23)],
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
      expectSecurityHeaders(response);
      expect(response.headers.get("WWW-Authenticate")).toBeNull();
    }
  );

  describe("CSRF", () => {
    const write = (headers: Record<string, string>, method = "POST") =>
      call({
        url: `${ORIGIN}/api/admin/clubs`,
        method,
        headers,
        authorization: basic("owner@example.com", PASSWORD),
      });

    it("refuses a cross-site POST with a 403, before the login is checked", async () => {
      const { response, next } = await write({
        "Sec-Fetch-Site": "cross-site",
      });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(403);
      expect(response.headers.get("WWW-Authenticate")).toBeNull();
      expectSecurityHeaders(response);
    });

    it("refuses a same-site but cross-origin POST", async () => {
      const { response, next } = await write({ "Sec-Fetch-Site": "same-site" });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(403);
    });

    it("refuses a cross-site POST before credentials, even without them", async () => {
      const { response } = await call({
        url: `${ORIGIN}/api/admin/clubs`,
        method: "POST",
        headers: { "Sec-Fetch-Site": "cross-site" },
      });

      expect(response.status).toBe(403);
    });

    it("passes a same-origin POST on to the login check", async () => {
      const { response, next } = await write({
        "Sec-Fetch-Site": "same-origin",
      });

      expect(next).toHaveBeenCalledOnce();
      expect(response.status).toBe(200);
    });

    it("still asks for credentials on a same-origin POST without them", async () => {
      const { response, next } = await call({
        url: `${ORIGIN}/api/admin/clubs`,
        method: "POST",
        headers: { "Sec-Fetch-Site": "same-origin" },
      });

      expect(next).not.toHaveBeenCalled();
      expectChallenge(response);
    });

    it("accepts a matching Origin when Sec-Fetch-Site is absent", async () => {
      const { response, next } = await write({ Origin: ORIGIN });

      expect(next).toHaveBeenCalledOnce();
      expect(response.status).toBe(200);
    });

    it("refuses a foreign Origin when Sec-Fetch-Site is absent", async () => {
      const { response, next } = await write({
        Origin: "https://attacker.example.com",
      });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(403);
    });

    it("refuses a POST with neither Sec-Fetch-Site nor Origin", async () => {
      const { response, next } = await write({});

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(403);
      expectSecurityHeaders(response);
    });

    it.each(["PUT", "PATCH", "DELETE"])("checks %s like POST", async method => {
      const { response } = await write(
        { "Sec-Fetch-Site": "cross-site" },
        method
      );
      expect(response.status).toBe(403);
    });

    describe.each([
      ["/admin/jugadores/nuevo", "/admin/jugadores/nuevo"],
      [
        "/admin/jugadores/agustin-flores/editar",
        "/admin/jugadores/[slug]/editar",
      ],
      [
        "/admin/jugadores/agustin-flores/categorias",
        "/admin/jugadores/[slug]/categorias",
      ],
      [
        "/admin/jugadores/agustin-flores/categorias/borrar?desde=2026-01-01",
        "/admin/jugadores/[slug]/categorias/borrar",
      ],
      [
        "/admin/jugadores/agustin-flores/posiciones",
        "/admin/jugadores/[slug]/posiciones",
      ],
      [
        "/admin/jugadores/agustin-flores/posiciones/borrar?anio=2026",
        "/admin/jugadores/[slug]/posiciones/borrar",
      ],
    ])("the player form POST to %s", (path, routePattern) => {
      it("is refused cross-site, before the login is checked", async () => {
        const { response, next } = await call({
          url: `${ORIGIN}${path}`,
          routePattern,
          method: "POST",
          headers: { "Sec-Fetch-Site": "cross-site" },
          authorization: basic("owner@example.com", PASSWORD),
        });

        expect(next).not.toHaveBeenCalled();
        expect(response.status).toBe(403);
        expectSecurityHeaders(response);
      });

      it("asks for credentials on a same-origin POST without them", async () => {
        const { response, next } = await call({
          url: `${ORIGIN}${path}`,
          routePattern,
          method: "POST",
          headers: { "Sec-Fetch-Site": "same-origin" },
        });

        expect(next).not.toHaveBeenCalled();
        expectChallenge(response);
      });

      it("reaches the page for a same-origin admin", async () => {
        const { response, next } = await call({
          url: `${ORIGIN}${path}`,
          routePattern,
          method: "POST",
          headers: { "Sec-Fetch-Site": "same-origin" },
          authorization: basic("owner@example.com", PASSWORD),
        });

        expect(next).toHaveBeenCalledOnce();
        expect(response.status).toBe(200);
        expectSecurityHeaders(response);
      });
    });

    it.each(["GET", "HEAD", "OPTIONS"])("does not check %s", async method => {
      const { response, next } = await write(
        { "Sec-Fetch-Site": "cross-site" },
        method
      );

      expect(next).toHaveBeenCalledOnce();
      expect(response.status).toBe(200);
    });
  });

  describe("when checking access throws", () => {
    it("refuses with a 503 that hides the error and never calls the page", async () => {
      adminsTable.fails = true;
      const log = vi.spyOn(console, "error").mockImplementation(() => {});

      const { response, next } = await call({
        url: `${ORIGIN}/api/admin/clubs`,
        authorization: basic("owner@example.com", PASSWORD),
      });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(503);
      expect(response.headers.get("WWW-Authenticate")).toBeNull();
      expectSecurityHeaders(response);
      const body = await response.text();
      expect(body).not.toContain("D1_ERROR");
      expect(body).not.toContain("internal detail");

      expect(log).toHaveBeenCalledOnce();
      const logged = log.mock.calls.flat().map(String).join(" ");
      expect(logged).not.toContain("internal detail");
      expect(logged).not.toContain("owner@example.com");
      expect(logged).not.toContain(PASSWORD);
      expect(logged).not.toContain("Basic ");
    });

    it("answers a page with the HTML 503", async () => {
      adminsTable.fails = true;
      vi.spyOn(console, "error").mockImplementation(() => {});

      const { response } = await call({
        url: `${ORIGIN}/admin`,
        authorization: basic("owner@example.com", PASSWORD),
      });

      expect(response.status).toBe(503);
      expect(response.headers.get("Content-Type")).toContain("text/html");
    });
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
