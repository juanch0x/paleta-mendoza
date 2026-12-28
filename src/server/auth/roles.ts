// Accounts and roles (docs/adr/0001-replace-sheets-with-d1.md): the admin
// plugin's default roles, mapped to what they mean here. This is the only
// place that knows the mapping.

export const ROLES = {
  /** The owner: the admin panel. */
  admin: "admin",
  /** A club operator (issue 19). The admin plugin's default role. */
  operator: "user",
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

/**
 * Whether a user's role opens the admin panel. The admin plugin stores roles
 * as a comma-separated string; anything unknown is not an admin.
 */
export function isAdminRole(role: string | null | undefined): boolean {
  return hasRole(role, ROLES.admin);
}

/**
 * Whether a user is a club operator: the operator role and not the admin's.
 * A user with no role, or an unknown one, is neither.
 */
export function isOperatorRole(role: string | null | undefined): boolean {
  return !isAdminRole(role) && hasRole(role, ROLES.operator);
}

function hasRole(role: string | null | undefined, wanted: Role): boolean {
  if (!role) return false;
  return role.split(",").some(part => part.trim() === wanted);
}
