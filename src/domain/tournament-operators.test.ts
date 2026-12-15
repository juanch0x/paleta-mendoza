import { describe, expect, it } from "vitest";

import {
  assignableOperators,
  assignedOperators,
  checkAssignment,
  UNKNOWN_OPERATOR_NAME,
} from "./tournament-operators";

const ACCOUNTS = [
  { id: "op-beto", name: "Beto Operador", active: true },
  { id: "op-ana", name: "Ana Operadora", active: true },
  { id: "op-caro", name: "Caro Desactivada", active: false },
];

describe("assignedOperators", () => {
  it("lists the assigned operators by name, deactivated ones included", () => {
    expect(assignedOperators(["op-caro", "op-beto"], ACCOUNTS)).toEqual([
      { id: "op-beto", name: "Beto Operador", active: true },
      { id: "op-caro", name: "Caro Desactivada", active: false },
    ]);
  });

  it("lists an id with no account under a plain name, so it can still be removed", () => {
    expect(assignedOperators(["borrado"], ACCOUNTS)).toEqual([
      { id: "borrado", name: UNKNOWN_OPERATOR_NAME, active: false },
    ]);
  });

  it("lists each operator once", () => {
    expect(assignedOperators(["op-ana", "op-ana"], ACCOUNTS)).toHaveLength(1);
  });
});

describe("assignableOperators", () => {
  it("offers only active operators not yet assigned, by name", () => {
    expect(
      assignableOperators([], ACCOUNTS).map(account => account.id)
    ).toEqual(["op-ana", "op-beto"]);
    expect(
      assignableOperators(["op-ana"], ACCOUNTS).map(account => account.id)
    ).toEqual(["op-beto"]);
  });

  it("offers nobody when every active operator is assigned", () => {
    expect(assignableOperators(["op-ana", "op-beto"], ACCOUNTS)).toEqual([]);
  });
});

describe("checkAssignment", () => {
  it.each([
    ["op-ana", [], "ok"],
    ["", [], "not-chosen"],
    ["op-ana", ["op-ana"], "already"],
    ["op-caro", [], "unavailable"],
    ["admin-1", [], "unavailable"],
  ] as const)("answers %j with %j assigned: %s", (id, assigned, answer) => {
    expect(checkAssignment(id, assigned, ACCOUNTS)).toBe(answer);
  });
});
