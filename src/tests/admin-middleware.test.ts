import type { APIContext, MiddlewareHandler } from "astro";
import {
  afterAll,
  afterEach,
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

// The middleware with real Better Auth sessions on a local D1: the Worker env
// (`cloudflare:workers`) is filled per test with the test database and
// secret, and can be emptied or broken to check that the guard fails closed.

const env = vi.hoisted(() => ({}) as Record<string, unknown>);

vi.mock("cloudflare:workers", () => ({ env }));
vi.mock("astro:middleware", () => ({
  defineMiddleware: (handler: MiddlewareHandler) => handler,
}));

const { onRequest } = await import("../middleware");

const SECURITY_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

let testAuth: TestAuth;
let adminCookie: string;
let operatorCookie: string;
let otherRoleCookie: string;

beforeAll(async () => {
  testAuth = await createTestAuth();
  const signIn = async (email: string, role: string) => {
    await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
      role,
    });
    const response = await testAuth
      .make()
      .auth.handler(
        authRequest(
          "/sign-in/email",
          { email, password: "caballo azul" },
          { ip: `192.0.2.${role === "admin" ? 1 : role === "user" ? 2 : 4}` }
        )
      );
    return cookiesFrom(response);
  };
  adminCookie = await signIn("owner@example.com", "admin");
  operatorCookie = await signIn("operador@example.com", "user");
  otherRoleCookie = await signIn("otro@example.com", "superadmin");
}, 60_000);

afterAll(async () => {
  await testAuth.dispose();
});

beforeEach(() => {
  for (const key of Object.keys(env)) delete env[key];
  env.DB = testAuth.db;
  env.BETTER_AUTH_SECRET = TEST_SECRET;
});

afterEach(() => {
  vi.restoreAllMocks();
});

type Options = {
  url: string;
  routePattern?: string;
  isPrerendered?: boolean;
  cookie?: string;
  method?: string;
  headers?: Record<string, string>;
};

const call = async ({
  url,
  routePattern,
  isPrerendered,
  cookie,
  method,
  headers,
}: Options) => {
  const next = vi.fn(async () => new Response("page"));
  const context = {
    url: new URL(url),
    request: new Request(url, {
      method: method ?? "GET",
      headers: { ...headers, ...(cookie ? { Cookie: cookie } : {}) },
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

const expectLoginRedirect = (response: Response, location = "/ingresar") => {
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe(location);
  expectSecurityHeaders(response);
};

// Every page under the admin-only sections, as Astro routes it: a URL that
// matches it and its route pattern.
const adminOnlyPages = Object.keys(
  import.meta.glob("../pages/admin/{clubes,jugadores,operadores}/**/*.astro")
).map(file => {
  const routePattern = file
    .replace("../pages", "")
    .replace(/\.astro$/, "")
    .replace(/\/index$/, "");
  return [routePattern.replace(/\[[^\]]+\]/g, "x"), routePattern] as const;
});

// Every Torneos page, the same way. The middleware lets both roles in; each
// page refuses what the permission helper refuses (admin-tournament-routes).
const tournamentPages = Object.keys(
  import.meta.glob("../pages/admin/torneos/**/*.astro")
).map(file => {
  const routePattern = file
    .replace("../pages", "")
    .replace(/\.astro$/, "")
    .replace(/\/index$/, "");
  return [routePattern.replace(/\[[^\]]+\]/g, "x"), routePattern] as const;
});

describe("admin middleware", () => {
  it("passes public routes through untouched", async () => {
    const { response, next } = await call({ url: `${ORIGIN}/torneos` });

    expect(next).toHaveBeenCalledOnce();
    await expect(response.text()).resolves.toBe("page");
    expect(response.headers.get("X-Robots-Tag")).toBeNull();
  });

  it("lets the signed-in admin in, with the security headers and the user in locals", async () => {
    const { response, next, locals } = await call({
      url: `${ORIGIN}/admin`,
      cookie: adminCookie,
    });

    expect(next).toHaveBeenCalledOnce();
    expect(response.status).toBe(200);
    expectSecurityHeaders(response);
    expect(locals.admin).toMatchObject({
      email: "owner@example.com",
      name: "owner@example.com",
      role: "admin",
    });
    expect(locals.admin?.id).toEqual(expect.any(String));
    expect(locals.panel).toEqual({ user: locals.admin, role: "admin" });
  });

  describe.each(adminOnlyPages)("the admin on %s", (path, routePattern) => {
    it.each(["GET", "POST"])("reaches the page on %s", async method => {
      const { response, next, locals } = await call({
        url: `${ORIGIN}${path}`,
        routePattern,
        cookie: adminCookie,
        method,
        headers: { "Sec-Fetch-Site": "same-origin" },
      });

      expect(next).toHaveBeenCalledOnce();
      expect(response.status).toBe(200);
      expectSecurityHeaders(response);
      expect(locals.admin?.email).toBe("owner@example.com");
    });
  });

  describe("without a session", () => {
    it.each([
      ["/admin", "/ingresar"],
      ["/admin/clubes", "/ingresar?volver=%2Fadmin%2Fclubes"],
      [
        "/admin/jugadores/agustin-flores/editar",
        "/ingresar?volver=%2Fadmin%2Fjugadores%2Fagustin-flores%2Feditar",
      ],
    ])("redirects %s to the login", async (path, location) => {
      const { response, next } = await call({ url: `${ORIGIN}${path}` });

      expect(next).not.toHaveBeenCalled();
      expectLoginRedirect(response, location);
    });

    it("answers /api/admin/* with a JSON 401", async () => {
      const { response, next } = await call({
        url: `${ORIGIN}/api/admin/clubs`,
      });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(401);
      expectSecurityHeaders(response);
      await expect(response.json()).resolves.toHaveProperty("error");
    });

    it("treats a made-up or tampered cookie like no session", async () => {
      const { response, next } = await call({
        url: `${ORIGIN}/admin`,
        cookie: `${adminCookie.split("=")[0]}=forged.value`,
      });

      expect(next).not.toHaveBeenCalled();
      expectLoginRedirect(response);
    });
  });

  describe("a signed-in operator", () => {
    it.each(["/admin", "/admin/mas"])(
      "gets into %s, with the security headers and their panel role in locals",
      async path => {
        const { response, next, locals } = await call({
          url: `${ORIGIN}${path}`,
          cookie: operatorCookie,
        });

        expect(next).toHaveBeenCalledOnce();
        expect(response.status).toBe(200);
        expectSecurityHeaders(response);
        expect(locals.panel).toMatchObject({
          role: "operator",
          user: { email: "operador@example.com", role: "user" },
        });
        expect(locals.admin).toBeUndefined();
      }
    );

    it("finds every admin-only page to check", () => {
      expect(adminOnlyPages.map(([, routePattern]) => routePattern)).toEqual(
        expect.arrayContaining([
          "/admin/clubes",
          "/admin/clubes/nuevo",
          "/admin/clubes/[id]/editar",
          "/admin/jugadores",
          "/admin/jugadores/nuevo",
          "/admin/jugadores/[slug]/editar",
          "/admin/operadores",
          "/admin/operadores/nuevo",
          "/admin/operadores/[id]/enlace-nuevo",
        ])
      );
    });

    describe.each(adminOnlyPages)("on %s", (path, routePattern) => {
      it.each(["GET", "POST"])(
        "gets a 403 page on %s, before the page runs",
        async method => {
          const { response, next, locals } = await call({
            url: `${ORIGIN}${path}`,
            routePattern,
            cookie: operatorCookie,
            method,
            headers: { "Sec-Fetch-Site": "same-origin" },
          });

          expect(next).not.toHaveBeenCalled();
          expect(response.status).toBe(403);
          expect(response.headers.get("Content-Type")).toContain("text/html");
          await expect(response.text()).resolves.toContain(
            "Esta sección es solo para el administrador."
          );
          expectSecurityHeaders(response);
          expect(locals.panel).toBeUndefined();
        }
      );
    });

    it.each(["/admin/no-existe", "/admin/torneosx"])(
      "gets a 403 on the unknown admin path %s",
      async path => {
        const { response, next } = await call({
          url: `${ORIGIN}${path}`,
          routePattern: "/admin/[...path]",
          cookie: operatorCookie,
        });

        expect(next).not.toHaveBeenCalled();
        expect(response.status).toBe(403);
      }
    );

    it("finds every Torneos page to check", () => {
      expect(tournamentPages.map(([, routePattern]) => routePattern)).toEqual(
        expect.arrayContaining([
          "/admin/torneos",
          "/admin/torneos/nuevo",
          "/admin/torneos/[slug]",
          "/admin/torneos/[slug]/editar",
          "/admin/torneos/[slug]/puntuacion",
        ])
      );
    });

    describe.each(tournamentPages)(
      "on the Torneos page %s",
      (path, routePattern) => {
        it.each([
          ["the route pattern and the raw path", routePattern, path],
          ["the raw path only (unmatched route)", "/404", path.toUpperCase()],
        ])(
          "is let through to the page, which decides, by %s",
          async (_, pattern, url) => {
            const { response, next, locals } = await call({
              url: `${ORIGIN}${url}`,
              routePattern: pattern,
              cookie: operatorCookie,
              method: "POST",
              headers: { "Sec-Fetch-Site": "same-origin" },
            });

            expect(next).toHaveBeenCalledOnce();
            expect(response.status).toBe(200);
            expect(locals.panel?.role).toBe("operator");
            expect(locals.admin).toBeUndefined();
          }
        );
      }
    );

    it.each([
      "/admin/torneos/x%2F..%2Fclubes",
      "/admin/torneos/%2e%2e%2Fclubes",
      "/admin/torneos/x%2F..%2F..%2Fadmin%2Foperadores/editar",
    ])(
      "gets a 403 on %s, a Torneos route with a dot segment once decoded",
      async path => {
        const { response, next } = await call({
          url: `${ORIGIN}${path}`,
          routePattern: path.endsWith("/editar")
            ? "/admin/torneos/[slug]/editar"
            : "/admin/torneos/[slug]",
          cookie: operatorCookie,
        });

        expect(next).not.toHaveBeenCalled();
        expect(response.status).toBe(403);
      }
    );

    it("gets a 403 on an admin-only page spelled differently", async () => {
      const { response, next } = await call({
        url: `${ORIGIN}/ADMIN/%63lubes`,
        routePattern: "/404",
        isPrerendered: true,
        cookie: operatorCookie,
      });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(403);
    });

    describe.each([
      "/api/admin",
      "/api/admin/clubes",
      "/api/admin/clubs",
      "/api/admin/jugadores",
      "/api/admin/players",
      "/api/admin/operadores/nuevo",
      "/api/admin/operators",
    ])("on %s", path => {
      it.each(["GET", "POST"])(
        "gets a JSON 403 on %s, before the endpoint runs",
        async method => {
          const { response, next } = await call({
            url: `${ORIGIN}${path}`,
            routePattern: "/api/admin/[...path]",
            cookie: operatorCookie,
            method,
            headers: { "Sec-Fetch-Site": "same-origin" },
          });

          expect(next).not.toHaveBeenCalled();
          expect(response.status).toBe(403);
          expectSecurityHeaders(response);
          await expect(response.json()).resolves.toEqual({
            error: "No tenés acceso a esta sección",
          });
        }
      );
    });

    it("passes a same-origin POST to /admin on to the page", async () => {
      const { response, next } = await call({
        url: `${ORIGIN}/admin`,
        cookie: operatorCookie,
        method: "POST",
        headers: { "Sec-Fetch-Site": "same-origin" },
      });

      expect(next).toHaveBeenCalledOnce();
      expect(response.status).toBe(200);
    });

    it.each([
      ["/admin", "/admin"],
      ["/admin/clubes/nuevo", "/admin/clubes/nuevo"],
    ])(
      "refuses an operator's cross-site POST to %s",
      async (path, routePattern) => {
        const { response, next } = await call({
          url: `${ORIGIN}${path}`,
          routePattern,
          cookie: operatorCookie,
          method: "POST",
          headers: { "Sec-Fetch-Site": "cross-site" },
        });

        expect(next).not.toHaveBeenCalled();
        expect(response.status).toBe(403);
        await expect(response.text()).resolves.toContain("Pedido rechazado");
        expectSecurityHeaders(response);
      }
    );
  });

  describe("a signed-in user with an unknown role", () => {
    it("gets 403 on admin pages", async () => {
      const { response, next } = await call({
        url: `${ORIGIN}/admin/clubes`,
        cookie: otherRoleCookie,
      });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(403);
      expect(response.headers.get("Content-Type")).toContain("text/html");
      expectSecurityHeaders(response);
    });

    it("gets 403 on /admin", async () => {
      const { response, next } = await call({
        url: `${ORIGIN}/admin`,
        cookie: otherRoleCookie,
      });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(403);
      await expect(response.text()).resolves.toContain(
        "Tu cuenta no puede usar el panel de administración."
      );
    });
  });

  describe("the operator's old page (/operador)", () => {
    it.each([
      ["an operator", () => operatorCookie],
      ["the admin", () => adminCookie],
      ["a user with an unknown role", () => otherRoleCookie],
    ])("sends %s to /admin", async (_who, cookie) => {
      const { response, next, locals } = await call({
        url: `${ORIGIN}/operador`,
        cookie: cookie(),
      });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(303);
      expect(response.headers.get("Location")).toBe("/admin");
      expectSecurityHeaders(response);
      expect(locals.panel).toBeUndefined();
    });

    it("redirects to the login without a session", async () => {
      const { response, next } = await call({ url: `${ORIGIN}/operador` });

      expect(next).not.toHaveBeenCalled();
      expectLoginRedirect(response, "/ingresar");
    });

    it.each([
      ["/operador", "/operador"],
      ["/cerrar-sesion", "/cerrar-sesion"],
    ])(
      "refuses an operator's cross-site POST to %s",
      async (path, routePattern) => {
        const { response, next } = await call({
          url: `${ORIGIN}${path}`,
          routePattern,
          cookie: operatorCookie,
          method: "POST",
          headers: { "Sec-Fetch-Site": "cross-site" },
        });

        expect(next).not.toHaveBeenCalled();
        expect(response.status).toBe(403);
        expectSecurityHeaders(response);
      }
    );

    it("guards the operator page even when the URL is spelled differently", async () => {
      const { response, next } = await call({
        url: `${ORIGIN}/Operador/`,
        routePattern: "/404",
        isPrerendered: true,
      });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(303);
    });

    it("answers with a 503 while BETTER_AUTH_SECRET is unset", async () => {
      delete env.BETTER_AUTH_SECRET;
      const { response, next } = await call({
        url: `${ORIGIN}/operador`,
        cookie: operatorCookie,
      });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(503);
    });

    it("fails the build if the operator page is prerendered", async () => {
      await expect(
        call({ url: `${ORIGIN}/operador`, isPrerendered: true })
      ).rejects.toThrow(/prerender = false/);
    });
  });

  it("keeps a deactivated operator out of /admin, even with a session that survived", async () => {
    const userId = await createAccountWithPassword(testAuth, {
      email: "desactivado@example.com",
      password: "caballo azul",
      role: "user",
    });
    const cookie = cookiesFrom(
      await testAuth
        .make()
        .auth.handler(
          authRequest(
            "/sign-in/email",
            { email: "desactivado@example.com", password: "caballo azul" },
            { ip: "192.0.2.5" }
          )
        )
    );
    expect(
      (await call({ url: `${ORIGIN}/admin`, cookie })).response.status
    ).toBe(200);

    // Mark the ban without deleting the sessions (banUser deletes them), so
    // the guard's own ban check is what keeps the operator out.
    const context = await testAuth.make().auth.$context;
    await context.internalAdapter.updateUser(userId, { banned: true });

    const { response, next } = await call({ url: `${ORIGIN}/admin`, cookie });
    expect(next).not.toHaveBeenCalled();
    expectLoginRedirect(response);
  });

  // Issues 26 and 38: the assignment row stays when an operator is
  // deactivated (for history), so the ban alone must keep them out of the
  // tournament or evento they are still assigned to.
  it.each([
    {
      kind: "federation",
      n: 6,
      url: "/admin/torneos/asignado-baneado/partidos",
      setup: [
        "INSERT INTO tournaments (id, slug, name, club_id, status, scoring) VALUES (9601, 'asignado-baneado', 'Asignado', 'club-baneo', 'in_progress', '{\"bestOf\":1,\"targets\":[21]}')",
        "INSERT INTO tournament_operators (tournament_id, user_id) VALUES (9601, ?)",
      ],
    },
    {
      kind: "evento",
      n: 7,
      url: "/admin/eventos/asignado-baneado/partidos",
      setup: [
        "INSERT INTO unofficial_tournaments (id, slug, name, club_id, status) VALUES (9701, 'asignado-baneado', 'Asignado', 'club-baneo', 'in_progress')",
        "INSERT INTO unofficial_tournament_operators (tournament_id, user_id) VALUES (9701, ?)",
      ],
    },
  ])(
    "keeps a deactivated operator still assigned to a $kind tournament out of it",
    async ({ n, url, setup }) => {
      const email = `baneado-${n}@example.com`;
      const userId = await createAccountWithPassword(testAuth, {
        email,
        password: "caballo azul",
        role: "user",
      });
      await testAuth.db
        .prepare(
          "INSERT OR IGNORE INTO clubs (id, name, logo_path) VALUES ('club-baneo', 'Club', '/c.png')"
        )
        .run();
      for (const sql of setup) {
        const statement = testAuth.db.prepare(sql);
        await (sql.includes("?") ? statement.bind(userId) : statement).run();
      }
      const cookie = cookiesFrom(
        await testAuth
          .make()
          .auth.handler(
            authRequest(
              "/sign-in/email",
              { email, password: "caballo azul" },
              { ip: `192.0.2.${n}` }
            )
          )
      );
      const before = await call({ url: `${ORIGIN}${url}`, cookie });
      expect(before.next).toHaveBeenCalled();
      expect(before.locals.panel?.role).toBe("operator");

      const context = await testAuth.make().auth.$context;
      await context.internalAdapter.updateUser(userId, { banned: true });

      for (const method of ["GET", "POST"]) {
        const { response, next, locals } = await call({
          url: `${ORIGIN}${url}`,
          cookie,
          method,
          headers: { Origin: ORIGIN },
        });
        expect(next).not.toHaveBeenCalled();
        expect(locals.panel).toBeUndefined();
        expectLoginRedirect(
          response,
          `/ingresar?volver=${encodeURIComponent(url)}`
        );
      }
    }
  );

  it("stops letting a session in once it is signed out", async () => {
    await createAccountWithPassword(testAuth, {
      email: "salir@example.com",
      password: "caballo azul",
      role: "admin",
    });
    const cookie = cookiesFrom(
      await testAuth
        .make()
        .auth.handler(
          authRequest(
            "/sign-in/email",
            { email: "salir@example.com", password: "caballo azul" },
            { ip: "192.0.2.3" }
          )
        )
    );
    expect(
      (await call({ url: `${ORIGIN}/admin`, cookie })).response.status
    ).toBe(200);

    await testAuth
      .make()
      .auth.handler(authRequest("/sign-out", {}, { cookie }));

    expectLoginRedirect(
      (await call({ url: `${ORIGIN}/admin`, cookie })).response
    );
  });

  it("guards by the matched route even when the URL is spelled differently", async () => {
    const { response, next } = await call({
      url: `${ORIGIN}/Admin/`,
      routePattern: "/admin",
    });

    expect(next).not.toHaveBeenCalled();
    expect(response.status).toBe(303);
  });

  it.each(["/ADMIN", "/%61dmin", "//admin/clubes", "/API/ADMIN/clubs"])(
    "guards %s even when Astro routes it to the 404 page",
    async path => {
      const { response, next } = await call({
        url: `${ORIGIN}${path}`,
        routePattern: "/404",
        isPrerendered: true,
      });

      expect(next).not.toHaveBeenCalled();
      expect([303, 401]).toContain(response.status);
    }
  );

  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["shorter than 32 characters", "x".repeat(31)],
  ])(
    "refuses every admin route with a 503 while BETTER_AUTH_SECRET is %s",
    async (_case, secret) => {
      if (secret === undefined) delete env.BETTER_AUTH_SECRET;
      else env.BETTER_AUTH_SECRET = secret;

      for (const path of ["/admin", "/admin/clubes", "/api/admin/clubs"]) {
        const { response, next } = await call({
          url: `${ORIGIN}${path}`,
          cookie: adminCookie,
        });

        expect(next).not.toHaveBeenCalled();
        expect(response.status, path).toBe(503);
        expectSecurityHeaders(response);
      }
    }
  );

  describe("login routes", () => {
    it.each([
      ["/ingresar", "/ingresar"],
      ["/crear-contrasena", "/crear-contrasena"],
      ["/api/auth/get-session", "/api/auth/[...all]"],
    ])("lets %s through with the admin headers", async (path, routePattern) => {
      const { response, next } = await call({
        url: `${ORIGIN}${path}`,
        routePattern,
      });

      expect(next).toHaveBeenCalledOnce();
      expectSecurityHeaders(response);
    });

    it.each([
      ["/ingresar", "/ingresar"],
      ["/cerrar-sesion", "/cerrar-sesion"],
      ["/api/auth/sign-in/email", "/api/auth/[...all]"],
    ])("refuses a cross-site POST to %s", async (path, routePattern) => {
      const { response, next } = await call({
        url: `${ORIGIN}${path}`,
        routePattern,
        method: "POST",
        headers: { "Sec-Fetch-Site": "cross-site" },
      });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(403);
      expectSecurityHeaders(response);
    });

    it.each([
      ["GET", "/ingresar", "/ingresar"],
      ["GET", "/crear-contrasena", "/crear-contrasena"],
      ["POST", "/cerrar-sesion", "/cerrar-sesion"],
      ["POST", "/api/auth/sign-in/email", "/api/auth/[...all]"],
      ["GET", "/api/auth/get-session", "/api/auth/[...all]"],
    ])(
      "answers %s %s with a 503 while BETTER_AUTH_SECRET is unset",
      async (method, path, routePattern) => {
        delete env.BETTER_AUTH_SECRET;
        const { response, next } = await call({
          url: `${ORIGIN}${path}`,
          routePattern,
          method,
          headers: { "Sec-Fetch-Site": "same-origin" },
        });

        expect(next).not.toHaveBeenCalled();
        expect(response.status).toBe(503);
        expectSecurityHeaders(response);
      }
    );

    it("fails the build if a login page is prerendered", async () => {
      await expect(
        call({ url: `${ORIGIN}/ingresar`, isPrerendered: true })
      ).rejects.toThrow(/prerender = false/);
    });
  });

  describe("CSRF", () => {
    const write = (headers: Record<string, string>, method = "POST") =>
      call({
        url: `${ORIGIN}/api/admin/clubs`,
        method,
        headers,
        cookie: adminCookie,
      });

    it("refuses a cross-site POST with a valid session cookie with a 403, before any handler runs", async () => {
      const { response, next } = await write({
        "Sec-Fetch-Site": "cross-site",
      });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(403);
      expectSecurityHeaders(response);
    });

    it("refuses a same-site but cross-origin POST", async () => {
      const { response, next } = await write({ "Sec-Fetch-Site": "same-site" });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(403);
    });

    it("passes a same-origin POST from the admin on to the handler", async () => {
      const { response, next } = await write({
        "Sec-Fetch-Site": "same-origin",
      });

      expect(next).toHaveBeenCalledOnce();
      expect(response.status).toBe(200);
    });

    it("still asks for a session on a same-origin POST without one", async () => {
      const { response, next } = await call({
        url: `${ORIGIN}/api/admin/clubs`,
        method: "POST",
        headers: { "Sec-Fetch-Site": "same-origin" },
      });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(401);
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
    ])("the player form POST to %s", (path, routePattern) => {
      it("is refused cross-site, before the session is checked", async () => {
        const { response, next } = await call({
          url: `${ORIGIN}${path}`,
          routePattern,
          method: "POST",
          headers: { "Sec-Fetch-Site": "cross-site" },
          cookie: adminCookie,
        });

        expect(next).not.toHaveBeenCalled();
        expect(response.status).toBe(403);
        expectSecurityHeaders(response);
      });

      it("reaches the page for the same-origin admin", async () => {
        const { response, next } = await call({
          url: `${ORIGIN}${path}`,
          routePattern,
          method: "POST",
          headers: { "Sec-Fetch-Site": "same-origin" },
          cookie: adminCookie,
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

  describe("when checking the session throws", () => {
    const brokenDatabase = {
      prepare() {
        throw new Error("D1_ERROR: internal detail that must not leak");
      },
      batch() {
        throw new Error("D1_ERROR: internal detail that must not leak");
      },
    };

    it("refuses with a 503 that hides the error and never calls the handler", async () => {
      env.DB = brokenDatabase;
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const log = vi.spyOn(console, "error").mockImplementation(() => {});

      const { response, next } = await call({
        url: `${ORIGIN}/api/admin/clubs`,
        cookie: adminCookie,
      });

      expect(next).not.toHaveBeenCalled();
      expect(response.status).toBe(503);
      expectSecurityHeaders(response);
      const body = await response.text();
      expect(body).not.toContain("D1_ERROR");
      expect(body).not.toContain("internal detail");

      const logged = log.mock.calls.flat().map(String).join(" ");
      expect(logged).toContain("refusing with 503");
      expect(logged).not.toContain("internal detail");
      expect(logged).not.toContain(adminCookie);
    });

    it("answers a page with the HTML 503", async () => {
      env.DB = brokenDatabase;
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.spyOn(console, "error").mockImplementation(() => {});

      const { response } = await call({
        url: `${ORIGIN}/admin`,
        cookie: adminCookie,
      });

      expect(response.status).toBe(503);
      expect(response.headers.get("Content-Type")).toContain("text/html");
    });
  });

  it("fails the build if an admin route is prerendered", async () => {
    await expect(
      call({ url: `${ORIGIN}/admin`, isPrerendered: true })
    ).rejects.toThrow(/prerender = false/);
  });
});
