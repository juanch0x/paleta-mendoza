import { normalizeEmail } from "../../db/email";
import type { AuthService } from "./create-auth";
import { ROLES } from "./roles";

// Account operations that Better Auth's HTTP API does not offer to a caller
// without an admin session: creating or recovering the admin from the admin
// script (scripts/auth-admin.ts). Issue 19 reuses `replacePassword` and
// `revokeSetPasswordLinks` when the admin regenerates an operator's link.
// Everything goes through Better Auth's API or its adapter (never raw SQL),
// so it ports to Postgres with the rest of the login.

/** 32 random bytes: a password nobody knows, never shown or logged. */
export function randomUnknownPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Sets a new random password at once (creating the credential account if the
 * user has none), so the old password stops working without waiting for a
 * link to be used.
 */
export async function replacePassword(
  service: AuthService,
  userId: string
): Promise<void> {
  const context = await service.auth.$context;
  const hash = await context.password.hash(randomUnknownPassword());
  const credential =
    await context.internalAdapter.findCredentialAccount(userId);
  if (credential) {
    await context.internalAdapter.updatePassword(userId, hash);
  } else {
    await context.internalAdapter.createAccount({
      userId,
      providerId: "credential",
      accountId: userId,
      password: hash,
    });
  }
}

/** Ends every session of the user. */
export async function revokeSessions(
  service: AuthService,
  userId: string
): Promise<void> {
  const context = await service.auth.$context;
  await context.internalAdapter.deleteUserSessions(userId);
}

/**
 * Deletes the user's unused set-password tokens, so only a link issued after
 * this works. Better Auth stores each as a verification row
 * `reset-password:<hashed token>` whose value is the user id
 * (./verification-identifier.ts keeps the prefix readable).
 */
export async function revokeSetPasswordLinks(
  service: AuthService,
  userId: string
): Promise<void> {
  const context = await service.auth.$context;
  await context.adapter.deleteMany({
    model: "verification",
    where: [
      {
        field: "identifier",
        operator: "starts_with",
        value: "reset-password:",
      },
      { field: "value", value: userId },
    ],
  });
}

export type AdminAccountResult = {
  /** `created`: a new account. `recovered`: the account existed. */
  status: "created" | "recovered";
  /** The one-time set-password token, for ./set-password-link.ts. */
  token: string;
};

/**
 * Creates the admin account, or recovers it if the email already has one,
 * and issues a set-password token (72 hours, one use).
 *
 * - Created: role `admin`, the given name (or the email), and a random
 *   unknown password, so the credential account exists for the link to
 *   reset.
 * - Recovered: the role is set to `admin`, the password is replaced by a
 *   random one, every session is ended and older links stop working.
 */
export async function createOrRecoverAdmin(
  service: AuthService,
  options: { email: string; name?: string }
): Promise<AdminAccountResult> {
  const email = normalizeEmail(options.email);
  if (!email) throw new Error("Not a valid email address.");
  const name = options.name?.trim() || email;

  const context = await service.auth.$context;
  const existing = await context.internalAdapter.findUserByEmail(email);

  let status: AdminAccountResult["status"];
  if (existing) {
    const userId = existing.user.id;
    await context.internalAdapter.updateUser(userId, { role: ROLES.admin });
    await replacePassword(service, userId);
    await revokeSessions(service, userId);
    await revokeSetPasswordLinks(service, userId);
    status = "recovered";
  } else {
    // A server call without headers: the admin plugin allows it without an
    // admin session (there is no admin yet).
    await service.auth.api.createUser({
      body: {
        email,
        name,
        password: randomUnknownPassword(),
        role: ROLES.admin,
      },
    });
    status = "created";
  }

  const token = await service.issueSetPasswordToken(email);
  if (!token) throw new Error("Could not issue a set-password link.");
  return { status, token };
}
