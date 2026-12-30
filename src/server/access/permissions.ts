import type { TournamentStatus } from "../../domain/tournament-admin";
import { forKind, type TournamentKind } from "../../domain/tournament-kind";
import { isAdminRole, isOperatorRole } from "../auth/roles";

// What each role may do in the admin panel (spec, "Decisions for the live
// federation tournament": "One panel" and "Button rule"). One pure function,
// `can`, answers every question; the middleware, the pages and the endpoints
// all call it, and the menu is built from it. Hiding a button is never the
// check: a handler calls `can` again before it writes.
//
// Issue 20 added the panel sections, issue 21 the tournament actions,
// issues 22 to 25 theirs. Issue 26 opens a tournament to the operators
// assigned to it (spec, "Operator scope by status"): in `draft` its pairs,
// matches and results; in `in_progress` the same without pair edits; never
// a `finished` one, and never the admin's own actions (create, name and
// club, scoring, the lifecycle, assigning operators). An operator who is
// not assigned, or whose tournament finished, is refused with `never`, so
// every handler answers 403 and draws nothing of it.

/** The roles that may use the panel. Anyone else has no panel at all. */
export type PanelRole = "admin" | "operator";

/**
 * The panel's sections. `home` is `/admin` itself and `more` is `/admin/mas`
 * ("Más": the other sections and the account), both open to both roles; the
 * menu is built by role.
 */
export type PanelSection =
  | "home"
  | "tournaments"
  | "clubs"
  | "players"
  | "operators"
  | "eventos"
  | "more";

export type { TournamentStatus };

/**
 * Something a user wants to do in the panel. The tournament actions:
 * `view-tournament-list` opens the Torneos list (each role sees its own:
 * every tournament, or the operator's assigned ones in draft or in
 * progress), and `view-tournament` one tournament's screen and pages;
 * `create-tournament` creates a draft; `edit-tournament-details` changes a
 * tournament's name and club, and `edit-tournament-scoring` its scoring;
 * `assign-operators` assigns and removes its operators (issue 26);
 * `edit-delay-and-notice` sets the delay and the notice of a tournament in
 * progress (issue 27 builds its screen). `add-pair` and `edit-pair` create
 * and edit a tournament's pairs (issue 22). `add-match`, `edit-match` and
 * `delete-match` create, edit and delete a tournament's matches (issue
 * 23); `delete-match` also needs `context.match`. `enter-result` loads,
 * and corrects a match's result, `clear-result` clears it (issue 24; a
 * finished tournament keeps its results, issue 30). `start-tournament`,
 * `finish-tournament` and `return-tournament-to-draft` move a tournament
 * through its lifecycle (issue 25); starting also needs `context.fixture`.
 * Every action on one tournament needs `context.tournament`.
 */
export type PanelAction = SectionAction | TournamentAction;

/** Opening a panel section: needs only the role. */
export type SectionAction = { type: "open-section"; section: PanelSection };

/** A tournament action: needs the user's id too ({@link ActingUser}). */
export type TournamentAction =
  | { type: "view-tournament-list" }
  | { type: "view-tournament" }
  | { type: "create-tournament" }
  | { type: "edit-tournament-details" }
  | { type: "edit-tournament-scoring" }
  | { type: "assign-operators" }
  | { type: "edit-delay-and-notice" }
  | { type: "add-pair" }
  | { type: "edit-pair" }
  | { type: "add-match" }
  | { type: "edit-match" }
  | { type: "delete-match" }
  | { type: "enter-result" }
  | { type: "clear-result" }
  | { type: "edit-evento-categories" }
  | { type: "edit-evento-listing" }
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
  /**
   * The user ids of the operators assigned to it (`tournament_operators`),
   * compared with the acting user's own id, never with a value from the
   * request.
   */
  operatorIds: readonly string[];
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
 * action on one tournament, its status, whether it has results and who is
 * assigned to it; for an action on one match, whether it has a result; to
 * start a tournament, its pair and match counts.
 */
export type PermissionContext = {
  /**
   * The kind of tournament acted on (issue 36): the same rules for both,
   * with "evento" for "torneo" in an evento's reasons. Federation when
   * left out.
   */
  kind?: TournamentKind;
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
 * (`user.id`), which the assignment check compares with the tournament's
 * `operatorIds`. A tournament action without an id is refused, also at run
 * time.
 */
export type ActingUser = PanelUser & { id: string };

export const PERMISSION_REASONS = {
  adminOnly: "Solo el administrador puede usar esta sección.",
  noPanel: "Tu cuenta no puede usar el panel de administración.",
  unknownUser: "No pudimos saber quién sos. Volvé a ingresar.",
  tournamentAdminOnly: "Solo el administrador puede hacer esto.",
  notAssigned: "Este torneo no está asignado a vos.",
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
  pairsInProgress: "Las parejas no se cambian con el torneo en juego",
  finishedSettings:
    "Este torneo terminó: el nombre, el club, la puntuación y los operadores ya no se cambian.",
  finishedCorrections:
    "Podés corregir parejas, partidos y resultados. Antes de guardar, cada cambio se revisa de nuevo: si deja un partido sin resultado o una categoría sin final, no se guarda.",
  finishedNoNewMatch:
    "En un torneo terminado no se agregan partidos: un partido nuevo no tiene resultado.",
  finishedKeepsResult:
    "En un torneo terminado el resultado no se borra. Si está mal, cargá el correcto y guardalo.",
  categoriesNotDraft:
    "Las categorías se cambian solo mientras el torneo está en borrador.",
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
  // Both roles since issue 38: an operator's Eventos list holds only the
  // eventos assigned to them, and each evento route checks its own action.
  eventos: ["admin", "operator"],
  // Where anyone signs out on a phone; its rows are built by role.
  more: ["admin", "operator"],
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
  const permission = decide(user, action, context);
  // The same rule for an evento, in its own words.
  if (permission.allowed || !context.kind) return permission;
  return { ...permission, reason: reasonFor(permission.reason, context.kind) };
}

/**
 * The evento lock for an operator: final, as an evento is never corrected
 * by an operator. The torneo's keeps its wording.
 */
export const EVENTO_FINISHED_REASON =
  "Este evento terminó. Ya no se puede editar.";

/** A reason in the kind's words. */
function reasonFor(reason: string, kind: TournamentKind): string {
  if (kind === "evento" && reason === PERMISSION_REASONS.finished) {
    return EVENTO_FINISHED_REASON;
  }
  return forKind(reason, kind);
}

function decide(
  user: PanelUser & { id?: unknown },
  action: PanelAction,
  context: PermissionContext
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
  const userId = user.id;
  const scope = () => inScope(role, userId, context.tournament);

  switch (action.type) {
    // Both roles: what the list holds depends on the role.
    case "view-tournament-list":
      return ALLOWED;
    case "view-tournament":
      return scope();
    // The admin's own actions, whatever the tournament.
    case "create-tournament":
      return tournamentAdminOnly(role);
    // Never once finished, not even as a correction (issue 30): a new
    // scoring would wipe the results.
    case "edit-tournament-details":
    case "assign-operators":
      return firstRefusal([
        () => tournamentAdminOnly(role),
        () => notFinished(context.tournament, "finishedSettings"),
      ]);
    // Whether /eventos lists an evento (issue 44): the admin's, in any
    // status, a finished evento included (owner, 2026-12-22). It changes
    // no result, so the finished lock does not hold it.
    case "edit-evento-listing":
      return firstRefusal([
        () => tournamentAdminOnly(role),
        () =>
          context.tournament
            ? ALLOWED
            : notNow(PERMISSION_REASONS.unknownTournament),
      ]);
    // An evento's categories (issue 36): their set, names, order and
    // scoring are settled before it starts.
    case "edit-evento-categories":
      return firstRefusal([
        () => tournamentAdminOnly(role),
        () => notFinished(context.tournament, "finishedSettings"),
        () => inStatus(context.tournament, "draft", "categoriesNotDraft"),
      ]);
    case "edit-tournament-scoring":
      return firstRefusal([
        () => tournamentAdminOnly(role),
        () => notFinished(context.tournament, "finishedSettings"),
        () => scoringChangeable(context.tournament),
      ]);
    // The pairs: the admin in any status, a finished tournament included
    // (issue 30: a correction), an assigned operator only in draft.
    case "add-pair":
    case "edit-pair":
      return firstRefusal([
        scope,
        () => correctable(role, context.tournament, context.kind),
        () => pairsEditable(role, context.tournament),
      ]);
    // The matches (issue 23) and their results (issue 24), in draft and in
    // progress, for the admin and the assigned operators; the admin also
    // corrects a finished tournament's (issue 30).
    case "edit-match":
    case "enter-result":
      return firstRefusal([
        scope,
        () => correctable(role, context.tournament, context.kind),
      ]);
    // A finished tournament takes no new match: it would have no result.
    case "add-match":
      return firstRefusal([
        scope,
        () => correctable(role, context.tournament, context.kind),
        () => notFinished(context.tournament, "finishedNoNewMatch"),
      ]);
    // A finished tournament keeps every result: clearing one would fail
    // the finish checks.
    case "clear-result":
      return firstRefusal([
        scope,
        () => correctable(role, context.tournament, context.kind),
        () => notFinished(context.tournament, "finishedKeepsResult"),
      ]);
    // A match with a result is never deleted, by anyone, in any status.
    case "delete-match":
      return firstRefusal([
        scope,
        () => correctable(role, context.tournament, context.kind),
        () => withoutResult(context.match),
      ]);
    // The delay and the notice (issue 27): only while in progress.
    case "edit-delay-and-notice":
      return firstRefusal([
        scope,
        () => notFinished(context.tournament),
        () => inStatus(context.tournament, "in_progress", "notInProgress"),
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

/** The admin's own tournament actions: never an operator's. */
function tournamentAdminOnly(role: PanelRole): Permission {
  return role === "admin"
    ? ALLOWED
    : never(PERMISSION_REASONS.tournamentAdminOnly);
}

/** The lifecycle: only the admin, never an operator (issue 25). */
function adminOnly(role: PanelRole): Permission {
  return role === "admin"
    ? ALLOWED
    : never(PERMISSION_REASONS.lifecycleAdminOnly);
}

/**
 * Whether the tournament is the user's to work on: the admin's always; an
 * operator's only while they are assigned to it and it is not finished.
 * Outside that scope the operator can never act on it (`never`: a 403, and
 * nothing of it is drawn).
 */
function inScope(
  role: PanelRole,
  userId: string,
  tournament: TournamentFacts | undefined
): Permission {
  if (role === "admin") return ALLOWED;
  // Fail closed, and as a 403: an operator's scope cannot be known without
  // the facts, and a "not now" (409) would tell them the tournament exists.
  if (!tournament) return never(PERMISSION_REASONS.unknownTournament);
  if (!tournament.operatorIds.includes(userId)) {
    return never(PERMISSION_REASONS.notAssigned);
  }
  if (tournament.status === "finished") {
    return never(PERMISSION_REASONS.finished);
  }
  return ALLOWED;
}

/**
 * An operator edits pairs only in a draft; the admin also in progress, as
 * an exception (spec, "Operator scope by status").
 */
function pairsEditable(
  role: PanelRole,
  tournament: TournamentFacts | undefined
): Permission {
  if (role === "admin") return ALLOWED;
  if (!tournament) return notNow(PERMISSION_REASONS.unknownTournament);
  return tournament.status === "draft"
    ? ALLOWED
    : notNow(PERMISSION_REASONS.pairsInProgress);
}

/**
 * Whether a pair write by this role must still find the tournament in
 * draft when it lands (the store's guard): a tournament started between
 * an operator's check and their write does not take the edit.
 */
export function pairWritesNeedDraft(role: PanelRole): boolean {
  return role !== "admin";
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
 * a finished tournament. On the pairs, matches and results screens, the
 * admin's `role` lifts it: they correct a finished tournament of either
 * kind (issue 30, and issue 39 for eventos), and see {@link finishedNote}
 * instead. Without a role (the name, club, scoring, categories and
 * operators), it holds for everyone.
 */
export function tournamentLock(
  tournament: Pick<TournamentFacts, "status">,
  kind: TournamentKind,
  role?: PanelRole
): string | undefined {
  if (tournament.status !== "finished") return undefined;
  return role === "admin"
    ? undefined
    : reasonFor(PERMISSION_REASONS.finished, kind);
}

/**
 * The note at the top of a finished tournament's screens for the admin,
 * who may correct it (issue 30; issue 39 for an evento): it is finished,
 * and every change is checked again. `undefined` for anyone else, or
 * before it finishes.
 */
export function finishedNote(
  tournament: Pick<TournamentFacts, "status">,
  kind: TournamentKind,
  role: PanelRole | undefined
): string | undefined {
  return tournament.status === "finished" && role === "admin"
    ? forKind(PERMISSION_REASONS.finishedCorrections, kind)
    : undefined;
}

/**
 * What the admin corrects in a finished tournament (issue 30): its pairs,
 * matches and results. Anyone else is held by the lock; an operator never
 * gets this far (`inScope` refuses a finished tournament first).
 */
function correctable(
  role: PanelRole,
  tournament: TournamentFacts | undefined,
  kind: TournamentKind | undefined
): Permission {
  // Fail closed: an action on a tournament without its facts is refused.
  if (!tournament) return notNow(PERMISSION_REASONS.unknownTournament);
  const lock = tournamentLock(tournament, kind ?? "federation", role);
  return lock ? notNow(lock) : ALLOWED;
}

/**
 * No edit applies to a tournament with a lock (`tournamentLock`), with
 * `reason` instead of the lock's own when given.
 */
function notFinished(
  tournament: TournamentFacts | undefined,
  reason?: keyof typeof PERMISSION_REASONS
): Permission {
  // Fail closed: an action on a tournament without its facts is refused.
  if (!tournament) return notNow(PERMISSION_REASONS.unknownTournament);
  // Without a role the lock holds for either kind; `can` puts its reason in
  // the kind's words.
  const lock = tournamentLock(tournament, "federation");
  if (!lock) return ALLOWED;
  return notNow(reason ? PERMISSION_REASONS[reason] : lock);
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
