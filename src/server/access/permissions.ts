import { isAdminRole, isOperatorRole } from "../auth/roles";

// What each role may do in the admin panel (spec, "Decisions for the live
// federation tournament": "One panel" and "Button rule"). One pure function,
// `can`, answers every question; the middleware, the pages and the endpoints
// all call it, and the menu is built from it. Hiding a button is never the
// check: a handler calls `can` again before it writes.
//
// Issue 20 knows only the panel sections. Issues 21 to 26 add their actions
// (and the context they need) here.

/** The roles that may use the panel. Anyone else has no panel at all. */
export type PanelRole = "admin" | "operator";

/**
 * The panel's sections. `home` is `/admin` itself, open to both roles; the
 * menu on it is built by role.
 */
export type PanelSection =
  | "home"
  | "tournaments"
  | "clubs"
  | "players"
  | "operators";

/** Something a user wants to do in the panel. */
export type PanelAction = { type: "open-section"; section: PanelSection };

/**
 * What a decision may need to know beyond the user and the action. Empty for
 * the sections; tournament actions (issues 21 to 26) will fill it, for
 * example with the tournament's status, whether the user is assigned to it,
 * or whether a match already has a result.
 */
export type PermissionContext = Record<string, never>;

/**
 * The answer. When not allowed, `reason` is the plain Spanish text shown next
 * to a disabled button or in a refusal, and `kind` says how a screen shows the
 * action (the button rule, `buttonState`): `never` when the role can never do
 * it (not rendered), `not-now` when the role could but it does not apply right
 * now (rendered disabled, with the reason next to it).
 */
export type Permission =
  | { allowed: true }
  | { allowed: false; kind: "never" | "not-now"; reason: string };

/** A signed-in user as the permission check sees them. */
export type PanelUser = { role: string | null };

export const PERMISSION_REASONS = {
  adminOnly: "Solo el administrador puede usar esta sección.",
  noPanel: "Tu cuenta no puede usar el panel de administración.",
} as const;

const ALLOWED: Permission = { allowed: true };

const never = (reason: string): Permission => ({
  allowed: false,
  kind: "never",
  reason,
});

/** Who may open each section. */
const SECTION_ROLES: Record<PanelSection, readonly PanelRole[]> = {
  home: ["admin", "operator"],
  tournaments: ["admin", "operator"],
  clubs: ["admin"],
  players: ["admin"],
  operators: ["admin"],
};

/**
 * The panel role of a user's stored role (../auth/roles.ts), or `undefined`
 * for a role with no panel.
 */
export function panelRole(
  role: string | null | undefined
): PanelRole | undefined {
  if (isAdminRole(role)) return "admin";
  if (isOperatorRole(role)) return "operator";
  return undefined;
}

/** Whether `user` may do `action`, and why not when they may not. */
export function can(
  user: PanelUser,
  action: PanelAction,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the shape for the tournament actions of issues 21 to 26
  _context: PermissionContext = {}
): Permission {
  const role = panelRole(user.role);
  if (!role) return never(PERMISSION_REASONS.noPanel);

  switch (action.type) {
    case "open-section":
      return SECTION_ROLES[action.section].includes(role)
        ? ALLOWED
        : never(PERMISSION_REASONS.adminOnly);
    default:
      return assertNever(action.type);
  }
}

/** Fails to compile when a `PanelAction` type has no case in `can`. */
function assertNever(value: never): never {
  throw new Error(`Unknown panel action: ${String(value)}`);
}

/**
 * The button rule: how a screen renders an action. `hidden`: the role can
 * never do it, so it is not rendered. `disabled`: it does not apply now, so it
 * is rendered disabled with `reason` next to it. `enabled`: it can be used
 * (and the handler still calls `can` again).
 */
export type ButtonState =
  | { state: "hidden" }
  | { state: "disabled"; reason: string }
  | { state: "enabled" };

export function buttonState(permission: Permission): ButtonState {
  if (permission.allowed) return { state: "enabled" };
  if (permission.kind === "never") return { state: "hidden" };
  return { state: "disabled", reason: permission.reason };
}
