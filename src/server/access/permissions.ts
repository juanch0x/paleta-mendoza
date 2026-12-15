import type { TournamentStatus } from "../../domain/tournament-admin";
import { isAdminRole, isOperatorRole } from "../auth/roles";

// What each role may do in the admin panel (spec, "Decisions for the live
// federation tournament": "One panel" and "Button rule"). One pure function,
// `can`, answers every question; the middleware, the pages and the endpoints
// all call it, and the menu is built from it. Hiding a button is never the
// check: a handler calls `can` again before it writes.
//
// Issue 20 added the panel sections, issue 21 the tournament actions (admin
// only until issue 26 opens them to the operators assigned to a tournament).
// Issues 22 to 26 add their actions (and the context they need) here. The
// lifecycle actions of issue 25 (start, finish, back to draft) are the
// admin's alone, in every phase: issue 26 must not open them to operators.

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

export type { TournamentStatus };

/**
 * Something a user wants to do in the panel. The tournament actions:
 * `view-tournaments` opens the Torneos list and a tournament's screen;
 * `create-tournament` creates a draft; `edit-tournament-details` changes a
 * tournament's name and club, and `edit-tournament-scoring` its scoring.
 * `add-pair` and `edit-pair` create and edit a tournament's pairs (issue
 * 22). `add-match`, `edit-match` and `delete-match` create, edit and delete
 * a tournament's matches (issue 23); `delete-match` also needs
 * `context.match`. `enter-result` loads, corrects and clears a match's
 * result (issue 24). `start-tournament`, `finish-tournament` and
 * `return-tournament-to-draft` move a tournament through its lifecycle
 * (issue 25); starting also needs `context.fixture`. Every action on one
 * tournament needs `context.tournament`.
 */
export type PanelAction = SectionAction | TournamentAction;

/** Opening a panel section: needs only the role. */
export type SectionAction = { type: "open-section"; section: PanelSection };

/** A tournament action: needs the user's id too ({@link ActingUser}). */
export type TournamentAction =
  | { type: "view-tournaments" }
  | { type: "create-tournament" }
  | { type: "edit-tournament-details" }
  | { type: "edit-tournament-scoring" }
  | { type: "add-pair" }
  | { type: "edit-pair" }
  | { type: "add-match" }
  | { type: "edit-match" }
  | { type: "delete-match" }
  | { type: "enter-result" }
  | LifecycleAction;

/** The status changes of a tournament (issue 25): admin only, always. */
export type LifecycleAction =
  | { type: "start-tournament" }
  | { type: "finish-tournament" }
  | { type: "return-tournament-to-draft" };

/** What an action on one tournament needs to know about it. */
export type TournamentFacts = {
  status: TournamentStatus;
  /** Whether any of its matches has a result (`matches.sets` is set). */
  hasResults: boolean;
};

/** What an action on one match needs to know about it. */
export type MatchFacts = {
  /** Whether the match has a result (`matches.sets` is set). */
  hasResult: boolean;
};

/** What starting a tournament needs to know: how many pairs and matches. */
export type FixtureFacts = { pairs: number; matches: number };

/**
 * What a decision may need to know beyond the user and the action: for an
 * action on one tournament, its status and whether it has results; for an
 * action on one match, whether it has a result; to start a tournament, its
 * pair and match counts. Issue 26 adds who is assigned to the tournament,
 * compared with the user's `id`.
 */
export type PermissionContext = {
  tournament?: TournamentFacts;
  match?: MatchFacts;
  fixture?: FixtureFacts;
};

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

/**
 * A user as a section check sees them: only their stored role. The landing
 * page after signing in knows nothing more.
 */
export type PanelUser = { role: string | null };

/**
 * A signed-in user acting on tournaments: their role and their id
 * (`user.id`), which the assignment check of issue 26 compares. A tournament
 * action without an id is refused, also at run time.
 */
export type ActingUser = PanelUser & { id: string };

export const PERMISSION_REASONS = {
  adminOnly: "Solo el administrador puede usar esta sección.",
  noPanel: "Tu cuenta no puede usar el panel de administración.",
  unknownUser: "No pudimos saber quién sos. Volvé a ingresar.",
  tournamentsAdminOnly: "Por ahora, solo el administrador maneja los torneos.",
  unknownTournament: "No pudimos leer el estado del torneo.",
  finished: "Este torneo terminó. Por ahora no se puede editar.",
  scoringNotDraft:
    "La puntuación solo se cambia mientras el torneo está en borrador.",
  lifecycleAdminOnly:
    "Solo el administrador empieza, termina o pasa a borrador un torneo.",
  startNotDraft: "Solo se puede empezar un torneo que está en borrador.",
  notInProgress: "El torneo no está en juego.",
  unknownFixture: "No pudimos contar las parejas y los partidos del torneo.",
  noPairs: "Falta cargar parejas",
  noMatches: "Falta cargar partidos",
  unknownMatch: "No pudimos leer el estado del partido.",
  matchHasResult: "Ya tiene resultado: un partido con resultado no se borra.",
} as const;

const ALLOWED: Permission = { allowed: true };

const never = (reason: string): Permission => ({
  allowed: false,
  kind: "never",
  reason,
});

const notNow = (reason: string): Permission => ({
  allowed: false,
  kind: "not-now",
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

/**
 * Whether `user` may do `action`, and why not when they may not. A section
 * needs only the role; a tournament action needs an {@link ActingUser}.
 */
export function can(user: PanelUser, action: SectionAction): Permission;
export function can(
  user: ActingUser,
  action: PanelAction,
  context?: PermissionContext
): Permission;
export function can(
  user: PanelUser & { id?: unknown },
  action: PanelAction,
  context: PermissionContext = {}
): Permission {
  const role = panelRole(user.role);
  if (!role) return never(PERMISSION_REASONS.noPanel);
  if (action.type === "open-section") {
    return SECTION_ROLES[action.section].includes(role)
      ? ALLOWED
      : never(PERMISSION_REASONS.adminOnly);
  }
  // Fail closed: who is acting must be known for a tournament action.
  if (typeof user.id !== "string" || user.id === "") {
    return never(PERMISSION_REASONS.unknownUser);
  }

  switch (action.type) {
    case "view-tournaments":
    case "create-tournament":
      return manageTournaments(role);
    // Name and club, and the pairs: the admin in any status but finished
    // (issue 30). The operator rules for pairs (only in draft, only their
    // tournaments) come with issue 26.
    // The matches too, in draft and in progress (issue 23), and their
    // results (issue 24); the operator rules come with issue 26.
    case "edit-tournament-details":
    case "add-pair":
    case "edit-pair":
    case "add-match":
    case "edit-match":
    case "enter-result":
      return firstRefusal([
        () => manageTournaments(role),
        () => notFinished(context.tournament),
      ]);
    case "edit-tournament-scoring":
      return firstRefusal([
        () => manageTournaments(role),
        () => notFinished(context.tournament),
        () => scoringChangeable(context.tournament),
      ]);
    // A match with a result is never deleted, by anyone, in any status.
    case "delete-match":
      return firstRefusal([
        () => manageTournaments(role),
        () => notFinished(context.tournament),
        () => withoutResult(context.match),
      ]);
    // The lifecycle (issue 25). Nothing ever leaves `finished` in phase 4:
    // the finished lock refuses every transition first.
    case "start-tournament":
      return firstRefusal([
        () => adminOnly(role),
        () => notFinished(context.tournament),
        () => inStatus(context.tournament, "draft", "startNotDraft"),
        () => fixtureReady(context.fixture),
      ]);
    case "finish-tournament":
    case "return-tournament-to-draft":
      return firstRefusal([
        () => adminOnly(role),
        () => notFinished(context.tournament),
        () => inStatus(context.tournament, "in_progress", "notInProgress"),
      ]);
    default:
      return assertNever(action);
  }
}

/** Until issue 26, only the admin manages tournaments. */
function manageTournaments(role: PanelRole): Permission {
  return role === "admin"
    ? ALLOWED
    : never(PERMISSION_REASONS.tournamentsAdminOnly);
}

/** Only the admin, whatever issue 26 opens to operators. */
function adminOnly(role: PanelRole): Permission {
  return role === "admin"
    ? ALLOWED
    : never(PERMISSION_REASONS.lifecycleAdminOnly);
}

/** The transition applies only from `status`. */
function inStatus(
  tournament: TournamentFacts | undefined,
  status: TournamentStatus,
  reason: keyof typeof PERMISSION_REASONS
): Permission {
  if (!tournament) return notNow(PERMISSION_REASONS.unknownTournament);
  return tournament.status === status
    ? ALLOWED
    : notNow(PERMISSION_REASONS[reason]);
}

/** A tournament starts with at least one pair and one match. */
function fixtureReady(fixture: FixtureFacts | undefined): Permission {
  if (!fixture) return notNow(PERMISSION_REASONS.unknownFixture);
  if (fixture.pairs < 1) return notNow(PERMISSION_REASONS.noPairs);
  if (fixture.matches < 1) return notNow(PERMISSION_REASONS.noMatches);
  return ALLOWED;
}

/**
 * A limit on the whole tournament, which no edit gets past, with its
 * reason; `undefined` when there is none. A screen shows it once, at the
 * top, instead of one disabled button per row (the button rule). Today only
 * a finished tournament (issue 30 adds editing it).
 */
export function tournamentLock(
  tournament: TournamentFacts
): string | undefined {
  return tournament.status === "finished"
    ? PERMISSION_REASONS.finished
    : undefined;
}

/** No edit applies to a tournament with a lock (`tournamentLock`). */
function notFinished(tournament: TournamentFacts | undefined): Permission {
  // Fail closed: an action on a tournament without its facts is refused.
  if (!tournament) return notNow(PERMISSION_REASONS.unknownTournament);
  const lock = tournamentLock(tournament);
  return lock ? notNow(lock) : ALLOWED;
}

/**
 * The scoring changes only in `draft`. With results it still may: the
 * change deletes them, behind a warning the admin confirms (issue 25,
 * which replaced the issue 21 rule of "only without results").
 */
function scoringChangeable(
  tournament: TournamentFacts | undefined
): Permission {
  if (!tournament) return notNow(PERMISSION_REASONS.unknownTournament);
  if (tournament.status !== "draft")
    return notNow(PERMISSION_REASONS.scoringNotDraft);
  return ALLOWED;
}

/** A match is deleted only while it has no result. */
function withoutResult(match: MatchFacts | undefined): Permission {
  if (!match) return notNow(PERMISSION_REASONS.unknownMatch);
  return match.hasResult ? notNow(PERMISSION_REASONS.matchHasResult) : ALLOWED;
}

/** The first refusal among the checks, run in order; allowed if none. */
function firstRefusal(checks: readonly (() => Permission)[]): Permission {
  for (const check of checks) {
    const permission = check();
    if (!permission.allowed) return permission;
  }
  return ALLOWED;
}

/** Fails to compile when a `PanelAction` type has no case in `can`. */
function assertNever(action: never): never {
  throw new Error(
    `Unknown panel action: ${String((action as { type?: unknown }).type)}`
  );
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
