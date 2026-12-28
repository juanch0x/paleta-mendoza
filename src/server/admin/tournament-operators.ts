import {
  assignableOperators,
  assignedOperators,
  checkAssignment,
  type AssignedOperator,
  type OperatorAccountSummary,
} from "../../domain/tournament-operators";
import type {
  TournamentAdminRecord,
  TournamentAdminRepository,
} from "../../data/repositories/types";
import {
  defaultLog,
  errorKind,
  isPost,
  loadTournament,
  permissionFor,
  readForm,
  tournamentPath,
  type PageResult,
  type TournamentPageOptions,
  type TournamentRef,
} from "./tournaments";

// The operators of a tournament (issue 26; spec, "Assignment"). The admin
// assigns and removes them on the tournament's own operators screen,
// `/admin/torneos/<slug>/operadores` (the configuration screen only links
// there, with the count): the assigned ones by name, each with "Quitar",
// and "Asignar otro" with a select of the active operators not yet
// assigned. Both are plain forms that post to the same address (no
// JavaScript) and land back on that screen with a notice. Each write is
// one guarded statement (the tournament not finished; the primary key
// refuses a second row). An operator never sees the screen and gets 403.
//
// The accounts come from the operators' directory (Better Auth, by id
// only), read only for the admin's screen and an assignment.
//
// The same screen and handler serve an evento (issue 38),
// `/admin/eventos/<slug>/operadores`: its route reads the evento as a
// tournament record of kind "evento" (./evento-route.ts), whose `kind`
// keeps every link and redirect in the Eventos section.

/**
 * What the operators handler needs, for either kind: the tournament read,
 * assigned and unassigned; the accounts. A federation route passes its
 * {@link TournamentPageOptions}.
 */
export type OperatorsPageOptions = Pick<
  TournamentPageOptions,
  "panel" | "request" | "slug" | "operators" | "log"
> & {
  tournaments: Pick<
    TournamentAdminRepository,
    "get" | "assignOperator" | "removeOperator"
  >;
};

/** The operators screen, where the assignment forms also post. */
export const tournamentOperatorsPath = (ref: TournamentRef) =>
  `${tournamentPath(ref)}/operadores`;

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

/**
 * The operators screen's query key for each notice. Keyed by notice, so a
 * new notice does not compile without its key.
 */
const NOTICE_KEYS: Record<OperatorNotice, string> = {
  "operator-assigned": "operador-asignado",
  "operator-removed": "operador-quitado",
  "operator-already": "operador-ya-asignado",
  "operator-not-chosen": "operador-sin-elegir",
  "operator-unavailable": "operador-no-disponible",
  "operator-gone": "operador-inexistente",
  "operators-changed": "operadores-cambiaron",
  "operators-failed": "operadores-error",
};

/** The operators screen with a notice, after a write. */
export function operatorsNoticePath(
  ref: TournamentRef,
  notice: OperatorNotice
): string {
  return `${tournamentOperatorsPath(ref)}?${NOTICE_KEYS[notice]}=1`;
}

/** The notice an operators screen URL asks for, if any. */
function noticeOf(query: URLSearchParams): OperatorNotice | undefined {
  return (Object.keys(NOTICE_KEYS) as OperatorNotice[]).find(notice =>
    query.has(NOTICE_KEYS[notice])
  );
}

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
  "No pudimos cargar los operadores. Volvé a abrir esta pantalla para intentar de nuevo.";

/**
 * The lists of the operators screen. `failure`: the accounts could not be
 * read (the screen says so and offers no form).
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
  options: OperatorsPageOptions,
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

/** What the operators screen draws. */
export type OperatorsScreenView =
  | {
      tournamentName: string;
      operators: OperatorsBlock;
      /** The confirmation after an assignment or a removal. */
      notice?: OperatorNotice;
    }
  | { failure: "load" };

/** The lists, once the handler checked the user may assign operators. */
async function operatorsBlock(
  options: OperatorsPageOptions,
  tournament: TournamentAdminRecord
): Promise<OperatorsBlock> {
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
    action: tournamentOperatorsPath(tournament),
  };
}

/**
 * `/admin/torneos/<slug>/operadores`. GET draws the operators screen: who
 * is assigned, who may still be, and the notice of the last write. POST
 * assigns (`accion=asignar`) or removes (`accion=quitar`) the operator
 * `operador`, then goes back to the screen with a notice. Admin only: an
 * operator gets 403 before anything is read. Assigning one already
 * assigned, or removing one who is not, writes nothing. A finished
 * tournament goes back to the tournament screen, whose lock notice says
 * why.
 */
export async function tournamentOperatorsPage(
  options: OperatorsPageOptions
): Promise<PageResult<OperatorsScreenView>> {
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
      ? operatorsNoticePath(tournament, notice)
      : tournamentOperatorsPath(tournament),
  });

  const permission = permissionFor(
    panel,
    { type: "assign-operators" },
    tournament
  );
  if (!permission.allowed) {
    // A finished tournament: the tournament screen's lock notice says why.
    return permission.kind === "never"
      ? { kind: "forbidden" }
      : { kind: "redirect", location: tournamentPath(tournament) };
  }
  if (!isPost(request)) {
    const operators = await operatorsBlock(options, tournament);
    return {
      kind: "render",
      status: 200,
      view: {
        tournamentName: tournament.name,
        operators,
        notice: noticeOf(new URL(request.url).searchParams),
      },
    };
  }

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
