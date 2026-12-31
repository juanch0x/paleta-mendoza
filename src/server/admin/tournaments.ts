import {
  sortForAdmin,
  TOURNAMENT_STATUS_LABELS,
} from "../../domain/tournament-admin";
import {
  DEFAULT_SCORING,
  scoringSummary,
  scoringFormValues,
} from "../../domain/tournament-scoring";
import {
  TOURNAMENT_MESSAGES,
  validateNewTournament,
  validateTournamentDetails,
  type TournamentFieldError,
} from "../../domain/tournament-validation";
import type {
  Category,
  Club,
  ClubRepository,
  MatchAdminRepository,
  PairAdminRepository,
  TournamentAdminRecord,
  TournamentAdminRepository,
  TournamentListEntry,
} from "../../data/repositories/types";
import type { TournamentKind } from "../../domain/tournament-kind";
import {
  can,
  type FixtureFacts,
  type MatchFacts,
  type PanelAction,
  type PanelRole,
  type Permission,
  finishedNote,
  PERMISSION_REASONS,
  tournamentLock,
} from "../access/permissions";
import type { SignedInUser } from "../auth/session";
import type { EditableRowModel } from "./editable-row";
import { settingsRows } from "./settings-rows";
import {
  readScoring,
  RESULTS_CONFIRM_FIELDS,
  resultsWarning,
  submitScoring,
  targetFieldName,
} from "./scoring-change";
import {
  categoriesSummary,
  editPairPage,
  newPairPage,
  tournamentCategoryPage,
  type CategorySummaryRow,
} from "./tournament-pairs";
import {
  deleteMatchPage,
  editMatchPage,
  matchesPage,
  matchesSummary,
  newMatchPage,
  type MatchesSummaryRow,
} from "./tournament-matches";
import { matchResultPage } from "./match-result";
import {
  finishTournamentPage,
  forwardAction,
  returnToDraftPage,
  startTournamentPage,
  type LifecycleButton,
} from "./tournament-lifecycle";
import {
  tournamentOperatorsPage,
  tournamentOperatorsPath,
} from "./tournament-operators";
import {
  tournamentSettingsPage,
  tournamentSettingsPath,
} from "./tournament-settings";
import type { OperatorAccountSummary } from "../../domain/tournament-operators";
import {
  liveStatusRow,
  tournamentLiveStatusPage,
  type LiveStatusRow,
} from "./tournament-live-status";

// Request handling for the tournament pages of the panel
// (src/pages/admin/torneos/). Every handler first asks the permission helper
// whether the signed-in user (`Astro.locals.panel`) may do what the page
// does, and answers `forbidden` before reading or writing anything when not.
// The middleware lets operators into the Torneos section; `loadTournament`
// then lets an operator into one tournament only while they are assigned
// to it and it is not finished (issue 26), and each handler checks its own
// action on top. Only POST ever writes; GET (and any other method) only
// reads. The pages are thin templates over these.

export const TOURNAMENTS_PATH = "/admin/torneos";
export const NEW_TOURNAMENT_PATH = `${TOURNAMENTS_PATH}/nuevo`;

/** Where the admin pages of each kind live. */
export const KIND_ADMIN_PATHS: Record<TournamentKind, string> = {
  federation: TOURNAMENTS_PATH,
  evento: "/admin/eventos",
};

/**
 * Which tournament a path is for: its slug (a federation tournament), or
 * the tournament itself (its `kind` says where its pages live). The pairs,
 * matches and results screens, shared by both kinds (issue 37), pass the
 * tournament they read, so their links stay in its own section.
 */
export type TournamentRef = string | { slug: string; kind?: TournamentKind };

/** The kind of a reference: federation unless it says otherwise. */
export const kindOf = (ref: TournamentRef): TournamentKind =>
  typeof ref === "string" ? "federation" : (ref.kind ?? "federation");

export const tournamentPath = (ref: TournamentRef) =>
  `${KIND_ADMIN_PATHS[kindOf(ref)]}/${encodeURIComponent(
    typeof ref === "string" ? ref : ref.slug
  )}`;
export const editTournamentDetailsPath = (slug: string) =>
  `${tournamentPath(slug)}/editar`;
export const editTournamentScoringPath = (slug: string) =>
  `${tournamentPath(slug)}/puntuacion`;
/** The tournament's public page, as the screen shows its "Dirección". */
export const publicTournamentPath = (slug: string) =>
  `/torneos/${encodeURIComponent(slug)}/`;

export const TOURNAMENT_FAILURES = {
  load: "No pudimos cargar los torneos. Revisá tu conexión y volvé a intentar.",
  save: "No pudimos guardar. Lo que escribiste sigue en el formulario: revisá tu conexión y volvé a tocar el botón para guardar.",
  changed:
    "El torneo cambió mientras lo editabas (por ejemplo, empezó o ya tiene resultados). No se guardó nada: volvé al torneo para ver cómo quedó.",
  scoringUnreadable:
    "No pudimos leer la puntuación guardada de este torneo. Avisale a quien mantiene el sitio.",
} as const;

/** The signed-in user and their panel role, as the middleware leaves them. */
export type Panel = { user: SignedInUser; role: PanelRole };

export type PageResult<View> =
  | { kind: "render"; status: number; view: View }
  | { kind: "redirect"; location: string }
  | { kind: "not-found" }
  | { kind: "forbidden" };

export type Logger = (message: string) => void;

// eslint-disable-next-line no-console -- server log, read in Workers Logs
export const defaultLog: Logger = message => console.error(message);

/** Logs a failure without its message, which may hold data or internals. */
export function logFailure(log: Logger, action: string, error: unknown) {
  log(
    `Tournaments admin: ${action} failed (${error instanceof Error ? error.name : "unknown error"}).`
  );
}

/**
 * What kind of error it was, never its message (which may quote data): the
 * D1 or SQLite code in the message when there is one ("D1_ERROR",
 * "SQLITE_CONSTRAINT"), else the error's class.
 */
export function errorKind(error: unknown): string {
  if (!(error instanceof Error)) return "unknown error";
  const code = /\b(?:D1|SQLITE)_[A-Z_]+\b/.exec(error.message)?.[0];
  return code ? `${error.name}, ${code}` : error.name;
}

/** What every tournament page handler receives. */
export type TournamentPageOptions = {
  /** `Astro.locals.panel`; `undefined` is refused. */
  panel: Panel | undefined;
  request: Request;
  /** The `[slug]` route parameter, on the pages of one tournament. */
  slug?: string;
  /** The `[pair]` route parameter, on the page of one pair. */
  pairId?: string;
  /** The `[category]` route parameter, on a category's page. */
  categoryId?: string;
  /** The `[match]` route parameter, on the pages of one match. */
  matchId?: string;
  tournaments: TournamentAdminRepository;
  clubs: Pick<ClubRepository, "list">;
  pairs: PairAdminRepository;
  matches: MatchAdminRepository;
  /**
   * The operator accounts (issue 26), loaded only when a page needs them
   * (the admin's operators screen of a tournament and its assignment
   * forms), since they load Better Auth; `undefined` while the login is
   * not configured.
   */
  operators?: () => Promise<OperatorDirectory | undefined>;
  /** Today in Mendoza (`YYYY-MM-DD`); tests fix it, else the clock's. */
  today?: string;
  /** The current instant, for "Falta resultado"; tests fix it, else the clock's. */
  now?: Date;
  log?: Logger;
};

/**
 * What the pairs, matches and results handlers (issues 22 to 24) receive,
 * for either kind of tournament (issue 37): the tournament is only read
 * (`get`), and the record's `kind` says which kind it is. A federation
 * route passes its {@link TournamentPageOptions}; an evento route builds
 * its own over the evento's repositories (./evento-route.ts).
 */
export type PlayPageOptions = Omit<
  TournamentPageOptions,
  "tournaments" | "clubs" | "operators"
> & {
  tournaments: Pick<TournamentAdminRepository, "get">;
};

/**
 * What a handler shared by both kinds receives besides its tournament
 * store (issue 39: the lifecycle, the delay and notice): a federation route
 * passes its {@link TournamentPageOptions}; an evento route builds its own
 * over the evento's repositories, with no clubs.
 */
export type KindPageOptions = Omit<
  TournamentPageOptions,
  "tournaments" | "clubs"
> & { clubs?: TournamentPageOptions["clubs"] };

/** The operator accounts as the tournament pages read them. */
export type OperatorDirectory = {
  list(): Promise<OperatorAccountSummary[]>;
};

/**
 * What {@link permissionFor} reads of a tournament (either kind): its
 * status, results and operators, and its kind for the wording.
 */
export type TournamentFactsRecord = Pick<
  TournamentAdminRecord,
  "status" | "hasResults" | "operatorIds" | "kind"
>;

/**
 * Whether the panel user may do `action`; no user is never allowed. An
 * action on one match passes the match's facts too. The one place the
 * tournament's facts are built for `can`: a new fact is added here only.
 */
export function permissionFor(
  panel: Panel | undefined,
  action: PanelAction,
  tournament?: TournamentFactsRecord,
  match?: MatchFacts,
  fixture?: FixtureFacts
): Permission {
  if (!panel) return { allowed: false, kind: "never", reason: "" };
  return can(panel.user, action, {
    ...(tournament?.kind && { kind: tournament.kind }),
    ...(tournament && {
      tournament: {
        status: tournament.status,
        hasResults: tournament.hasResults,
        operatorIds: tournament.operatorIds,
      },
    }),
    ...(match && { match }),
    ...(fixture && { fixture }),
  });
}

export const isPost = (request: Request) =>
  request.method.toUpperCase() === "POST";

/** The posted form, or an empty one when the body is not a form. */
export async function readForm(
  request: Request
): Promise<(name: string) => string> {
  let form: FormData | undefined;
  try {
    form = await request.formData();
  } catch {
    // Not a form submission: validate it as an empty form.
  }
  return name => {
    const value = form?.get(name);
    return typeof value === "string" ? value : "";
  };
}

export { targetFieldName, RESULTS_CONFIRM_FIELDS };

/** A club as a select option. */
export type ClubOption = { value: string; label: string };

export const clubOptions = (clubs: readonly Club[]): ClubOption[] =>
  [...clubs]
    .sort((a, b) => a.name.localeCompare(b.name, "es"))
    .map(club => ({ value: club.id, label: club.name }));

// ---------------------------------------------------------------- list

export type TournamentListItem = TournamentListEntry & { statusLabel: string };

export type TournamentListView =
  | {
      tournaments: TournamentListItem[];
      canCreate: boolean;
      /** What the page says when the list is empty, by role. */
      emptyCopy: string;
    }
  | { failure: "load" };

/** The empty list of the admin, who sees every tournament. */
export const NO_TOURNAMENTS_YET = "Todavía no hay torneos cargados.";

/** The empty list of an operator, who sees only their assigned ones. */
export const NO_TOURNAMENTS_ASSIGNED = "Todavía no tenés torneos asignados.";

/** What the list reads; the panel's home reads it too (./home.ts). */
export type TournamentListOptions = Pick<
  TournamentPageOptions,
  "panel" | "log"
> & {
  tournaments: Pick<TournamentAdminRepository, "list" | "listAssignedTo">;
};

/**
 * The Torneos list, the one in progress and the drafts first. The admin
 * sees every tournament; an operator only those assigned to them in draft
 * or in progress, read by their own id (never a finished one). Never
 * writes.
 */
export async function tournamentListPage(
  options: TournamentListOptions
): Promise<PageResult<TournamentListView>> {
  const { panel, log = defaultLog } = options;
  if (
    !panel ||
    !permissionFor(panel, { type: "view-tournament-list" }).allowed
  ) {
    return { kind: "forbidden" };
  }
  const isAdmin = panel.role === "admin";

  let list: TournamentListEntry[];
  try {
    list = isAdmin
      ? await options.tournaments.list()
      : await options.tournaments.listAssignedTo(panel.user.id);
  } catch (error) {
    logFailure(log, "list", error);
    return { kind: "render", status: 503, view: { failure: "load" } };
  }
  return {
    kind: "render",
    status: 200,
    view: {
      tournaments: sortForAdmin(list).map(tournament => ({
        ...tournament,
        statusLabel: TOURNAMENT_STATUS_LABELS[tournament.status],
      })),
      canCreate: permissionFor(panel, { type: "create-tournament" }).allowed,
      emptyCopy: isAdmin ? NO_TOURNAMENTS_YET : NO_TOURNAMENTS_ASSIGNED,
    },
  };
}

// ---------------------------------------------------------------- create

/** The values a tournament form shows, as typed. */
export type TournamentFormValues = {
  name: string;
  clubId: string;
  bestOf: string;
  /** One text per set field, {@link MAX_BEST_OF} of them. */
  targets: string[];
};

export type NewTournamentView = {
  values: TournamentFormValues;
  errors: TournamentFieldError[];
  clubs: ClubOption[];
  /**
   * Set when the database failed. `"save"`: the form keeps the values and
   * the user can submit again. `"load"`: the clubs could not be read, so
   * there is no form, only a way to retry.
   */
  failure?: "save" | "load";
};

/**
 * The new-tournament form; on POST, validates and creates a draft, with the
 * slug derived from its name, and goes to its screen.
 */
export async function newTournamentPage(
  options: TournamentPageOptions
): Promise<PageResult<NewTournamentView>> {
  const { panel, request, log = defaultLog } = options;
  if (!permissionFor(panel, { type: "create-tournament" }).allowed) {
    return { kind: "forbidden" };
  }

  let clubs: Club[];
  try {
    clubs = await options.clubs.list();
  } catch (error) {
    logFailure(log, "create (reading clubs)", error);
    return {
      kind: "render",
      status: 503,
      view: {
        values: { name: "", clubId: "", ...scoringFormValues(DEFAULT_SCORING) },
        errors: [],
        clubs: [],
        failure: "load",
      },
    };
  }

  if (!isPost(request)) {
    return {
      kind: "render",
      status: 200,
      view: {
        values: { name: "", clubId: "", ...scoringFormValues(DEFAULT_SCORING) },
        errors: [],
        clubs: clubOptions(clubs),
      },
    };
  }

  const field = await readForm(request);
  const values = {
    name: field("name"),
    clubId: field("clubId"),
    ...readScoring(field),
  };
  const render = (
    status: number,
    errors: TournamentFieldError[],
    failure?: "save"
  ): PageResult<NewTournamentView> => ({
    kind: "render",
    status,
    view: { values, errors, clubs: clubOptions(clubs), failure },
  });

  let existingSlugs: string[];
  try {
    existingSlugs = await options.tournaments.slugs();
  } catch (error) {
    logFailure(log, "create (reading slugs)", error);
    return render(503, [], "save");
  }

  const validation = validateNewTournament(values, {
    existingSlugs,
    clubIds: clubs.map(club => club.id),
  });
  if (!validation.ok) return render(422, validation.errors);

  let outcome: "created" | "duplicate";
  try {
    outcome = await options.tournaments.create(validation.value);
  } catch (error) {
    logFailure(log, "create", error);
    return render(503, [], "save");
  }
  if (outcome === "duplicate") {
    // Someone saved the same slug between our check and the insert.
    return render(422, [
      { field: "name", message: TOURNAMENT_MESSAGES.nameTaken },
    ]);
  }
  return {
    kind: "redirect",
    location: `${tournamentPath(validation.value.slug)}?creado=1`,
  };
}

// ---------------------------------------------------------------- screen

/**
 * The tournament screen's header: the name, the status badge, the public
 * address and, once the tournament is locked, the one notice that says so.
 */
export type TournamentScreen = {
  name: string;
  status: TournamentAdminRecord["status"];
  statusLabel: string;
  publicPath: string;
  /** The address is not public yet (a draft). */
  draft: boolean;
  /** A limit on the whole tournament, shown once at the top. */
  lockNotice?: string;
  /**
   * For the admin, once it finished (issue 30): it is finished, and every
   * correction is checked again. Shown once at the top, instead of a lock.
   */
  finishedNote?: string;
};

export type TournamentView =
  | {
      tournament: TournamentAdminRecord;
      screen: TournamentScreen;
      /**
       * The "Categorías" card: one row per federation category with its
       * pair count, each a link to the category's page (issue 22).
       */
      categories: CategorySummaryRow[];
      /** The "Partidos" row: the counts, a link to the matches page (issue 23). */
      matches: MatchesSummaryRow;
      /**
       * The "Demora y aviso" row (issue 27): their state, a link to their
       * screen. Only while the user may set them (in progress).
       */
      liveStatus?: LiveStatusRow;
      /**
       * The step forward (issue 25), start or finish, enabled or disabled
       * with the reason, after the sections. None for an operator, or once
       * nothing leaves the status.
       */
      forward?: LifecycleButton;
      /**
       * The quiet "Configurar" link next to the title, to the
       * configuration screen: only for the admin.
       */
      settingsHref?: string;
      /** The confirmation after a create, a save or a status change. */
      notice?: TournamentNotice;
    }
  | { failure: "load" };

/**
 * The "Operadores" row: how many are assigned, from the ids the tournament
 * read already brings (no read of the accounts), and a link to the
 * operators screen. No link once the tournament is finished: its lock
 * notice says nothing can change.
 */
export type OperatorsRow = { countLabel: string; href?: string };

export type TournamentNotice =
  | "created"
  | "details"
  | "scoring"
  | "scoring-cleared"
  | "started"
  | "finished"
  | "returned"
  | "live-status-saved"
  | "live-status-cleared"
  | "notice-cleared";

/** The screen's query keys, each the notice it asks for. */
const NOTICES = {
  creado: "created",
  guardado: "details",
  "resultados-borrados": "scoring-cleared",
  puntuacion: "scoring",
  empezado: "started",
  terminado: "finished",
  borrador: "returned",
  "demora-guardada": "live-status-saved",
  "demora-sin-aviso": "live-status-cleared",
  "aviso-borrado": "notice-cleared",
} as const satisfies Record<string, TournamentNotice>;

/** The tournament screen's query keys, each the notice it asks for. */
export const TOURNAMENT_NOTICE_KEYS = NOTICES;

/**
 * A screen's address with a notice: `base?<key>=1`, the key of `notice` in
 * `keys` (a screen's fixed query keys, each the notice it asks for).
 */
export function noticePath<Notice extends string>(
  base: string,
  keys: Readonly<Record<string, Notice>>,
  notice: Notice
): string {
  const key = Object.keys(keys).find(key => keys[key] === notice);
  return key ? `${base}?${key}=1` : base;
}

/** The notice a screen URL asks for among `keys`, if any. */
export function noticeIn<Notice extends string>(
  keys: Readonly<Record<string, Notice>>,
  query: URLSearchParams
): Notice | undefined {
  const key = Object.keys(keys).find(key => query.has(key));
  return key === undefined ? undefined : keys[key];
}

/**
 * The tournament screen with a notice, after a write; an evento's screen
 * (issue 39) reads the same keys for its lifecycle and delay notices.
 */
export function tournamentNoticePath(
  ref: TournamentRef,
  notice: TournamentNotice
): string {
  return noticePath(tournamentPath(ref), NOTICES, notice);
}

/** The notice a screen URL asks for, if any. */
const noticeOf = (query: URLSearchParams) => noticeIn(NOTICES, query);

/**
 * The tournament screen's header, for a user of panel role `role` (the
 * admin sees a finished tournament's note, anyone else its lock). Pure.
 */
export function tournamentScreen(
  tournament: TournamentAdminRecord,
  role?: PanelRole
): TournamentScreen {
  const lockNotice = tournamentLock(tournament, kindOf(tournament), role);
  const note = finishedNote(tournament, kindOf(tournament), role);
  return {
    name: tournament.name,
    status: tournament.status,
    statusLabel: TOURNAMENT_STATUS_LABELS[tournament.status],
    publicPath: publicTournamentPath(tournament.slug),
    draft: tournament.status === "draft",
    ...(lockNotice && { lockNotice }),
    ...(note && { finishedNote: note }),
  };
}

/**
 * The lock of a tournament's settings (name, club, scoring, operators):
 * once finished, for good, corrections included (issue 30).
 */
export const settingsLock = (
  tournament: Pick<TournamentAdminRecord, "status">
): string | undefined =>
  tournament.status === "finished"
    ? PERMISSION_REASONS.finishedSettings
    : undefined;

/**
 * The editable rows of the configuration screen, by the refined button
 * rule (./editable-row.ts): a whole-tournament lock is one notice and no
 * "Editar"; a row limit disables that row's "Editar" with its reason.
 * Pure: the record and the user's permissions.
 */
export function tournamentSettingsRows(
  panel: Panel | undefined,
  tournament: TournamentAdminRecord
): EditableRowModel[] {
  const summary = tournament.scoring && scoringSummary(tournament.scoring);
  return settingsRows("federation", panel, tournament, [
    {
      label: "Nombre y club",
      value: tournament.name,
      detail: tournament.clubName,
      editName: "nombre y club",
      edit: {
        action: { type: "edit-tournament-details" },
        href: editTournamentDetailsPath(tournament.slug),
      },
    },
    {
      label: "Puntuación",
      value: summary?.sets ?? TOURNAMENT_FAILURES.scoringUnreadable,
      ...(summary && { detail: summary.targets }),
      editName: "puntuación",
      edit: {
        action: { type: "edit-tournament-scoring" },
        href: editTournamentScoringPath(tournament.slug),
      },
    },
  ]);
}

/** "1 asignado", "3 asignados", "Ninguno asignado". */
export function operatorsCountLabel(count: number): string {
  if (count === 0) return "Ninguno asignado";
  return count === 1 ? "1 asignado" : `${count} asignados`;
}

/** The "Operadores" row for the panel user, or `undefined` for an operator. */
export function operatorsRow(
  panel: Panel | undefined,
  tournament: TournamentFactsRecord & { slug: string }
): OperatorsRow | undefined {
  const permission = permissionFor(
    panel,
    { type: "assign-operators" },
    tournament
  );
  if (!permission.allowed && permission.kind === "never") return undefined;
  return {
    countLabel: operatorsCountLabel(new Set(tournament.operatorIds).size),
    ...(permission.allowed && {
      href: tournamentOperatorsPath(tournament),
    }),
  };
}

/**
 * Loads the tournament of the URL: `found`, or the page's answer when it is
 * not there (404 for the admin, 403 for anyone else), is not the user's
 * (403: `view-tournament`, with the assigned operators read in the same
 * query) or could not be read (503, with a way to retry).
 */
export async function loadTournament(
  options: Pick<PlayPageOptions, "panel" | "slug" | "tournaments" | "log">,
  action: string
): Promise<
  | { found: TournamentAdminRecord }
  | { found?: undefined; answer: PageResult<{ failure: "load" }> }
> {
  let found: TournamentAdminRecord | undefined;
  try {
    found = await options.tournaments.get(options.slug ?? "");
  } catch (error) {
    logFailure(options.log ?? defaultLog, action, error);
    return {
      answer: { kind: "render", status: 503, view: { failure: "load" } },
    };
  }
  // Only the admin learns that a slug does not exist: anyone else gets the
  // same 403 for a missing tournament as for one that is not theirs, so a
  // draft's slug cannot be probed.
  if (!found) {
    return {
      answer:
        options.panel?.role === "admin"
          ? { kind: "not-found" }
          : { kind: "forbidden" },
    };
  }
  // The one-tournament check every page and endpoint passes, before it
  // reads anything else of the tournament (issue 26): an operator not
  // assigned to it, or whose tournament finished, gets 403.
  if (
    !permissionFor(options.panel, { type: "view-tournament" }, found).allowed
  ) {
    return { answer: { kind: "forbidden" } };
  }
  return { found };
}

/**
 * A tournament's screen, a summary: name, status and address (with the
 * admin's "Configurar" link), then one row per category with its pair
 * count, linking to the category's page, the "Partidos" row with two
 * counts, linking to the matches page, and the step forward.
 */
export async function tournamentPage(
  options: TournamentPageOptions
): Promise<PageResult<TournamentView>> {
  const { panel } = options;
  if (!permissionFor(panel, { type: "view-tournament-list" }).allowed) {
    return { kind: "forbidden" };
  }

  const loaded = await loadTournament(options, "screen (loading)");
  if (!loaded.found) return loaded.answer;
  const tournament = loaded.found;

  // Only counts: the pairs are on each category's page, the matches on
  // the matches page.
  let counts: { categoryId: string; count: number }[];
  let categories: Category[];
  let matchCounts: { total: number; withoutResult: number };
  try {
    [counts, categories, matchCounts] = await Promise.all([
      options.pairs.categoryCounts(tournament.slug),
      options.pairs.categories(tournament.slug),
      options.matches.counts(tournament.slug),
    ]);
  } catch (error) {
    logFailure(options.log ?? defaultLog, "screen (reading pairs)", error);
    return { kind: "render", status: 503, view: { failure: "load" } };
  }
  // From the counts already read: the step adds no read.
  const forward = forwardAction(panel, tournament, {
    pairs: counts.reduce((sum, row) => sum + row.count, 0),
    matches: matchCounts.total,
  });
  const live = liveStatusRow(panel, tournament);
  const settings = permissionFor(panel, { type: "edit-tournament-details" });
  const settingsVisible = settings.allowed || settings.kind !== "never";

  return {
    kind: "render",
    status: 200,
    view: {
      tournament,
      screen: tournamentScreen(tournament, panel?.role),
      categories: categoriesSummary(tournament.slug, categories, counts),
      matches: matchesSummary(tournament.slug, matchCounts),
      ...(live && { liveStatus: live }),
      ...(forward && { forward }),
      ...(settingsVisible && {
        settingsHref: tournamentSettingsPath(tournament.slug),
      }),
      notice: noticeOf(new URL(options.request.url).searchParams),
    },
  };
}

// ---------------------------------------------------------------- edit

/**
 * An edit form's view. `refused`: the action does not apply to this
 * tournament now (finished, started, has results), with the reason; the
 * page shows it instead of the form. `failure`: as on create, or `changed`
 * when the tournament changed between the check and the write.
 */
export type EditView<Values> =
  | {
      tournament: TournamentAdminRecord;
      values: Values;
      errors: TournamentFieldError[];
      clubs: ClubOption[];
      failure?: "save" | "changed";
      /**
       * The scoring form of a draft with results (issue 25): how many
       * results a save deletes, which the page warns about.
       */
      results?: ResultsWarning;
    }
  | { tournament: TournamentAdminRecord; refused: string }
  | { failure: "load" };

/**
 * The warning on the scoring form of a draft with results: a save deletes
 * them all, so the admin must tick the confirmation. `missing`: a save
 * came without it (or for another count); `changed`: the count changed
 * since the form was drawn, so the admin confirms the new one.
 */
export type ResultsWarning = {
  count: number;
  problem?: "missing" | "changed";
};

export const RESULTS_WARNING = resultsWarning("este torneo");

/** The common start of an edit page: permission, tournament, refusal. */
async function startEdit(
  options: TournamentPageOptions,
  type: "edit-tournament-details" | "edit-tournament-scoring"
): Promise<
  | { done: PageResult<EditView<never>> }
  | { done?: undefined; tournament: TournamentAdminRecord }
> {
  // Refused before anything is read when the role can never do it: the
  // name, club and scoring are the admin's alone.
  const role = permissionFor(options.panel, { type });
  if (!role.allowed && role.kind === "never") {
    return { done: { kind: "forbidden" } };
  }

  const loaded = await loadTournament(options, `${type} (loading)`);
  if (!loaded.found) return { done: loaded.answer };
  const tournament = loaded.found;
  const permission = permissionFor(options.panel, { type }, tournament);
  if (!permission.allowed) {
    if (permission.kind === "never") return { done: { kind: "forbidden" } };
    return {
      done: {
        kind: "render",
        status: 409,
        view: { tournament, refused: permission.reason },
      },
    };
  }
  return { tournament };
}

export type DetailsValues = { name: string; clubId: string };

/**
 * The name and club form of the tournament in the URL; on POST, validates
 * and saves them. The slug never changes.
 */
export async function editTournamentDetailsPage(
  options: TournamentPageOptions
): Promise<PageResult<EditView<DetailsValues>>> {
  const { request, log = defaultLog } = options;
  const start = await startEdit(options, "edit-tournament-details");
  if (start.done) return start.done;
  const { tournament } = start;

  let clubs: Club[];
  try {
    clubs = await options.clubs.list();
  } catch (error) {
    logFailure(log, "details (reading clubs)", error);
    return { kind: "render", status: 503, view: { failure: "load" } };
  }

  if (!isPost(request)) {
    return {
      kind: "render",
      status: 200,
      view: {
        tournament,
        values: { name: tournament.name, clubId: tournament.clubId },
        errors: [],
        clubs: clubOptions(clubs),
      },
    };
  }

  const field = await readForm(request);
  const values = { name: field("name"), clubId: field("clubId") };
  const render = (
    status: number,
    errors: TournamentFieldError[],
    failure?: "save" | "changed"
  ): PageResult<EditView<DetailsValues>> => ({
    kind: "render",
    status,
    view: { tournament, values, errors, clubs: clubOptions(clubs), failure },
  });

  let otherSlugs: string[];
  try {
    otherSlugs = (await options.tournaments.slugs()).filter(
      other => other !== tournament.slug
    );
  } catch (error) {
    logFailure(log, "details (reading slugs)", error);
    return render(503, [], "save");
  }

  const validation = validateTournamentDetails(values, {
    clubIds: clubs.map(club => club.id),
    otherSlugs,
  });
  if (!validation.ok) return render(422, validation.errors);

  let outcome: "updated" | "not-editable";
  try {
    outcome = await options.tournaments.updateDetails({
      slug: tournament.slug,
      ...validation.value,
    });
  } catch (error) {
    logFailure(log, "details", error);
    return render(503, [], "save");
  }
  if (outcome === "not-editable") return render(409, [], "changed");
  return {
    kind: "redirect",
    location: `${tournamentPath(tournament.slug)}?guardado=1`,
  };
}

export type ScoringValues = { bestOf: string; targets: string[] };

/** A failed scoring read or write: its step, the slug and the error kind. */
const scoringFailure = (
  log: Logger,
  step: string,
  slug: string,
  error: unknown
) =>
  log(
    `Tournaments admin: scoring (${step}) of ${slug} failed (${errorKind(error)}).`
  );

/** How many results the tournament has: its matches with `sets`. */
async function resultCount(
  options: TournamentPageOptions,
  slug: string
): Promise<number> {
  const counts = await options.matches.counts(slug);
  return counts.total - counts.withoutResult;
}

/**
 * The scoring form of the tournament in the URL; on POST, validates and
 * saves it. Only a draft (`can`, and again in the write). In a draft with
 * results (issue 25, replacing issue 21's "only without results"), the
 * form warns that a save deletes them all, with their count, and a save
 * needs the ticked confirmation for that same count: without it, or when
 * the count changed meanwhile, nothing is written and the warning comes
 * back. A save that keeps the stored scoring writes nothing.
 */
export async function editTournamentScoringPage(
  options: TournamentPageOptions
): Promise<PageResult<EditView<ScoringValues>>> {
  const { request, log = defaultLog } = options;
  const start = await startEdit(options, "edit-tournament-scoring");
  if (start.done) return start.done;
  const { tournament } = start;

  // Only a tournament with results pays for the count.
  let results = 0;
  if (tournament.hasResults) {
    try {
      results = await resultCount(options, tournament.slug);
    } catch (error) {
      scoringFailure(log, "counting results", tournament.slug, error);
      return { kind: "render", status: 503, view: { failure: "load" } };
    }
  }
  const warning = (problem?: ResultsWarning["problem"], count = results) =>
    count > 0 ? { results: { count, ...(problem && { problem }) } } : {};

  if (!isPost(request)) {
    return {
      kind: "render",
      status: 200,
      view: {
        tournament,
        values: scoringFormValues(tournament.scoring ?? DEFAULT_SCORING),
        errors: [],
        clubs: [],
        ...warning(),
      },
    };
  }

  const field = await readForm(request);
  const values = readScoring(field);
  const render = (
    status: number,
    errors: TournamentFieldError[],
    extra: { failure?: "save" | "changed"; results?: ResultsWarning } = {}
  ): PageResult<EditView<ScoringValues>> => ({
    kind: "render",
    status,
    view: { tournament, values, errors, clubs: [], ...warning(), ...extra },
  });
  const saved = (notice: TournamentNotice): PageResult<never> => ({
    kind: "redirect",
    location: tournamentNoticePath(tournament.slug, notice),
  });

  const outcome = await submitScoring<PageResult<EditView<never>>>({
    field,
    current: tournament.scoring,
    results,
    write: (scoring, expectedResults) =>
      options.tournaments.updateScoring({
        slug: tournament.slug,
        scoring,
        expectedResults,
        updatedBy: options.panel?.user.id ?? "",
      }),
    async recheck() {
      const again = await startEdit(options, "edit-tournament-scoring");
      if (again.done) return { done: again.done };
      return {
        results: again.tournament.hasResults
          ? await resultCount(options, tournament.slug)
          : 0,
      };
    },
    failed: (step, error) => scoringFailure(log, step, tournament.slug, error),
  });
  switch (outcome.kind) {
    case "invalid":
      return render(422, outcome.errors);
    case "unchanged":
      return saved("scoring");
    case "unconfirmed":
      return render(409, [], warning(outcome.problem));
    case "failed":
      return render(503, [], { failure: "save" });
    case "saved":
      // Results the admin confirmed may already be gone: then nothing was
      // deleted and the notice says only that the scoring was saved.
      if (outcome.deleted === 0) return saved("scoring");
      log(
        `Tournaments admin: scoring-cleared slug=${tournament.slug} deleted=${outcome.deleted} user=${options.panel?.user.id ?? ""}`
      );
      return saved("scoring-cleared");
    case "refused":
      return outcome.done;
    case "results-changed":
      return render(409, [], {
        ...warning("changed", outcome.count),
        // No results left: no warning, only that it changed.
        ...(outcome.count === 0 && { results: undefined, failure: "changed" }),
      });
    case "changed":
      return render(409, [], { failure: "changed" });
  }
}

// ---------------------------------------------------------------- routes

/**
 * Every tournament page and endpoint, by its route pattern, with the
 * handler it must call. A test finds the routes in src/pages and requires
 * each to be listed here and to call its handler, and calls every handler
 * as an operator: a route that skips the permission check fails it.
 */
export const TOURNAMENT_ROUTE_HANDLERS = {
  "/admin/torneos": tournamentListPage,
  "/admin/torneos/nuevo": newTournamentPage,
  "/admin/torneos/[slug]": tournamentPage,
  "/admin/torneos/[slug]/editar": editTournamentDetailsPage,
  "/admin/torneos/[slug]/puntuacion": editTournamentScoringPage,
  "/admin/torneos/[slug]/empezar": startTournamentPage,
  "/admin/torneos/[slug]/terminar": finishTournamentPage,
  "/admin/torneos/[slug]/volver-a-borrador": returnToDraftPage,
  "/admin/torneos/[slug]/operadores": tournamentOperatorsPage,
  "/admin/torneos/[slug]/configuracion": tournamentSettingsPage,
  "/admin/torneos/[slug]/demora": tournamentLiveStatusPage,
  "/admin/torneos/[slug]/[category]": tournamentCategoryPage,
  "/admin/torneos/[slug]/parejas/nueva": newPairPage,
  "/admin/torneos/[slug]/parejas/[pair]": editPairPage,
  "/admin/torneos/[slug]/partidos": matchesPage,
  "/admin/torneos/[slug]/partidos/nuevo": newMatchPage,
  "/admin/torneos/[slug]/partidos/[match]": editMatchPage,
  "/admin/torneos/[slug]/partidos/[match]/borrar": deleteMatchPage,
  "/admin/torneos/[slug]/partidos/[match]/resultado": matchResultPage,
} as const satisfies Record<
  string,
  (options: TournamentPageOptions) => Promise<PageResult<unknown>>
>;
