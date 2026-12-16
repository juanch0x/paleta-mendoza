import {
  assignableOperators,
  assignedOperators,
  checkAssignment,
  type AssignedOperator,
  type OperatorAccountSummary,
} from "../../domain/tournament-operators";
import type { TournamentAdminRecord } from "../../data/repositories/types";
import {
  defaultLog,
  errorKind,
  isPost,
  loadTournament,
  permissionFor,
  readForm,
  tournamentNoticePath,
  tournamentPath,
  type PageResult,
  type TournamentPageOptions,
} from "./tournaments";

// The operators of a tournament (issue 26; spec, "Assignment"). The admin
// assigns and removes them in "Acciones del torneo" on the tournament
// screen: the assigned ones by name, each with "Quitar", and "Asignar
// operador" with a select of the active operators not yet assigned. Both
// are plain forms that post to `/admin/torneos/<slug>/operadores` (no
// JavaScript) and land back on the screen with a notice. Each write is one
// guarded statement (the tournament not finished; the primary key refuses
// a second row). An operator never sees this block and gets 403 here.
//
// The accounts come from the operators' directory (Better Auth, by id
// only), read only for the admin's screen and an assignment.

/** Where the assignment forms post. */
export const tournamentOperatorsPath = (slug: string) =>
  `${tournamentPath(slug)}/operadores`;

/** The posted fields of the assignment forms. */
export const OPERATOR_FIELDS = {
  /** `asignar` or `quitar`. */
  action: "accion",
  /** The operator's user id. */
  operator: "operador",
} as const;

export const OPERATOR_ACTIONS = {
  assign: "asignar",
  remove: "quitar",
} as const;

/** What an assignment post tells the screen. */
export type OperatorNotice =
  | "operator-assigned"
  | "operator-removed"
  | "operator-already"
  | "operator-not-chosen"
  | "operator-unavailable"
  | "operator-gone"
  | "operators-changed"
  | "operators-failed";

/** How the screen shows each notice: its tone and its title. */
export const OPERATOR_NOTICES: Record<
  OperatorNotice,
  { tone: "success" | "warning" | "danger"; title: string }
> = {
  "operator-assigned": { tone: "success", title: "Se asignó el operador" },
  "operator-removed": { tone: "success", title: "Se quitó el operador" },
  "operator-already": {
    tone: "warning",
    title: "Ese operador ya estaba asignado. No se cambió nada.",
  },
  "operator-not-chosen": {
    tone: "warning",
    title: "Elegí un operador de la lista para asignarlo.",
  },
  "operator-unavailable": {
    tone: "warning",
    title: "Ese operador no está activo. No se asignó.",
  },
  "operator-gone": {
    tone: "warning",
    title: "Esa cuenta ya no existe. No se asignó.",
  },
  "operators-changed": {
    tone: "warning",
    title:
      "El torneo cambió mientras tanto. No se guardó nada: revisá cómo quedó.",
  },
  "operators-failed": {
    tone: "danger",
    title:
      "No pudimos guardar el cambio de operadores. Revisá tu conexión y volvé a intentar.",
  },
};

export const OPERATORS_FAILURE =
  "No pudimos cargar los operadores. Volvé a abrir el torneo para intentar de nuevo.";

/**
 * The operators part of "Acciones del torneo". `failure`: the accounts
 * could not be read (the rest of the screen still works).
 */
export type OperatorsBlock =
  | { failure: "load" }
  | {
      assigned: AssignedOperator[];
      /** The select's options: active operators not yet assigned. */
      choices: { value: string; label: string }[];
      /** Where both forms post. */
      action: string;
    };

/** The accounts, or `undefined` when they cannot be read. */
async function readAccounts(
  options: TournamentPageOptions,
  slug: string,
  step: string
): Promise<OperatorAccountSummary[] | undefined> {
  try {
    const directory = await options.operators?.();
    return directory ? await directory.list() : undefined;
  } catch (error) {
    (options.log ?? defaultLog)(
      `Tournaments admin: operators (${step}) of ${slug} failed (${errorKind(error)}).`
    );
    return undefined;
  }
}

/**
 * The block for the panel user, or `undefined` when they may not assign
 * operators to this tournament: an operator (never), or a finished
 * tournament (its lock notice already says nothing can change).
 */
export async function operatorsBlock(
  options: TournamentPageOptions,
  tournament: TournamentAdminRecord
): Promise<OperatorsBlock | undefined> {
  const permission = permissionFor(
    options.panel,
    { type: "assign-operators" },
    tournament
  );
  if (!permission.allowed) return undefined;

  const accounts = await readAccounts(
    options,
    tournament.slug,
    "reading accounts"
  );
  if (!accounts) return { failure: "load" };
  return {
    assigned: assignedOperators(tournament.operatorIds, accounts),
    choices: assignableOperators(tournament.operatorIds, accounts).map(
      account => ({ value: account.id, label: account.name })
    ),
    action: tournamentOperatorsPath(tournament.slug),
  };
}

/**
 * `POST /admin/torneos/<slug>/operadores`: assigns (`accion=asignar`) or
 * removes (`accion=quitar`) the operator `operador`, then goes back to the
 * screen with a notice. Admin only: an operator gets 403 before anything
 * is read. Assigning one already assigned, or removing one who is not,
 * writes nothing. A GET only goes back to the screen.
 */
export async function tournamentOperatorsPage(
  options: TournamentPageOptions
): Promise<PageResult<{ failure: "load" }>> {
  const { panel, request, log = defaultLog } = options;
  const role = permissionFor(panel, { type: "assign-operators" });
  if (!role.allowed && role.kind === "never") return { kind: "forbidden" };

  const loaded = await loadTournament(options, "operators (loading)");
  if (!loaded.found) return loaded.answer;
  const tournament = loaded.found;
  const { slug } = tournament;
  const back = (notice?: OperatorNotice): PageResult<never> => ({
    kind: "redirect",
    location: notice
      ? tournamentNoticePath(slug, notice)
      : tournamentPath(slug),
  });

  const permission = permissionFor(
    panel,
    { type: "assign-operators" },
    tournament
  );
  if (!permission.allowed) {
    // A finished tournament: its screen's lock notice says why.
    return permission.kind === "never" ? { kind: "forbidden" } : back();
  }
  if (!isPost(request)) return back();

  const field = await readForm(request);
  const userId = field(OPERATOR_FIELDS.operator).trim();
  const audit = (what: string) =>
    log(
      `Tournaments admin: operator ${what} slug=${slug} operator=${userId} user=${panel?.user.id ?? ""}`
    );

  /**
   * After a write that changed nothing: whether the tournament, read again,
   * already is as asked (`assigned`: the operator is in it, or not) and
   * still open. Fails to "no", which says the tournament changed.
   */
  const settled = async (assigned: boolean): Promise<boolean> => {
    try {
      const now = await options.tournaments.get(slug);
      return (
        now !== undefined &&
        now.status !== "finished" &&
        now.operatorIds.includes(userId) === assigned
      );
    } catch (error) {
      log(
        `Tournaments admin: operators (re-reading) of ${slug} failed (${errorKind(error)}).`
      );
      return false;
    }
  };

  switch (field(OPERATOR_FIELDS.action)) {
    case OPERATOR_ACTIONS.remove: {
      // Already gone (a second tab, a retry): nothing to write.
      if (!tournament.operatorIds.includes(userId)) {
        return back("operator-removed");
      }
      let outcome: "removed" | "not-removed";
      try {
        outcome = await options.tournaments.removeOperator({ slug, userId });
      } catch (error) {
        log(
          `Tournaments admin: operator removal of ${slug} failed (${errorKind(error)}).`
        );
        return back("operators-failed");
      }
      if (outcome === "not-removed") {
        // A double tap or a second tab removed them first: that is done.
        return back(
          (await settled(false)) ? "operator-removed" : "operators-changed"
        );
      }
      audit("removed");
      return back("operator-removed");
    }
    case OPERATOR_ACTIONS.assign: {
      const accounts = await readAccounts(
        options,
        slug,
        "checking the operator"
      );
      if (!accounts) return back("operators-failed");
      const check = checkAssignment(userId, tournament.operatorIds, accounts);
      if (check === "not-chosen") return back("operator-not-chosen");
      if (check === "already") return back("operator-already");
      if (check === "unavailable") return back("operator-unavailable");

      let outcome: "assigned" | "not-assigned" | "unknown-operator";
      try {
        outcome = await options.tournaments.assignOperator({ slug, userId });
      } catch (error) {
        log(
          `Tournaments admin: operator assignment of ${slug} failed (${errorKind(error)}).`
        );
        return back("operators-failed");
      }
      if (outcome === "unknown-operator") {
        log(
          `Tournaments admin: operator assignment of ${slug} failed (unknown-operator).`
        );
        return back("operator-gone");
      }
      if (outcome === "not-assigned") {
        // A double tap or a second tab assigned them first.
        return back(
          (await settled(true)) ? "operator-already" : "operators-changed"
        );
      }
      audit("assigned");
      return back("operator-assigned");
    }
    default:
      return back();
  }
}
