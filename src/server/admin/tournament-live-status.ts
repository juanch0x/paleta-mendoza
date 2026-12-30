import {
  hasLiveStatus,
  liveStatusSummary,
  noticeUpdatedAt,
  validateLiveStatus,
  type LiveStatusField,
  type LiveStatusFieldError,
} from "../../domain/live-status";
import type {
  TournamentAdminRecord,
  TournamentAdminRepository,
  TournamentLifecycle,
} from "../../data/repositories/types";
import {
  defaultLog,
  isPost,
  loadTournament,
  logFailure,
  permissionFor,
  readForm,
  tournamentNoticePath,
  tournamentPath,
  type Panel,
  type PageResult,
  type KindPageOptions,
  type TournamentFactsRecord,
  type TournamentRef,
} from "./tournaments";

// The delay and the notice of the tournament in progress (issue 27). The
// tournament screen shows one row with their state, a link to the "Demora
// y aviso" screen, `/admin/torneos/<slug>/demora`: the minutes, the notice
// and "Guardar", plus "Borrar aviso" while there is a notice. Both are
// plain forms that post to the same address (no JavaScript needed) and
// land back on the tournament screen with a fixed notice key: the typed
// text never travels in the URL. The admin and the assigned operators, only
// while the tournament is in progress (`edit-delay-and-notice`): an
// operator not assigned gets 403, the same as for an unknown slug; a draft
// or a finished tournament is refused with its reason (409). Each write is
// one statement guarded on `in_progress`. Issue 39: an evento's too, through
// the same handler over the evento's table, stored on the evento.

/** The "Demora y aviso" screen, where its forms also post. */
export const tournamentLiveStatusPath = (ref: TournamentRef) =>
  `${tournamentPath(ref)}/demora`;

/**
 * What the "Demora y aviso" screen reads and writes, for either kind: the
 * tournament and its two delay and notice writes.
 */
export type LiveStatusPageOptions = KindPageOptions & {
  tournaments: Pick<TournamentAdminRepository, "get"> &
    Pick<TournamentLifecycle, "updateLiveStatus" | "clearNotice">;
};

/** The posted fields. */
export const LIVE_STATUS_FIELDS = {
  delay: "demora",
  notice: "aviso",
  /** `borrar-aviso` on the "Borrar aviso" form; absent on "Guardar". */
  action: "accion",
} as const;

export const CLEAR_NOTICE_ACTION = "borrar-aviso";

/** The field ids, for the error summary's links. */
export const LIVE_STATUS_FIELD_IDS: Record<LiveStatusField, string> = {
  delay: "field-demora",
  notice: "field-aviso",
};

/** The tournament screen's "Demora y aviso" row. */
export type LiveStatusRow = { href: string; summary: string };

/**
 * The row for the panel user: only while they may set the delay and the
 * notice (the admin and the assigned operators, in progress). From the
 * tournament read already made: no read of its own.
 */
export function liveStatusRow(
  panel: Panel | undefined,
  tournament: TournamentFactsRecord &
    Pick<TournamentAdminRecord, "slug" | "delayMinutes" | "notice">
): LiveStatusRow | undefined {
  if (
    !permissionFor(panel, { type: "edit-delay-and-notice" }, tournament).allowed
  ) {
    return undefined;
  }
  return {
    href: tournamentLiveStatusPath(tournament),
    summary: liveStatusSummary(tournament),
  };
}

export type LiveStatusValuesTyped = { delay: string; notice: string };

/** What the "Demora y aviso" screen draws. */
export type LiveStatusView =
  | {
      tournamentName: string;
      values: LiveStatusValuesTyped;
      errors: LiveStatusFieldError[];
      /** Whether a notice is saved: "Borrar aviso" is shown only then. */
      hasNotice: boolean;
      failure?: "save" | "changed";
    }
  | { tournamentName: string; refused: string }
  | { failure: "load" };

export const LIVE_STATUS_FAILURES = {
  save: "No pudimos guardar. Lo que escribiste sigue en el formulario: revisá tu conexión y volvé a tocar «Guardar».",
  changed:
    "El torneo dejó de estar en juego mientras tanto. No se guardó nada: volvé al torneo para ver cómo quedó.",
} as const;

/** The values the form starts with: the saved ones. */
const savedValues = (
  tournament: TournamentAdminRecord
): LiveStatusValuesTyped => ({
  delay: tournament.delayMinutes ? String(tournament.delayMinutes) : "",
  notice: tournament.notice ?? "",
});

/**
 * `/admin/torneos/<slug>/demora`. GET draws the form with the saved delay
 * and notice. POST saves them (`demora`, `aviso`), or with
 * `accion=borrar-aviso` clears the notice and its time, keeping the delay;
 * then goes back to the tournament screen with a notice. An invalid form
 * is drawn again with what was typed and the error next to each field.
 */
export async function tournamentLiveStatusPage(
  options: LiveStatusPageOptions
): Promise<PageResult<LiveStatusView>> {
  const { panel, request, log = defaultLog } = options;
  // By role first: both panel roles may, so only a user without a panel
  // is refused here, before anything is read. Whether this one tournament
  // is theirs needs it read: `loadTournament` answers 403 to an operator
  // not assigned to it, the same as for an unknown slug.
  if (!permissionFor(panel, { type: "view-tournament-list" }).allowed) {
    return { kind: "forbidden" };
  }

  const loaded = await loadTournament(options, "delay and notice (loading)");
  if (!loaded.found) return loaded.answer;
  const tournament = loaded.found;
  const { slug, name: tournamentName } = tournament;

  const permission = permissionFor(
    panel,
    { type: "edit-delay-and-notice" },
    tournament
  );
  if (!permission.allowed) {
    if (permission.kind === "never") return { kind: "forbidden" };
    return {
      kind: "render",
      status: 409,
      view: { tournamentName, refused: permission.reason },
    };
  }

  const hasNotice = tournament.notice !== null && tournament.notice !== "";
  if (!isPost(request)) {
    return {
      kind: "render",
      status: 200,
      view: {
        tournamentName,
        values: savedValues(tournament),
        errors: [],
        hasNotice,
      },
    };
  }

  const field = await readForm(request);
  const audit = (what: string) =>
    log(`Tournaments admin: ${what} slug=${slug} user=${panel?.user.id ?? ""}`);

  if (field(LIVE_STATUS_FIELDS.action) === CLEAR_NOTICE_ACTION) {
    let outcome: "cleared" | "not-in-progress";
    try {
      outcome = await options.tournaments.clearNotice(slug);
    } catch (error) {
      logFailure(log, "notice (clearing)", error);
      return {
        kind: "render",
        status: 503,
        view: {
          tournamentName,
          values: savedValues(tournament),
          errors: [],
          hasNotice,
          failure: "save",
        },
      };
    }
    if (outcome === "not-in-progress") {
      return {
        kind: "render",
        status: 409,
        view: {
          tournamentName,
          values: savedValues(tournament),
          errors: [],
          hasNotice,
          failure: "changed",
        },
      };
    }
    audit("notice cleared");
    return {
      kind: "redirect",
      location: tournamentNoticePath(tournament, "notice-cleared"),
    };
  }

  const values: LiveStatusValuesTyped = {
    delay: field(LIVE_STATUS_FIELDS.delay),
    notice: field(LIVE_STATUS_FIELDS.notice),
  };
  const render = (
    status: number,
    errors: LiveStatusFieldError[],
    failure?: "save" | "changed"
  ): PageResult<LiveStatusView> => ({
    kind: "render",
    status,
    view: {
      tournamentName,
      values,
      errors,
      hasNotice,
      ...(failure && { failure }),
    },
  });

  const validation = validateLiveStatus(values);
  if (!validation.ok) return render(422, validation.errors);
  const { delayMinutes, notice } = validation.value;

  let outcome: "updated" | "not-in-progress";
  try {
    outcome = await options.tournaments.updateLiveStatus({
      slug,
      delayMinutes,
      notice,
      noticeUpdatedAt: noticeUpdatedAt(
        tournament,
        notice,
        options.now ?? new Date()
      ),
    });
  } catch (error) {
    logFailure(log, "delay and notice", error);
    return render(503, [], "save");
  }
  if (outcome === "not-in-progress") return render(409, [], "changed");
  audit("delay and notice saved");
  return {
    kind: "redirect",
    location: tournamentNoticePath(
      tournament,
      hasLiveStatus(validation.value)
        ? "live-status-saved"
        : "live-status-cleared"
    ),
  };
}
