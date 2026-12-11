import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  authRequest,
  cookiesFrom,
  createAccountWithPassword,
  createTestAuth,
  ORIGIN,
  type TestAuth,
} from "../../tests/auth-d1";
import { AUTH_MESSAGES, setPasswordPage, signInPage } from "../auth/pages";
import { readSession } from "../auth/session";
import { operatorAccounts } from "./operator-accounts";
import {
  LIST_ACTIONS,
  newLinkPage,
  newOperatorPage,
  OPERATOR_MESSAGES,
  operatorListPage,
  type NewLinkView,
  type NewOperatorView,
  type OperatorListView,
  type PageResult,
} from "./operators";

// The operators admin (issue 19): its pages' request handling and the
// account actions behind them, against Better Auth on a local D1, with a
// real admin session.

const ADMIN_EMAIL = "dueno@example.com";
const PASSWORD = "caballo azul";

let testAuth: TestAuth;
let adminCookie: string;
let adminId: string;
let counter = 0;
const freshEmail = () => `operador${++counter}@example.com`;
const freshIp = () => `198.51.100.${++counter}`;
const logs: string[] = [];
const log = (message: string) => logs.push(message);

const signInCookie = async (email: string, password: string) => {
  const response = await testAuth
    .make()
    .auth.handler(
      authRequest("/sign-in/email", { email, password }, { ip: freshIp() })
    );
  return response.ok ? cookiesFrom(response) : undefined;
};

beforeAll(async () => {
  testAuth = await createTestAuth();
  adminId = await createAccountWithPassword(testAuth, {
    email: ADMIN_EMAIL,
    password: PASSWORD,
    role: "admin",
  });
  adminCookie = (await signInCookie(ADMIN_EMAIL, PASSWORD))!;
}, 60_000);

afterAll(async () => {
  await testAuth.dispose();
});

const accountsAs = (cookie: string, origin = ORIGIN) =>
  operatorAccounts(testAuth.make(origin), new Headers({ Cookie: cookie }));
const adminAccounts = (origin = ORIGIN) => accountsAs(adminCookie, origin);

const post = (path: string, fields: Record<string, string>) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { Cookie: adminCookie },
    body: new URLSearchParams(fields),
  });
const get = (path: string) =>
  new Request(`${ORIGIN}${path}`, { headers: { Cookie: adminCookie } });

function rendered<View>(result: PageResult<View>): View {
  if (result.kind !== "render") throw new Error(`got ${result.kind}`);
  return result.view;
}

const tokenOf = (url: string) => new URL(url).searchParams.get("token")!;

/** Creates an operator through the page and returns them and their link. */
async function createOperator(
  name = "Operador de Prueba",
  email = freshEmail()
) {
  const result = await newOperatorPage({
    request: post("/admin/operadores/nuevo", { name, email }),
    origin: ORIGIN,
    accounts: adminAccounts(),
    log,
  });
  const view = rendered(result) as NewOperatorView;
  if (view.state !== "created") throw new Error(`got ${view.state}`);
  const operator = (await adminAccounts().list()).find(
    item => item.email === email
  )!;
  return { operator, email, link: view.link.url };
}

const setPassword = async (link: string, password: string) =>
  setPasswordPage({
    request: new Request(`${ORIGIN}/crear-contrasena`, {
      method: "POST",
      body: new URLSearchParams({ token: tokenOf(link), password }),
    }),
    service: testAuth.make(),
  });

const login = (email: string, password: string) =>
  signInPage({
    request: new Request(`${ORIGIN}/ingresar`, {
      method: "POST",
      headers: { "cf-connecting-ip": freshIp() },
      body: new URLSearchParams({ email, password }),
    }),
    service: testAuth.make(),
  });

const isSignedIn = async (cookie: string) =>
  (await readSession(testAuth.make().auth, new Headers({ Cookie: cookie })))
    .status === "signed-in";

describe("creating an operator", () => {
  it("shows a link once; it sets an 8-character password and the operator lands on /operador", async () => {
    const result = await newOperatorPage({
      request: post("/admin/operadores/nuevo", {
        name: "  Ana   Pérez ",
        email: " Ana.Perez@Example.com ",
      }),
      origin: ORIGIN,
      accounts: adminAccounts(),
    });

    expect(result.kind === "render" && result.status).toBe(201);
    const view = rendered(result);
    expect(view.state).toBe("created");
    if (view.state !== "created") return;
    expect(view.link.name).toBe("Ana Pérez");
    expect(view.link.url).toMatch(
      new RegExp(`^${ORIGIN}/crear-contrasena\\?token=[^&]+$`)
    );

    expect((await setPassword(view.link.url, "abcdefgh")).kind).toBe(
      "redirect"
    );
    const signedIn = await login("ana.perez@example.com", "abcdefgh");
    expect(signedIn.kind === "redirect" && signedIn.location).toBe("/operador");
  });

  it("builds the link on the current origin", async () => {
    const preview = "https://feat-d1-paleta-mendoza.example.workers.dev";
    const result = await newOperatorPage({
      request: post("/admin/operadores/nuevo", {
        name: "En la Preview",
        email: freshEmail(),
      }),
      origin: preview,
      accounts: adminAccounts(preview),
    });

    const view = rendered(result);
    expect(view.state === "created" && view.link.url).toMatch(
      new RegExp(`^${preview}/crear-contrasena\\?token=`)
    );
  });

  it("refuses an email that already has an account, in any letter case, and creates nothing", async () => {
    const { email } = await createOperator("Primera");
    const before = await adminAccounts().list();

    for (const taken of [email.toUpperCase(), ADMIN_EMAIL.toUpperCase()]) {
      const result = await newOperatorPage({
        request: post("/admin/operadores/nuevo", {
          name: "Segunda",
          email: taken,
        }),
        origin: ORIGIN,
        accounts: adminAccounts(),
      });
      expect(result).toEqual({
        kind: "render",
        status: 422,
        view: {
          state: "form",
          values: { name: "Segunda", email: taken },
          errors: [{ field: "email", message: OPERATOR_MESSAGES.emailTaken }],
          failure: undefined,
        },
      });
    }
    expect(await adminAccounts().list()).toEqual(before);
  });

  it("refuses an empty name or an invalid email next to its field, keeping what was typed", async () => {
    const before = (await adminAccounts().list()).length;

    const result = await newOperatorPage({
      request: post("/admin/operadores/nuevo", {
        name: "   ",
        email: "ana@sin-dominio",
      }),
      origin: ORIGIN,
      accounts: adminAccounts(),
    });

    expect(result).toEqual({
      kind: "render",
      status: 422,
      view: {
        state: "form",
        values: { name: "   ", email: "ana@sin-dominio" },
        errors: [
          { field: "name", message: OPERATOR_MESSAGES.nameRequired },
          { field: "email", message: OPERATOR_MESSAGES.emailInvalid },
        ],
      },
    });
    expect((await adminAccounts().list()).length).toBe(before);
  });

  it("leaves the operator unable to sign in with any password until they use the link", async () => {
    const { email } = await createOperator();

    for (const password of ["", "12345678", "caballo azul", email]) {
      const result = await login(email, password);
      expect(result.kind === "render" && result.view.error).toBe(
        AUTH_MESSAGES.wrongCredentials
      );
    }
  });

  it("shows an empty form on GET", async () => {
    const result = await newOperatorPage({
      request: get("/admin/operadores/nuevo"),
      origin: ORIGIN,
      accounts: adminAccounts(),
    });
    expect(rendered(result)).toEqual({
      state: "form",
      values: { name: "", email: "" },
      errors: [],
    });
  });
});

describe("the operator list", () => {
  it("lists every operator with name, email and state, active ones first, and never the admin", async () => {
    const zoe = await createOperator("Zoe Activa");
    const beto = await createOperator("Beto Desactivado");
    await adminAccounts().deactivate(beto.operator.id);

    const view = rendered(
      await operatorListPage({
        request: get("/admin/operadores"),
        accounts: adminAccounts(),
      })
    ) as Extract<OperatorListView, { operators: unknown }>;

    const ids = view.operators.map(operator => operator.id);
    expect(ids).not.toContain(adminId);
    expect(view.operators.map(o => o.email)).not.toContain(ADMIN_EMAIL);
    expect(view.operators).toContainEqual({
      id: zoe.operator.id,
      name: "Zoe Activa",
      email: zoe.email,
      active: true,
    });
    const firstInactive = view.operators.findIndex(o => !o.active);
    expect(view.operators.slice(firstInactive).every(o => !o.active)).toBe(
      true
    );
    expect(ids.indexOf(beto.operator.id)).toBeGreaterThanOrEqual(firstInactive);
  });
});

describe("regenerating the link", () => {
  it("asks for confirmation first, naming the operator", async () => {
    const { operator } = await createOperator("Carla Confirma");

    const view = rendered(
      await newLinkPage({
        request: get(`/admin/operadores/${operator.id}/enlace-nuevo`),
        id: operator.id,
        origin: ORIGIN,
        accounts: adminAccounts(),
      })
    );

    expect(view).toEqual({ state: "confirm", operator });
  });

  it("makes the old password fail at once, ends the operator's sessions, kills the previous link and issues one that works", async () => {
    const { operator, email, link: first } = await createOperator();
    const older = await adminAccounts().regenerateLink(operator.id);
    await setPassword(
      `${ORIGIN}/crear-contrasena?token=${older!.token}`,
      "vieja clave"
    );
    const session = (await signInCookie(email, "vieja clave"))!;
    expect(await isSignedIn(session)).toBe(true);
    const unused = (await adminAccounts().regenerateLink(operator.id))!;

    const result = await newLinkPage({
      request: post(`/admin/operadores/${operator.id}/enlace-nuevo`, {}),
      id: operator.id,
      origin: ORIGIN,
      accounts: adminAccounts(),
    });

    const view = rendered(result) as NewLinkView;
    expect(view.state).toBe("issued");
    if (view.state !== "issued") return;
    expect(view.link.url).toMatch(new RegExp(`^${ORIGIN}/crear-contrasena`));
    expect(await signInCookie(email, "vieja clave")).toBeUndefined();
    expect(await isSignedIn(session)).toBe(false);
    for (const token of [tokenOf(first), unused.token]) {
      const reused = await setPassword(
        `${ORIGIN}/crear-contrasena?token=${token}`,
        "otra clave"
      );
      expect(reused.kind === "render" && reused.view).toEqual({
        state: "invalid-link",
      });
    }
    expect((await setPassword(view.link.url, "nueva clave")).kind).toBe(
      "redirect"
    );
    expect(await signInCookie(email, "nueva clave")).toBeDefined();
  });

  it("fails closed: when replacing the password fails, the sessions and the earlier links are already gone", async () => {
    const { operator, email, link } = await createOperator();
    await setPassword(link, "clave vigente");
    const session = (await signInCookie(email, "clave vigente"))!;
    const pending = (await testAuth.make().issueSetPasswordToken(email))!;
    const service = testAuth.make();
    const order: string[] = [];
    const api = service.auth.api;
    const realRevoke = api.revokeUserSessions;
    vi.spyOn(api, "revokeUserSessions").mockImplementation(async input => {
      order.push("revokeUserSessions");
      return realRevoke(input);
    });
    vi.spyOn(api, "setUserPassword").mockImplementation(async () => {
      order.push("setUserPassword");
      throw new Error("setUserPassword failed");
    });

    await expect(
      operatorAccounts(
        service,
        new Headers({ Cookie: adminCookie })
      ).regenerateLink(operator.id)
    ).rejects.toThrow("setUserPassword failed");

    expect(order).toEqual(["revokeUserSessions", "setUserPassword"]);
    expect(await isSignedIn(session)).toBe(false);
    const reused = await setPassword(
      `${ORIGIN}/crear-contrasena?token=${pending}`,
      "otra clave"
    );
    expect(reused.kind === "render" && reused.view).toEqual({
      state: "invalid-link",
    });
    vi.restoreAllMocks();
  });

  it("is not offered for a deactivated operator", async () => {
    const { operator } = await createOperator();
    await adminAccounts().deactivate(operator.id);

    const result = await newLinkPage({
      request: post(`/admin/operadores/${operator.id}/enlace-nuevo`, {}),
      id: operator.id,
      origin: ORIGIN,
      accounts: adminAccounts(),
    });

    expect(result).toMatchObject({
      kind: "render",
      status: 409,
      view: { state: "inactive" },
    });
  });

  it("answers 404 for the admin or an unknown id", async () => {
    for (const id of [adminId, "no-existe"]) {
      const result = await newLinkPage({
        request: post(`/admin/operadores/${id}/enlace-nuevo`, {}),
        id,
        origin: ORIGIN,
        accounts: adminAccounts(),
      });
      expect(result).toEqual({ kind: "not-found" });
    }
    expect(await signInCookie(ADMIN_EMAIL, PASSWORD)).toBeDefined();
  });
});

describe("deactivating and reactivating", () => {
  it("ends the operator's sessions and refuses their sign-in with the deactivated message; reactivating lets them in with their password", async () => {
    const { operator, email, link } = await createOperator();
    await setPassword(link, "mi clave segura");
    const session = (await signInCookie(email, "mi clave segura"))!;

    const deactivated = await operatorListPage({
      request: post("/admin/operadores", {
        accion: LIST_ACTIONS.deactivate,
        id: operator.id,
      }),
      accounts: adminAccounts(),
    });

    expect(deactivated).toEqual({
      kind: "redirect",
      location: `/admin/operadores?desactivado=${operator.id}`,
    });
    expect(await isSignedIn(session)).toBe(false);
    const refused = await login(email, "mi clave segura");
    expect(refused.kind === "render" && refused.view.error).toBe(
      "Tu cuenta está desactivada. Hablá con el administrador."
    );
    const listed = rendered(
      await operatorListPage({
        request: get(`/admin/operadores?desactivado=${operator.id}`),
        accounts: adminAccounts(),
      })
    );
    expect("operators" in listed && listed.deactivatedId).toBe(operator.id);

    const reactivated = await operatorListPage({
      request: post("/admin/operadores", {
        accion: LIST_ACTIONS.reactivate,
        id: operator.id,
      }),
      accounts: adminAccounts(),
    });

    expect(reactivated).toEqual({
      kind: "redirect",
      location: `/admin/operadores?reactivado=${operator.id}`,
    });
    const back = await login(email, "mi clave segura");
    expect(back.kind === "redirect" && back.location).toBe("/operador");
  });

  it("cannot deactivate the admin from the panel", async () => {
    const result = await operatorListPage({
      request: post("/admin/operadores", {
        accion: LIST_ACTIONS.deactivate,
        id: adminId,
      }),
      accounts: adminAccounts(),
    });

    expect(result).toEqual({ kind: "not-found" });
    expect(await isSignedIn(adminCookie)).toBe(true);
  });

  it("kills a pending set-password link, which stays dead after reactivating", async () => {
    const { operator, email, link } = await createOperator();

    await adminAccounts().deactivate(operator.id);
    const whileDeactivated = await setPassword(link, "clave del intruso");
    await adminAccounts().reactivate(operator.id);
    const afterReactivate = await setPassword(link, "clave del intruso");

    for (const result of [whileDeactivated, afterReactivate]) {
      expect(result.kind === "render" && result.view).toEqual({
        state: "invalid-link",
      });
    }
    expect(await signInCookie(email, "clave del intruso")).toBeUndefined();
  });

  it("has no delete: any other action is refused and the operator stays", async () => {
    const { operator } = await createOperator();

    for (const accion of ["borrar", "eliminar", "delete", ""]) {
      const result = await operatorListPage({
        request: post("/admin/operadores", { accion, id: operator.id }),
        accounts: adminAccounts(),
      });
      expect(result.kind === "render" && result.status).toBe(400);
    }
    expect(await adminAccounts().get(operator.id)).toEqual(operator);
  });
});

describe("an operator's own session", () => {
  it("cannot list, create, ban, unban, change the password of or revoke users through Better Auth's API", async () => {
    const { operator: victim } = await createOperator();
    const { email, link } = await createOperator();
    await setPassword(link, "clave del operador");
    const cookie = (await signInCookie(email, "clave del operador"))!;
    const asOperator = accountsAs(cookie);

    // Refused by Better Auth's admin plugin itself (401 or 403), not by some
    // unrelated error.
    const refusal = async (call: () => Promise<unknown>) => {
      try {
        await call();
      } catch (error) {
        return (error as { statusCode?: number }).statusCode;
      }
      return "allowed";
    };
    const { api } = testAuth.make().auth;
    const headers = new Headers({ Cookie: cookie });
    const calls: Record<string, () => Promise<unknown>> = {
      list: () => asOperator.list(),
      get: () => asOperator.get(victim.id),
      create: () => asOperator.create({ name: "Intruso", email: freshEmail() }),
      deactivate: () => asOperator.deactivate(victim.id),
      reactivate: () => asOperator.reactivate(victim.id),
      regenerateLink: () => asOperator.regenerateLink(victim.id),
      ban: () => api.banUser({ body: { userId: victim.id }, headers }),
      setPassword: () =>
        api.setUserPassword({
          body: { userId: victim.id, newPassword: "tomada por otro" },
          headers,
        }),
      revokeSessions: () =>
        api.revokeUserSessions({ body: { userId: victim.id }, headers }),
      setRole: () =>
        api.setRole({ body: { userId: victim.id, role: "admin" }, headers }),
      remove: () => api.removeUser({ body: { userId: victim.id }, headers }),
    };
    for (const [name, call] of Object.entries(calls)) {
      expect([401, 403], name).toContain(await refusal(call));
    }

    expect(await adminAccounts().get(victim.id)).toEqual(victim);
  });
});
