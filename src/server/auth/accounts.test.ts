import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  authRequest,
  cookiesFrom,
  createTestAuth,
  type TestAuth,
} from "../../tests/auth-d1";
import { createOrRecoverAdmin } from "./accounts";
import { readSession } from "./session";

// The function behind `pnpm auth:admin` (scripts/auth-admin.ts), over a local
// D1 with every migration applied.

let testAuth: TestAuth;

beforeAll(async () => {
  testAuth = await createTestAuth();
}, 60_000);

afterAll(async () => {
  await testAuth.dispose();
});

let ipCounter = 0;
const signIn = (email: string, password: string) =>
  testAuth
    .make()
    .auth.handler(
      authRequest(
        "/sign-in/email",
        { email, password },
        { ip: `192.0.2.${++ipCounter}` }
      )
    );

const setPassword = (token: string, newPassword: string) =>
  testAuth.make().auth.api.resetPassword({ body: { token, newPassword } });

const findUser = async (email: string) => {
  const context = await testAuth.make().auth.$context;
  const found = await context.internalAdapter.findUserByEmail(email);
  // The admin plugin adds `role`; the core user type does not know it.
  return found?.user as
    | ((typeof found & {})["user"] & { role?: string | null })
    | undefined;
};

describe("createOrRecoverAdmin", () => {
  it("creates the admin with an unknown password, and the link sets one that signs in", async () => {
    const email = "duena@example.com";

    const result = await createOrRecoverAdmin(testAuth.make(), {
      email: "  Duena@Example.com ",
      name: "Dueña",
    });

    expect(result.status).toBe("created");
    const user = await findUser(email);
    expect(user).toMatchObject({ email, name: "Dueña", role: "admin" });
    // Nobody knows the password yet.
    expect((await signIn(email, "caballo azul")).status).toBe(401);

    await setPassword(result.token, "caballo azul");
    expect((await signIn(email, "caballo azul")).status).toBe(200);
  });

  it("names the account after the email when no name is given", async () => {
    await createOrRecoverAdmin(testAuth.make(), {
      email: "sin-nombre@example.com",
    });

    expect(await findUser("sin-nombre@example.com")).toMatchObject({
      name: "sin-nombre@example.com",
    });
  });

  it("run again for the same email: replaces the password, ends old sessions, and only the new link works", async () => {
    const email = "recupero@example.com";
    const first = await createOrRecoverAdmin(testAuth.make(), { email });
    await setPassword(first.token, "clave vieja");
    const unusedOld = await testAuth.make().issueSetPasswordToken(email);
    const cookie = cookiesFrom(await signIn(email, "clave vieja"));
    const session = () =>
      readSession(testAuth.make().auth, new Headers({ Cookie: cookie }));
    expect((await session()).status).toBe("signed-in");

    const again = await createOrRecoverAdmin(testAuth.make(), { email });

    expect(again.status).toBe("recovered");
    // The old password stops working at once, before the link is used.
    expect((await signIn(email, "clave vieja")).status).toBe(401);
    // The old sessions are over.
    expect((await session()).status).toBe("anonymous");
    // A link issued before no longer works...
    await expect(setPassword(unusedOld!, "otra clave")).rejects.toMatchObject({
      body: { code: "INVALID_TOKEN" },
    });
    // ...and the new one does.
    await setPassword(again.token, "clave nueva");
    expect((await signIn(email, "clave nueva")).status).toBe(200);
    // Still one account.
    const count = await testAuth.db
      .prepare("SELECT count(*) AS n FROM user WHERE email = ?")
      .bind(email)
      .first<{ n: number }>();
    expect(count?.n).toBe(1);
  });

  it("makes an existing account the admin", async () => {
    const email = "operador@example.com";
    await createOrRecoverAdmin(testAuth.make(), { email });
    const context = await testAuth.make().auth.$context;
    const user = await findUser(email);
    await context.internalAdapter.updateUser(user!.id, { role: "user" });

    await createOrRecoverAdmin(testAuth.make(), { email });

    expect((await findUser(email))?.role).toBe("admin");
  });

  it("refuses something that is not an email", async () => {
    await expect(
      createOrRecoverAdmin(testAuth.make(), { email: "duena" })
    ).rejects.toThrow("Not a valid email address.");
  });
});
