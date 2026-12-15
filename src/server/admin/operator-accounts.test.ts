import { describe, expect, it } from "vitest";

import type { AuthService } from "../auth/create-auth";
import { ROLES } from "../auth/roles";
import { OPERATOR_PAGE_SIZE, operatorAccounts } from "./operator-accounts";

type Query = { limit?: number; offset?: number; sortBy?: string };

/**
 * Better Auth's `listUsers` as 1.7.30 behaves: without a limit it returns
 * at most 100 users (`defaultFindManyLimit`).
 */
function fakeService(count: number) {
  const users = Array.from({ length: count }, (_, i) => ({
    id: `op-${String(i).padStart(4, "0")}`,
    name: `Operador ${i}`,
    email: `op${i}@example.com`,
    role: ROLES.operator,
    banned: false,
  }));
  const queries: Query[] = [];
  const service = {
    auth: {
      api: {
        async listUsers({ query }: { query: Query }) {
          queries.push(query);
          const offset = query.offset ?? 0;
          const limit = query.limit ?? 100;
          return { users: users.slice(offset, offset + limit), total: count };
        },
      },
    },
  } as unknown as AuthService;
  return { service, queries };
}

describe("operatorAccounts().list", () => {
  it("reads every operator past Better Auth's default cap of 100, page by page in a stable order", async () => {
    const { service, queries } = fakeService(250);

    const list = await operatorAccounts(service, new Headers()).list();

    expect(list).toHaveLength(250);
    expect(new Set(list.map(account => account.id)).size).toBe(250);
    expect(queries.map(q => [q.limit, q.offset, q.sortBy])).toEqual([
      [OPERATOR_PAGE_SIZE, 0, "id"],
      [OPERATOR_PAGE_SIZE, 100, "id"],
      [OPERATOR_PAGE_SIZE, 200, "id"],
    ]);
  });

  it("makes one call when the operators fit in a page", async () => {
    const { service, queries } = fakeService(3);

    await expect(
      operatorAccounts(service, new Headers()).list()
    ).resolves.toHaveLength(3);
    expect(queries).toHaveLength(1);
  });

  it("stops after a full last page with one more call that comes back empty", async () => {
    const { service, queries } = fakeService(100);

    await expect(
      operatorAccounts(service, new Headers()).list()
    ).resolves.toHaveLength(100);
    expect(queries).toHaveLength(2);
  });
});
