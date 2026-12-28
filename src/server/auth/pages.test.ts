import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createAccountWithPassword,
  createTestAuth,
  ORIGIN,
  type TestAuth,
} from "../../tests/auth-d1";
import { createOrRecoverAdmin } from "./accounts";
import {
  AUTH_MESSAGES,
  safeReturnPath,
  setPasswordPage,
  signInPage,
  signInPathFor,
  signOut,
} from "./pages";
import { readSession } from "./session";

// The login pages' request handling, against Better Auth on a local D1.

let testAuth: TestAuth;
let counter = 0;
const freshEmail = () => `pagina${++counter}@example.com`;
const freshIp = () => `203.0.113.${++counter}`;
const logs: string[] = [];
const log = (message: string) => logs.push(message);

beforeAll(async () => {
  testAuth = await createTestAuth();
}, 60_000);

afterAll(async () => {
  await testAuth.dispose();
});

const post = (
  path: string,
  fields: Record<string, string>,
  headers: Record<string, string> = {}
) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers,
    body: new URLSearchParams(fields),
  });

const cookieHeader = (headers: Headers) =>
  headers
    .getSetCookie()
    .map(cookie => cookie.split(";")[0])
    .join("; ");

const sessionOf = (cookie: string) =>
  readSession(testAuth.make().auth, new Headers({ Cookie: cookie }));

const submitLogin = (fields: Record<string, string>, ip: string = freshIp()) =>
  signInPage({
    request: post("/ingresar", fields, { "cf-connecting-ip": ip }),
    service: testAuth.make(),
    log,
  });

describe("signInPage", () => {
  it("shows an empty form, with the success notice after a password was set", async () => {
    const plain = await signInPage({
      request: new Request(`${ORIGIN}/ingresar`),
      service: testAuth.make(),
    });
    const afterSet = await signInPage({
      request: new Request(`${ORIGIN}/ingresar?listo=1`),
      service: testAuth.make(),
    });

    expect(plain).toEqual({
      kind: "render",
      status: 200,
      view: { email: "", returnPath: "/admin", notice: undefined },
    });
    expect(afterSet.kind === "render" && afterSet.view.notice).toBe(
      "Listo. Ya podés ingresar con tu nueva contraseña."
    );
  });

  it("signs the admin in and lands on /admin with a session cookie", async () => {
    const email = freshEmail();
    await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });

    const result = await submitLogin({ email, password: "caballo azul" });

    expect(result.kind).toBe("redirect");
    if (result.kind !== "redirect") return;
    expect(result.location).toBe("/admin");
    const lookup = await sessionOf(cookieHeader(result.headers));
    expect(lookup.status === "signed-in" && lookup.user.email).toBe(email);
  });

  it("lands on the admin page first asked for", async () => {
    const email = freshEmail();
    await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });

    const result = await submitLogin({
      email,
      password: "caballo azul",
      volver: "/admin/clubes?creado=regatas",
    });

    expect(result.kind === "redirect" && result.location).toBe(
      "/admin/clubes?creado=regatas"
    );
  });

  it("answers a wrong password and an unknown email with the same message, keeping the email", async () => {
    const email = freshEmail();
    await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });

    const wrong = await submitLogin({ email, password: "caballo verde" });
    const unknown = await submitLogin({
      email: "nadie@example.com",
      password: "caballo azul",
    });

    expect(wrong).toEqual({
      kind: "render",
      status: 401,
      view: {
        email,
        returnPath: "/admin",
        error: "El correo o la contraseña no son correctos.",
      },
    });
    expect(unknown.kind === "render" && unknown.view.error).toBe(
      AUTH_MESSAGES.wrongCredentials
    );
  });

  it.each([
    ["no page was asked for", undefined],
    ["an admin-only page was asked for", "/admin/clubes"],
  ])(
    "signs an operator in and lands on /admin when %s",
    async (_case, volver) => {
      const email = freshEmail();
      await createAccountWithPassword(testAuth, {
        email,
        password: "caballo azul",
        role: "user",
      });

      const result = await submitLogin({
        email,
        password: "caballo azul",
        ...(volver ? { volver } : {}),
      });

      expect(result.kind === "redirect" && result.location).toBe("/admin");
      if (result.kind !== "redirect") return;
      const lookup = await sessionOf(cookieHeader(result.headers));
      expect(lookup.status === "signed-in" && lookup.user.email).toBe(email);
    }
  );

  it("tells a deactivated operator their account is deactivated, only after the right password", async () => {
    const email = freshEmail();
    const userId = await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
      role: "user",
    });
    const context = await testAuth.make().auth.$context;
    await context.internalAdapter.updateUser(userId, { banned: true });

    const right = await submitLogin({ email, password: "caballo azul" });
    const wrong = await submitLogin({ email, password: "caballo verde" });

    expect(right).toMatchObject({
      kind: "render",
      status: 403,
      view: {
        email,
        error: "Tu cuenta está desactivada. Hablá con el administrador.",
      },
    });
    expect(wrong.kind === "render" && wrong.view.error).toBe(
      AUTH_MESSAGES.wrongCredentials
    );
  });

  it("answers empty fields like a wrong password", async () => {
    const result = await submitLogin({ email: "", password: "" });

    expect(result.kind === "render" && result.view.error).toBe(
      AUTH_MESSAGES.wrongCredentials
    );
  });

  it("refuses the sixth attempt from one IP within a minute with the 'muchos intentos' message, while another IP signs in", async () => {
    const email = freshEmail();
    await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });
    const ip = freshIp();

    for (let attempt = 0; attempt < 5; attempt++) {
      const result = await submitLogin({ email, password: "mal" }, ip);
      expect(result.kind === "render" && result.status).toBe(401);
    }
    const sixth = await submitLogin({ email, password: "caballo azul" }, ip);
    const otherIp = await submitLogin({ email, password: "caballo azul" });

    expect(sixth).toMatchObject({
      kind: "render",
      status: 429,
      view: {
        error: "Hiciste muchos intentos. Esperá un minuto y probá de nuevo.",
      },
    });
    expect(otherIp.kind).toBe("redirect");
  });
});

describe("safeReturnPath", () => {
  it.each([
    ["/admin/clubes", "/admin/clubes"],
    ["/admin/jugadores?q=flores", "/admin/jugadores?q=flores"],
    ["/admin", "/admin"],
  ])("keeps the admin page %s", (value, expected) => {
    expect(safeReturnPath(value)).toBe(expected);
  });

  it.each([
    "https://otro.example.com/admin",
    "//otro.example.com/admin",
    "/\\otro.example.com/admin",
    "/torneos",
    "/api/admin/clubs",
    "admin",
    "",
    null,
  ])("sends %s to /admin instead", value => {
    expect(safeReturnPath(value)).toBe("/admin");
  });

  it("builds the login URL that comes back to an admin page", () => {
    expect(signInPathFor("/admin/clubes")).toBe(
      "/ingresar?volver=%2Fadmin%2Fclubes"
    );
    expect(signInPathFor("/admin")).toBe("/ingresar");
  });
});

describe("setPasswordPage", () => {
  const issue = async () => {
    const email = freshEmail();
    const { token } = await createOrRecoverAdmin(testAuth.make(), { email });
    return { email, token };
  };
  const open = (token: string) =>
    setPasswordPage({
      request: new Request(
        `${ORIGIN}/crear-contrasena?token=${encodeURIComponent(token)}`
      ),
      service: testAuth.make(),
      log,
    });
  const submit = (token: string, password: string) =>
    setPasswordPage({
      request: post("/crear-contrasena", { token, password }),
      service: testAuth.make(),
      log,
    });

  it("refuses a link whose account is deactivated, on GET and on POST, even if the link row survived", async () => {
    const { email, token } = await issue();
    const context = await testAuth.make().auth.$context;
    const found = await context.internalAdapter.findUserByEmail(email);
    await context.internalAdapter.updateUser(found!.user.id, { banned: true });

    const invalid = {
      kind: "render",
      status: 410,
      view: { state: "invalid-link" },
    };
    expect(await open(token)).toEqual(invalid);
    expect(await submit(token, "clave nueva")).toEqual(invalid);
  });

  it("shows the form for a usable link", async () => {
    const { token } = await issue();

    expect(await open(token)).toEqual({
      kind: "render",
      status: 200,
      view: { state: "form", token },
    });
  });

  it.each([
    ["an unknown link", "no-existe"],
    ["a link without a token", ""],
  ])("says %s no longer works", async (_case, token) => {
    expect(await open(token)).toEqual({
      kind: "render",
      status: 410,
      view: { state: "invalid-link" },
    });
  });

  it("refuses a password shorter than 8 characters and keeps the link usable", async () => {
    const { token } = await issue();

    const short = await submit(token, "1234567");

    expect(short).toEqual({
      kind: "render",
      status: 422,
      view: {
        state: "form",
        token,
        error: "La contraseña tiene que tener al menos 8 caracteres.",
      },
    });
    expect((await open(token)).kind === "render").toBe(true);
    expect(await open(token)).toMatchObject({ view: { state: "form" } });
  });

  it("accepts 8 characters with no digits or symbols, then goes to /ingresar, and the new password signs in", async () => {
    const { email, token } = await issue();

    const result = await submit(token, "abcdefgh");

    expect(result).toMatchObject({
      kind: "redirect",
      location: "/ingresar?listo=1",
    });
    expect((await submitLogin({ email, password: "abcdefgh" })).kind).toBe(
      "redirect"
    );
  });

  it("works once: a second use of the same link says it no longer works", async () => {
    const { token } = await issue();
    await submit(token, "primera clave");

    expect(await submit(token, "segunda clave")).toEqual({
      kind: "render",
      status: 410,
      view: { state: "invalid-link" },
    });
    expect(await open(token)).toMatchObject({
      view: { state: "invalid-link" },
    });
  });
});

describe("signOut", () => {
  it("ends the session: the old cookie no longer opens one, and it goes to /ingresar", async () => {
    const email = freshEmail();
    await createAccountWithPassword(testAuth, {
      email,
      password: "caballo azul",
    });
    const login = await submitLogin({ email, password: "caballo azul" });
    if (login.kind !== "redirect") throw new Error("login failed");
    const cookie = cookieHeader(login.headers);

    const result = await signOut({
      request: post("/cerrar-sesion", {}, { Cookie: cookie }),
      service: testAuth.make(),
      log,
    });

    expect(result).toMatchObject({ kind: "redirect", location: "/ingresar" });
    if (result.kind === "redirect") {
      // The browser is told to drop the cookie too.
      expect(result.headers.getSetCookie().join("\n")).toMatch(/Max-Age=0/i);
    }
    expect((await sessionOf(cookie)).status).toBe("anonymous");
  });

  it("goes to /ingresar without a session", async () => {
    const result = await signOut({
      request: post("/cerrar-sesion", {}),
      service: testAuth.make(),
      log,
    });

    expect(result).toMatchObject({ kind: "redirect", location: "/ingresar" });
  });

  it("only accepts POST", async () => {
    const result = await signOut({
      request: new Request(`${ORIGIN}/cerrar-sesion`),
      service: testAuth.make(),
    });

    expect(result).toEqual({ kind: "method-not-allowed" });
  });
});
