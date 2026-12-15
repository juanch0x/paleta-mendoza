// The operators of a tournament (issue 26; spec, "Assignment"): who is
// assigned, who the admin may still assign, and whether a posted choice may
// be assigned. Pure: the assigned ids come from `tournament_operators`, the
// accounts from the operators' directory (Better Auth, by id only).

/** An operator account as the assignment needs it. */
export type OperatorAccountSummary = {
  id: string;
  name: string;
  /** `false` once the admin deactivated the operator. */
  active: boolean;
};

/** An operator assigned to a tournament, as its screen lists them. */
export type AssignedOperator = OperatorAccountSummary;

/** What the screen calls an assigned id with no account behind it. */
export const UNKNOWN_OPERATOR_NAME = "Cuenta desconocida";

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, "es", { sensitivity: "base" });

/**
 * The assigned operators, by name. A deactivated one stays listed (the row
 * stays for history; they cannot sign in anyway), and an id with no
 * account is listed under {@link UNKNOWN_OPERATOR_NAME}, so the admin can
 * still remove it.
 */
export function assignedOperators(
  operatorIds: readonly string[],
  accounts: readonly OperatorAccountSummary[]
): AssignedOperator[] {
  return [...new Set(operatorIds)]
    .map(
      id =>
        accounts.find(account => account.id === id) ?? {
          id,
          name: UNKNOWN_OPERATOR_NAME,
          active: false,
        }
    )
    .sort(byName);
}

/** The operators the admin may still assign: active and not assigned. */
export function assignableOperators(
  operatorIds: readonly string[],
  accounts: readonly OperatorAccountSummary[]
): OperatorAccountSummary[] {
  return accounts
    .filter(account => account.active && !operatorIds.includes(account.id))
    .sort(byName);
}

/**
 * Whether the posted operator may be assigned: `ok`, `not-chosen` (no
 * choice), `already` (assigned: nothing to do, never a second row) or
 * `unavailable` (not an operator, or deactivated).
 */
export function checkAssignment(
  userId: string,
  operatorIds: readonly string[],
  accounts: readonly OperatorAccountSummary[]
): "ok" | "not-chosen" | "already" | "unavailable" {
  if (userId === "") return "not-chosen";
  if (operatorIds.includes(userId)) return "already";
  const account = accounts.find(candidate => candidate.id === userId);
  return account?.active ? "ok" : "unavailable";
}
