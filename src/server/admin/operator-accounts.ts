import { normalizeEmail } from "../../db/email";
import {
  randomUnknownPassword,
  revokeSetPasswordLinks,
} from "../auth/accounts";
import type { AuthService } from "../auth/create-auth";
import { isOperatorRole, ROLES } from "../auth/roles";

// Club operators' accounts (issue 19), managed by the admin from the panel.
// Every action goes through Better Auth's server API (`auth.api.*`) with the
// admin's own request headers, so the admin plugin checks the admin role on
// every call, on top of the middleware. The one exception is deleting a
// user's pending set-password links (`revokeSetPasswordLinks`), for which
// Better Auth has no API; it goes through Better Auth's adapter, never SQL.
//
// There is no delete: operators are only deactivated (`banUser`), so the
// authorship of what they loaded (phase 4a) survives.

export type OperatorAccount = {
  id: string;
  name: string;
  email: string;
  /** `false` once the admin deactivated the operator. */
  active: boolean;
};

export type CreateOperatorResult =
  | { status: "created"; operator: OperatorAccount; token: string | undefined }
  | { status: "duplicate" }
  | { status: "invalid-email" };

type ApiUser = {
  id: string;
  name: string;
  email: string;
  role?: string | null;
  banned?: boolean | null;
};

/** The code of a refused Better Auth call (an `APIError`), if any. */
export function authErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("body" in error)) {
    return undefined;
  }
  const body = (error as { body?: { code?: unknown } }).body;
  return typeof body?.code === "string" ? body.code : undefined;
}

const toOperator = (user: ApiUser): OperatorAccount => ({
  id: user.id,
  name: user.name,
  email: user.email,
  active: !user.banned,
});

/** Users per `listUsers` call; Better Auth's own default cap is 100. */
export const OPERATOR_PAGE_SIZE = 100;
/** A bound on the pages read, so a misbehaving API cannot loop forever. */
const OPERATOR_PAGES_MAX = 50;

/** Active operators first, then by name. */
function byStateThenName(a: OperatorAccount, b: OperatorAccount): number {
  if (a.active !== b.active) return a.active ? -1 : 1;
  return a.name.localeCompare(b.name, "es", { sensitivity: "base" });
}

/**
 * The operator accounts, as the admin signed in with `headers` may manage
 * them. Any call made with a session that is not the admin's is refused by
 * Better Auth (it throws).
 */
export function operatorAccounts(service: AuthService, headers: Headers) {
  const { api } = service.auth;

  /** The operator `id`, or `undefined` for an unknown id or a non-operator. */
  async function get(id: string): Promise<OperatorAccount | undefined> {
    let user: ApiUser;
    try {
      user = (await api.getUser({ query: { id }, headers })) as ApiUser;
    } catch (error) {
      if (authErrorCode(error) === "USER_NOT_FOUND") return undefined;
      throw error;
    }
    return isOperatorRole(user.role) ? toOperator(user) : undefined;
  }

  /** A new one-time set-password token for `email`, the newest one only. */
  async function issueLink(userId: string, email: string) {
    await revokeSetPasswordLinks(service, userId);
    return service.issueSetPasswordToken(email);
  }

  return {
    get,

    /**
     * Every operator (never the admin), active ones first. Read page by
     * page: without a limit Better Auth 1.7.30 returns at most 100 users
     * (`defaultFindManyLimit`), and an operator past that cap would look
     * like no account at all ("no disponible" when assigning).
     */
    async list(): Promise<OperatorAccount[]> {
      const users: ApiUser[] = [];
      for (let page = 0; page < OPERATOR_PAGES_MAX; page++) {
        const { users: found } = await api.listUsers({
          query: {
            filterField: "role",
            filterOperator: "eq",
            filterValue: ROLES.operator,
            // A unique column, so pages never overlap or skip a user.
            sortBy: "id",
            sortDirection: "asc",
            limit: OPERATOR_PAGE_SIZE,
            offset: page * OPERATOR_PAGE_SIZE,
          },
          headers,
        });
        users.push(...(found as ApiUser[]));
        if (found.length < OPERATOR_PAGE_SIZE) break;
      }
      return users
        .filter(user => isOperatorRole(user.role))
        .map(toOperator)
        .sort(byStateThenName);
    },

    /**
     * Creates the operator with a random password nobody knows (so the
     * account has a credential to reset, and nobody can sign in until the
     * link is used), then issues their set-password link. `token` is
     * `undefined` if the account was created but the link could not be
     * issued; the admin can regenerate it.
     */
    async create(input: {
      name: string;
      email: string;
    }): Promise<CreateOperatorResult> {
      const email = normalizeEmail(input.email);
      if (!email) return { status: "invalid-email" };

      let user: ApiUser;
      try {
        const created = await api.createUser({
          body: {
            name: input.name,
            email,
            password: randomUnknownPassword(),
            role: ROLES.operator,
          },
          headers,
        });
        user = created.user as ApiUser;
      } catch (error) {
        const code = authErrorCode(error);
        if (
          code === "USER_ALREADY_EXISTS" ||
          code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"
        ) {
          return { status: "duplicate" };
        }
        if (code === "INVALID_EMAIL") return { status: "invalid-email" };
        throw error;
      }

      let token: string | undefined;
      try {
        token = await issueLink(user.id, user.email);
      } catch {
        token = undefined;
      }
      return { status: "created", operator: toOperator(user), token };
    },

    /**
     * For an operator who never used their link, lost it or forgot their
     * password: all their sessions end, earlier links stop working, a new
     * random password replaces theirs at once (the old one stops working),
     * and a new link is issued. In that order, so a step that fails leaves
     * the operator with less access, never more: the sessions and old links
     * are gone before anything else is tried. `undefined` when `id` is not
     * an active operator.
     */
    async regenerateLink(
      id: string
    ): Promise<{ operator: OperatorAccount; token: string } | undefined> {
      const operator = await get(id);
      if (!operator?.active) return undefined;
      await api.revokeUserSessions({ body: { userId: id }, headers });
      await revokeSetPasswordLinks(service, id);
      await api.setUserPassword({
        body: { userId: id, newPassword: randomUnknownPassword() },
        headers,
      });
      const token = await service.issueSetPasswordToken(operator.email);
      if (!token) throw new Error("Could not issue a set-password link.");
      return { operator, token };
    },

    /**
     * Deactivates the operator: their unused set-password links stop
     * working, then a ban with no reason shown and no expiry, which also
     * ends all their sessions. Without the first step, a pending link could
     * still set a password while the account is deactivated. `false` when
     * `id` is not an operator.
     */
    async deactivate(id: string): Promise<boolean> {
      if (!(await get(id))) return false;
      await revokeSetPasswordLinks(service, id);
      await api.banUser({ body: { userId: id }, headers });
      return true;
    },

    /**
     * Lets the operator sign in again with their old password. No link is
     * issued. `false` when `id` is not an operator.
     */
    async reactivate(id: string): Promise<boolean> {
      if (!(await get(id))) return false;
      await api.unbanUser({ body: { userId: id }, headers });
      return true;
    },
  };
}

export type OperatorAccounts = ReturnType<typeof operatorAccounts>;
