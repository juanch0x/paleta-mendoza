import {
  CATEGORY_MESSAGES,
  categoryScoringPhrase,
  EVENTO_DEFAULT_SCORING,
  moveNeighbor,
  pairsCountLabel,
  validateCategoryName,
  validateNewCategory,
  type CategoryFieldError,
  type MoveDirection,
} from "../../domain/evento-categories";
import { UNLISTED_LABEL } from "../../domain/evento-listing";
import {
  sortForAdmin,
  TOURNAMENT_STATUS_LABELS,
} from "../../domain/tournament-admin";
import {
  scoringFormValues,
  scoringSummary,
} from "../../domain/tournament-scoring";
import {
  EVENTO_SLUG_MESSAGES,
  validateNewEvento,
  validateTournamentDetails,
  type TournamentFieldError,
} from "../../domain/tournament-validation";
import type {
  Club,
  ClubRepository,
  EventoAdminRecord,
  EventoAdminRepository,
  EventoCategoryAdmin,
  TournamentAdminRecord,
  TournamentListEntry,
} from "../../data/repositories/types";
import {
  buttonState,
  can,
  finishedNote,
  tournamentLock,
  type ButtonState,
  type PanelRole,
  type Permission,
  type TournamentAction,
} from "../access/permissions";
import { forKind } from "../../domain/tournament-kind";
import {
  pairCountLabel,
  tournamentCategoryPath,
  type CategorySummaryRow,
} from "./tournament-pairs";
import { matchesSummary, type MatchesSummaryRow } from "./tournament-matches";
import {
  backwardActions,
  forwardAction,
  type LifecycleButton,
} from "./tournament-lifecycle";
import { liveStatusRow, type LiveStatusRow } from "./tournament-live-status";
import { rowEdit, type EditableRowModel } from "./editable-row";
import { kindPermission, settingsRows } from "./settings-rows";
import { readScoring, resultsWarning, submitScoring } from "./scoring-change";
import {
  clubOptions,
  defaultLog,
  errorKind,
  isPost,
  logFailure,
  noticeIn,
  noticePath,
  readForm,
  type ClubOption,
  type Logger,
  type PageResult,
  type Panel,
  operatorsRow,
  type OperatorsRow,
  type ResultsWarning,
  TOURNAMENT_NOTICE_KEYS,
} from "./tournaments";

// Request handling for the eventos pages of the panel (issue 36,
// src/pages/admin/eventos/): creating an evento and its categories. The
// shapes are the federation tournament's (./tournaments.ts) with the kind
// set to "evento": the same validation, permissions (worded "evento"),
// editable rows, scoring form and issue 25 save (./scoring-change.ts),
// over the evento store. What differs is an evento's own: a typed address,
// and categories with a name, an order and a scoring each.
//
// Issue 38 opens the section to the operators: their list holds only the
// eventos assigned to them, and the evento screen shows an assigned one
// (not finished) without its settings. Every other handler here is the
// admin's (create, name and club, categories and their scoring) and
// refuses anyone else before reading anything (and the route does, before
// making any repository). Only POST writes; the pages are thin templates
// over these.

export const EVENTOS_PATH = "/admin/eventos";
export const NEW_EVENTO_PATH = `${EVENTOS_PATH}/nuevo`;
export const eventoPath = (slug: string) =>
  `${EVENTOS_PATH}/${encodeURIComponent(slug)}`;
export const editEventoDetailsPath = (slug: string) =>
  `${eventoPath(slug)}/editar`;
/** Whether `/eventos` lists the evento (issue 44), in any status. */
export const eventoListingPath = (slug: string) => `${eventoPath(slug)}/lista`;
export const newCategoryPath = (slug: string) =>
  `${eventoPath(slug)}/categorias/nueva`;
export const categoryPath = (slug: string, id: number) =>
  `${eventoPath(slug)}/categorias/${id}`;
export const renameCategoryPath = (slug: string, id: number) =>
  `${categoryPath(slug, id)}/nombre`;
export const categoryScoringPath = (slug: string, id: number) =>
  `${categoryPath(slug, id)}/puntuacion`;
export const moveCategoryPath = (slug: string, id: number) =>
  `${categoryPath(slug, id)}/mover`;
export const removeCategoryPath = (slug: string, id: number) =>
  `${categoryPath(slug, id)}/quitar`;
/** The evento's public page (issue 34), as the screen shows its "Dirección". */
export const publicEventoPath = (slug: string) =>
  `/eventos/${encodeURIComponent(slug)}/`;

export const EVENTO_FAILURES = {
  load: "No pudimos cargar los eventos. Revisá tu conexión y volvé a intentar.",
  save: "No pudimos guardar. Lo que escribiste sigue en el formulario: revisá tu conexión y volvé a tocar el botón para guardar.",
  changed:
    "El evento cambió mientras lo editabas (por ejemplo, empezó o ya tiene resultados). No se guardó nada: volvé al evento para ver cómo quedó.",
  scoringUnreadable:
    "No pudimos leer la puntuación guardada de esta categoría. Avisale a quien mantiene el sitio.",
} as const;

export const CATEGORY_REASONS = {
  hasFixture:
    "Tiene parejas o partidos cargados: una categoría así no se quita.",
} as const;

/** The warning of a category's scoring form: only its results go. */
export const CATEGORY_RESULTS_WARNING = resultsWarning("esta categoría");

/** What every evento page handler receives. */
export type EventoPageOptions = {
  /** `Astro.locals.panel`; `undefined` is refused. */
  panel: Panel | undefined;
  request: Request;
  /** The `[slug]` route parameter, on the pages of one evento. */
  slug?: string;
  /** The `[category]` route parameter, on the pages of one category. */
  categoryId?: string;
  eventos: EventoAdminRepository;
  clubs: Pick<ClubRepository, "list">;
  log?: Logger;
};

/** Whether the panel user may use the Eventos section at all. */
export function eventosAllowed(panel: Panel | undefined): boolean {
  return Boolean(
    panel &&
      can(panel.user, { type: "open-section", section: "eventos" }).allowed
  );
}

/**
 * Whether the panel user may use the admin's own evento screens: create,
 * name and club, categories and their scoring, operators. Never an
 * operator (issue 38), whatever the evento: the role check of
 * `create-tournament`, which only the admin passes.
 */
export function eventoSettingsAllowed(panel: Panel | undefined): boolean {
  return (
    eventosAllowed(panel) &&
    eventoPermission(panel, { type: "create-tournament" }).allowed
  );
}

/**
 * Whether the panel user may do `action` on an evento (with its facts),
 * worded for an evento.
 */
export const eventoPermission = (
  panel: Panel | undefined,
  action: TournamentAction,
  evento?: Pick<EventoAdminRecord, "status" | "hasResults" | "operatorIds">
): Permission => kindPermission("evento", panel, action, evento);

/**
 * An evento as the shared handlers read it (issues 37 and 39): a
 * tournament record of kind `"evento"`, with no tournament scoring, its
 * categories' scorings by their text ids, and its own delay and notice.
 */
export function eventoAsTournament(
  evento: EventoAdminRecord
): TournamentAdminRecord {
  return {
    slug: evento.slug,
    name: evento.name,
    clubId: evento.clubId,
    clubName: evento.clubName,
    status: evento.status,
    scoring: undefined,
    hasResults: evento.hasResults,
    operatorIds: evento.operatorIds,
    delayMinutes: evento.delayMinutes,
    notice: evento.notice,
    noticeUpdatedAt: evento.noticeUpdatedAt,
    kind: "evento",
    categoryScorings: Object.fromEntries(
      evento.categories.map(category => [String(category.id), category.scoring])
    ),
  };
}

/** The "Categorías" card of an evento without categories. */
export const NO_CATEGORIES = "Todavía no tiene categorías.";

const DETAILS: TournamentAction = { type: "edit-tournament-details" };
const LISTING: TournamentAction = { type: "edit-evento-listing" };

/**
 * Added to the admin's note on a finished evento: unlike its name and
 * club, its listing still changes (owner, 2026-12-22).
 */
export const FINISHED_LISTING_NOTE =
  "También podés cambiar si aparece en la lista de eventos.";

const log = (options: Pick<EventoPageOptions, "log">) =>
  options.log ?? defaultLog;

const failed = (
  options: Pick<EventoPageOptions, "log">,
  action: string,
  error: unknown
) => logFailure(log(options), `eventos ${action}`, error);

const FORBIDDEN = { kind: "forbidden" } as const;
const LOAD_FAILURE = {
  kind: "render",
  status: 503,
  view: { failure: "load" },
} as const;

// ---------------------------------------------------------------- list

export type EventoListItem = TournamentListEntry & {
  statusLabel: string;
  /** "No aparece en la lista" on an unlisted evento (issue 44), the admin's. */
  unlistedLabel?: string;
};

export type EventoListView =
  | {
      eventos: EventoListItem[];
      canCreate: boolean;
      /** What the list says while it is empty, by role. */
      empty: string;
    }
  | { failure: "load" };

export const NO_EVENTOS_YET = "Todavía no hay eventos cargados.";

/** The empty list of an operator, who sees only their assigned ones. */
export const NO_EVENTOS_ASSIGNED = "Todavía no tenés eventos asignados.";

/** What the list reads; the panel's home reads it too (./home.ts). */
export type EventoListOptions = Pick<EventoPageOptions, "panel" | "log"> & {
  eventos: Pick<EventoAdminRepository, "list" | "listAssignedTo">;
};

/**
 * The Eventos list: the ones in progress and the drafts first. The admin
 * sees every evento; an operator only those assigned to them in draft or
 * in progress, read by their own id (never a finished one).
 */
export async function eventoListPage(
  options: EventoListOptions
): Promise<PageResult<EventoListView>> {
  const { panel } = options;
  if (!panel || !eventosAllowed(panel)) return FORBIDDEN;
  const isAdmin = panel.role === "admin";
  // The admin's list says which eventos are listed (issue 44); an
  // operator's assigned list does not.
  let list: (TournamentListEntry & { listed?: boolean })[];
  try {
    list = isAdmin
      ? await options.eventos.list()
      : await options.eventos.listAssignedTo(panel.user.id);
  } catch (error) {
    failed(options, "list", error);
    return LOAD_FAILURE;
  }
  return {
    kind: "render",
    status: 200,
    view: {
      eventos: sortForAdmin(list).map(({ listed, ...evento }) => ({
        ...evento,
        statusLabel: TOURNAMENT_STATUS_LABELS[evento.status],
        ...(listed === false && { unlistedLabel: UNLISTED_LABEL }),
      })),
      canCreate: eventoPermission(panel, { type: "create-tournament" }).allowed,
      empty: isAdmin ? NO_EVENTOS_YET : NO_EVENTOS_ASSIGNED,
    },
  };
}

// ---------------------------------------------------------------- create

export type NewEventoValues = {
  name: string;
  slug: string;
  clubId: string;
  /** "Mostrar en la lista de eventos" (issue 44): unticked on a new one. */
  listed: boolean;
};

/** The form field of "Mostrar en la lista de eventos", and its ticked value. */
export const LISTED_FIELD = { name: "listed", value: "1" } as const;

/** The "Lista de eventos" row of a listed evento (issue 44). */
export const LISTED_LABEL = "Aparece en la lista";

/** The hint of the "Mostrar en la lista de eventos" checkbox. */
export const UNLISTED_HINT =
  "Si no lo marcás, el evento se ve solo con su link.";

/**
 * Whether the submitted form ticked "Mostrar en la lista de eventos". Only
 * the ticked value ("1") means listed: an unticked box sends nothing, and
 * any other value is read as unlisted (fails closed: never listed by
 * mistake).
 */
const listedIn = (field: (name: string) => string) =>
  field(LISTED_FIELD.name) === LISTED_FIELD.value;

export type NewEventoView = {
  values: NewEventoValues;
  errors: TournamentFieldError[];
  clubs: ClubOption[];
  /** As on a new tournament: `save` keeps the form, `load` has none. */
  failure?: "save" | "load";
};

const EMPTY_EVENTO: NewEventoValues = {
  name: "",
  slug: "",
  clubId: "",
  listed: false,
};

/**
 * The new-evento form; on POST, validates and creates a draft with the
 * typed address (or one from its name), and goes to its screen.
 */
export async function newEventoPage(
  options: EventoPageOptions
): Promise<PageResult<NewEventoView>> {
  if (!eventoSettingsAllowed(options.panel)) {
    return FORBIDDEN;
  }
  let clubs: Club[];
  try {
    clubs = await options.clubs.list();
  } catch (error) {
    failed(options, "create (reading clubs)", error);
    return {
      kind: "render",
      status: 503,
      view: { values: EMPTY_EVENTO, errors: [], clubs: [], failure: "load" },
    };
  }
  if (!isPost(options.request)) {
    return {
      kind: "render",
      status: 200,
      view: { values: EMPTY_EVENTO, errors: [], clubs: clubOptions(clubs) },
    };
  }

  const field = await readForm(options.request);
  const values = {
    name: field("name"),
    slug: field("slug"),
    clubId: field("clubId"),
    listed: listedIn(field),
  };
  const render = (
    status: number,
    errors: TournamentFieldError[],
    failure?: "save"
  ): PageResult<NewEventoView> => ({
    kind: "render",
    status,
    view: { values, errors, clubs: clubOptions(clubs), failure },
  });

  let existingSlugs: string[];
  try {
    existingSlugs = await options.eventos.slugs();
  } catch (error) {
    failed(options, "create (reading slugs)", error);
    return render(503, [], "save");
  }
  const validation = validateNewEvento(values, {
    existingSlugs,
    clubIds: clubs.map(club => club.id),
  });
  if (!validation.ok) return render(422, validation.errors);

  let outcome: "created" | "duplicate";
  try {
    outcome = await options.eventos.create({
      ...validation.value,
      listed: values.listed,
    });
  } catch (error) {
    failed(options, "create", error);
    return render(503, [], "save");
  }
  if (outcome === "duplicate") {
    return render(422, [
      { field: "slug", message: EVENTO_SLUG_MESSAGES.slugTaken },
    ]);
  }
  return {
    kind: "redirect",
    location: eventoNoticePath(validation.value.slug, "created"),
  };
}

// ---------------------------------------------------------------- screen

export type EventoNotice =
  | "created"
  | "details"
  | "listing"
  | "category-added"
  | "category-removed"
  | "started"
  | "finished"
  | "returned"
  | "live-status-saved"
  | "live-status-cleared"
  | "notice-cleared";

/**
 * The evento screen's fixed query keys, each the notice it asks for. The
 * lifecycle and the delay and notice (issue 39) land here through the
 * federation's handlers, with the tournament screen's own keys.
 */
const EVENTO_NOTICES = {
  creado: "created",
  guardado: "details",
  "lista-guardada": "listing",
  "categoria-agregada": "category-added",
  "categoria-quitada": "category-removed",
  empezado: TOURNAMENT_NOTICE_KEYS.empezado,
  terminado: TOURNAMENT_NOTICE_KEYS.terminado,
  borrador: TOURNAMENT_NOTICE_KEYS.borrador,
  "demora-guardada": TOURNAMENT_NOTICE_KEYS["demora-guardada"],
  "demora-sin-aviso": TOURNAMENT_NOTICE_KEYS["demora-sin-aviso"],
  "aviso-borrado": TOURNAMENT_NOTICE_KEYS["aviso-borrado"],
} as const satisfies Record<string, EventoNotice>;

export const eventoNoticePath = (slug: string, notice: EventoNotice) =>
  noticePath(eventoPath(slug), EVENTO_NOTICES, notice);

/** The header of an evento's screens. */
export type EventoScreen = {
  name: string;
  status: EventoAdminRecord["status"];
  statusLabel: string;
  publicPath: string;
  draft: boolean;
  /** A limit on the whole evento (it finished), shown once at the top. */
  lockNotice?: string;
  /**
   * For the admin, once it finished (issue 39, as issue 30): it is
   * finished, and every correction is checked again. Instead of a lock.
   */
  finishedNote?: string;
};

/**
 * The header of an evento's screens for a user of panel role `role`: the
 * admin sees a finished evento's note, anyone else its lock.
 */
export function eventoScreen(
  evento: EventoAdminRecord,
  role?: PanelRole
): EventoScreen {
  const lock = tournamentLock(evento, "evento", role);
  const note = finishedNote(evento, "evento", role);
  return {
    name: evento.name,
    status: evento.status,
    statusLabel: TOURNAMENT_STATUS_LABELS[evento.status],
    publicPath: publicEventoPath(evento.slug),
    draft: evento.status === "draft",
    ...(lock && { lockNotice: forKind(lock, "evento") }),
    ...(note && { finishedNote: `${note} ${FINISHED_LISTING_NOTE}` }),
  };
}

/**
 * The "Lista de eventos" row (issue 44). Outside the finished lock: its
 * "Editar" stays for the admin once the evento finished.
 */
function listingRow(
  panel: Panel | undefined,
  evento: EventoAdminRecord
): EditableRowModel {
  return {
    label: "Lista de eventos",
    value: evento.listed ? LISTED_LABEL : UNLISTED_LABEL,
    detail: evento.listed
      ? "Se ve en la página de eventos."
      : "Se ve solo con su link.",
    editName: "lista de eventos",
    edit: rowEdit(
      buttonState(eventoPermission(panel, LISTING, evento)),
      eventoListingPath(evento.slug),
      false
    ),
  };
}

/** One category in the "Categorías" card. */
export type CategoryRow = {
  id: number;
  href: string;
  name: string;
  /** "al mejor de 1 a 21 · 6 parejas". */
  detail: string;
};

/**
 * What the evento screen draws, built field by field from the evento and
 * never the record itself: an operator's view (issue 38) carries no
 * operator ids, no club id and none of the admin's sections.
 */
export type EventoView =
  | {
      screen: EventoScreen;
      /** "Dirección", "Nombre" and "Club", by the refined button rule. */
      rows: EditableRowModel[];
      /**
       * The "Parejas" card (issue 37): one row per category, in its order,
       * with its pair count, leading to the category's pairs.
       */
      pairs: CategorySummaryRow[];
      /** The "Partidos" row: every match of the evento, with two counts. */
      matches: MatchesSummaryRow;
      categories: CategoryRow[];
      /** What the "Categorías" card says while there is none. */
      categoriesEmpty?: string;
      /** "Agregar categoría": a link, or its reason when not now. */
      addCategory: ButtonState & { href: string };
      /**
       * Whether the screen draws the admin's sections ("Datos",
       * "Operadores", "Categorías"). An operator's screen (issue 38) has
       * only the pairs and the matches; its rows and categories are empty.
       */
      settings: boolean;
      /** The "Operadores" row with the count (the admin's only). */
      operators?: OperatorsRow;
      /**
       * The "Demora y aviso" row (issue 39): their state, a link to their
       * screen, for the admin and the assigned operators, in progress.
       */
      liveStatus?: LiveStatusRow;
      /**
       * The step forward (start, finish), enabled or disabled with the
       * reason, after the sections: the admin's only. None once
       * finished.
       */
      forward?: LifecycleButton;
      /** The step back ("Pasar a borrador"), a quiet row: the admin's only. */
      backward?: LifecycleButton[];
      notice?: EventoNotice;
    }
  | { failure: "load" };

/**
 * Loads the evento of the URL: `found`, or the page's answer when it is not
 * there (404 for the admin, 403 for anyone else), is not the user's (403:
 * `view-tournament`, with the assigned operators read in the same query)
 * or could not be read (503). As `loadTournament` (./tournaments.ts).
 */
async function loadEvento(
  options: EventoPageOptions,
  action: string
): Promise<
  | { found: EventoAdminRecord }
  | { found?: undefined; answer: PageResult<{ failure: "load" }> }
> {
  let found: EventoAdminRecord | undefined;
  try {
    found = await options.eventos.get(options.slug ?? "");
  } catch (error) {
    failed(options, action, error);
    return { answer: LOAD_FAILURE };
  }
  // Only the admin learns that a slug does not exist: an operator gets the
  // same 403 for a missing evento as for one that is not theirs or that
  // finished, so a draft's slug cannot be probed.
  if (!found) {
    return {
      answer:
        options.panel?.role === "admin" ? { kind: "not-found" } : FORBIDDEN,
    };
  }
  if (
    !eventoPermission(options.panel, { type: "view-tournament" }, found).allowed
  ) {
    return { answer: FORBIDDEN };
  }
  return { found };
}

const sum = (values: readonly number[]) =>
  values.reduce((total, value) => total + value, 0);

const categoryDetail = (category: EventoCategoryAdmin) =>
  `${category.scoring ? categoryScoringPhrase(category.scoring) : "Puntuación ilegible"} · ${pairsCountLabel(category.pairs)}`;

/**
 * An evento's screen: its pairs and matches, then, for the admin only, its
 * data card, its operators and its "Categorías" card. An assigned operator
 * (issue 38) sees an evento that is not finished, without the admin's
 * sections; anyone else gets 403.
 */
export async function eventoPage(
  options: EventoPageOptions
): Promise<PageResult<EventoView>> {
  if (!eventosAllowed(options.panel)) return FORBIDDEN;
  const loaded = await loadEvento(options, "screen (loading)");
  if (!loaded.found) return loaded.answer;
  const evento = loaded.found;
  const { panel } = options;
  const detailsHref = editEventoDetailsPath(evento.slug);
  const at = { slug: evento.slug, kind: "evento" } as const;
  // The admin's sections are not even built for an operator.
  const settings = eventoSettingsAllowed(panel);

  // The evento as the shared lifecycle and delay handlers read it; its
  // counts come with it, so the step costs no read of its own.
  const asTournament = eventoAsTournament(evento);
  const fixture = {
    pairs: sum(evento.categories.map(c => c.pairs)),
    matches: sum(evento.categories.map(c => c.matches)),
  };
  const forward = forwardAction(panel, asTournament, fixture);
  const liveStatus = liveStatusRow(panel, asTournament);
  const backward = backwardActions(panel, asTournament);

  return {
    kind: "render",
    status: 200,
    view: {
      screen: eventoScreen(evento, panel?.role),
      settings,
      ...(liveStatus && { liveStatus }),
      ...(forward && { forward }),
      ...(backward.length > 0 && { backward }),
      rows: !settings
        ? []
        : settingsRows("evento", panel, evento, [
            {
              label: "Nombre",
              value: evento.name,
              editName: "nombre",
              edit: { action: DETAILS, href: detailsHref },
            },
            {
              label: "Club",
              value: evento.clubName,
              editName: "club",
              edit: { action: DETAILS, href: detailsHref },
            },
            {
              label: "Dirección",
              value: publicEventoPath(evento.slug),
              detail: "Va en los códigos QR: no cambia.",
              editName: "dirección",
            },
          ]).concat(listingRow(panel, evento)),
      ...(settings && {
        operators: operatorsRow(panel, { ...evento, kind: "evento" }),
      }),
      pairs: evento.categories.map(category => ({
        id: String(category.id),
        name: category.name,
        countLabel: pairCountLabel(category.pairs),
        href: tournamentCategoryPath(at, String(category.id)),
      })),
      matches: matchesSummary(at, {
        total: sum(evento.categories.map(c => c.matches)),
        withoutResult: sum(evento.categories.map(c => c.matches - c.results)),
      }),
      categories: !settings
        ? []
        : evento.categories.map(category => ({
            id: category.id,
            href: categoryPath(evento.slug, category.id),
            name: category.name,
            detail: categoryDetail(category),
          })),
      ...(settings &&
        evento.categories.length === 0 && {
          categoriesEmpty: NO_CATEGORIES,
        }),
      addCategory: {
        ...buttonState(
          eventoPermission(panel, { type: "edit-evento-categories" }, evento)
        ),
        href: newCategoryPath(evento.slug),
      },
      notice: noticeIn(
        EVENTO_NOTICES,
        new URL(options.request.url).searchParams
      ),
    },
  };
}

// ---------------------------------------------------------------- details

export type EventoEditView<Values, Errors = TournamentFieldError> =
  | {
      evento: EventoAdminRecord;
      values: Values;
      errors: Errors[];
      clubs: ClubOption[];
      failure?: "save" | "changed";
      results?: ResultsWarning;
    }
  | { evento: EventoAdminRecord; refused: string }
  | { failure: "load" };

/** What an edit page's start answers instead of going on. */
type StartDone = PageResult<
  { evento: EventoAdminRecord; refused: string } | { failure: "load" }
>;

/**
 * The common start of an evento edit page: the section, the role's
 * permission before any read, the evento, and the refusal ("not now",
 * 409, with the reason) when the action does not apply to it now.
 */
async function startEventoEdit(
  options: EventoPageOptions,
  action: TournamentAction,
  what: string
): Promise<
  { done: StartDone } | { done?: undefined; evento: EventoAdminRecord }
> {
  if (!eventoSettingsAllowed(options.panel)) return { done: FORBIDDEN };
  const role = eventoPermission(options.panel, action);
  if (!role.allowed && role.kind === "never") return { done: FORBIDDEN };
  const loaded = await loadEvento(options, `${what} (loading)`);
  if (!loaded.found) return { done: loaded.answer };
  const evento = loaded.found;
  const permission = eventoPermission(options.panel, action, evento);
  if (!permission.allowed) {
    if (permission.kind === "never") return { done: FORBIDDEN };
    return {
      done: {
        kind: "render",
        status: 409,
        view: { evento, refused: permission.reason },
      },
    };
  }
  return { evento };
}

export type EventoDetailsValues = {
  name: string;
  clubId: string;
  listed: boolean;
};

/**
 * The name, club and listing (issue 44) of an evento; on POST, validates
 * and saves them. An unticked checkbox sends nothing: unlisted.
 */
export async function editEventoDetailsPage(
  options: EventoPageOptions
): Promise<PageResult<EventoEditView<EventoDetailsValues>>> {
  const start = await startEventoEdit(
    options,
    { type: "edit-tournament-details" },
    "details"
  );
  if (start.done) return start.done;
  const { evento } = start;

  let clubs: Club[];
  try {
    clubs = await options.clubs.list();
  } catch (error) {
    failed(options, "details (reading clubs)", error);
    return LOAD_FAILURE;
  }
  if (!isPost(options.request)) {
    return {
      kind: "render",
      status: 200,
      view: {
        evento,
        values: {
          name: evento.name,
          clubId: evento.clubId,
          listed: evento.listed,
        },
        errors: [],
        clubs: clubOptions(clubs),
      },
    };
  }

  const field = await readForm(options.request);
  const values = {
    name: field("name"),
    clubId: field("clubId"),
    listed: listedIn(field),
  };
  const render = (
    status: number,
    errors: TournamentFieldError[],
    failure?: "save" | "changed"
  ): PageResult<EventoEditView<EventoDetailsValues>> => ({
    kind: "render",
    status,
    view: { evento, values, errors, clubs: clubOptions(clubs), failure },
  });
  const validation = validateTournamentDetails(
    values,
    { clubIds: clubs.map(club => club.id), otherSlugs: [] },
    "evento"
  );
  if (!validation.ok) return render(422, validation.errors);

  let outcome: "updated" | "not-editable";
  try {
    outcome = await options.eventos.updateDetails({
      slug: evento.slug,
      ...validation.value,
      listed: values.listed,
    });
  } catch (error) {
    failed(options, "details", error);
    return render(503, [], "save");
  }
  if (outcome === "not-editable") return render(409, [], "changed");
  return {
    kind: "redirect",
    location: eventoNoticePath(evento.slug, "details"),
  };
}

// ---------------------------------------------------------------- listing

export type EventoListingView =
  | { evento: EventoAdminRecord; listed: boolean; failure?: "save" }
  | { evento: EventoAdminRecord; refused: string }
  | { failure: "load" };

/**
 * Whether `/eventos` lists the evento (issue 44): one checkbox, the
 * admin's, in any status, a finished evento included (owner, 2026-12-22).
 * On POST, saves it and goes back to the evento's screen.
 */
export async function eventoListingPage(
  options: EventoPageOptions
): Promise<PageResult<EventoListingView>> {
  const start = await startEventoEdit(options, LISTING, "listing");
  if (start.done) return start.done;
  const { evento } = start;
  if (!isPost(options.request)) {
    return {
      kind: "render",
      status: 200,
      view: { evento, listed: evento.listed },
    };
  }

  const listed = listedIn(await readForm(options.request));
  let outcome: "updated" | "not-found";
  try {
    outcome = await options.eventos.updateListing({
      slug: evento.slug,
      listed,
    });
  } catch (error) {
    failed(options, "listing", error);
    return {
      kind: "render",
      status: 503,
      view: { evento, listed, failure: "save" },
    };
  }
  if (outcome === "not-found") return { kind: "not-found" };
  return {
    kind: "redirect",
    location: eventoNoticePath(evento.slug, "listing"),
  };
}

// ---------------------------------------------------------------- categories

export type NewCategoryValues = {
  name: string;
  bestOf: string;
  targets: string[];
};

/** A new category of an evento: its name and scoring (one set to 21). */
export async function newEventoCategoryPage(
  options: EventoPageOptions
): Promise<PageResult<EventoEditView<NewCategoryValues, CategoryFieldError>>> {
  const start = await startEventoEdit(
    options,
    { type: "edit-evento-categories" },
    "new category"
  );
  if (start.done) return start.done;
  const { evento } = start;
  if (!isPost(options.request)) {
    return {
      kind: "render",
      status: 200,
      view: {
        evento,
        values: { name: "", ...scoringFormValues(EVENTO_DEFAULT_SCORING) },
        errors: [],
        clubs: [],
      },
    };
  }

  const field = await readForm(options.request);
  const values = { name: field("name"), ...readScoring(field) };
  const render = (
    status: number,
    errors: CategoryFieldError[],
    failure?: "save" | "changed"
  ): PageResult<EventoEditView<NewCategoryValues, CategoryFieldError>> => ({
    kind: "render",
    status,
    view: { evento, values, errors, clubs: [], failure },
  });
  const validation = validateNewCategory(values, {
    otherNames: evento.categories.map(category => category.name),
  });
  if (!validation.ok) return render(422, validation.errors);

  let outcome: "added" | "duplicate" | "not-editable";
  try {
    outcome = await options.eventos.addCategory({
      slug: evento.slug,
      ...validation.value,
    });
  } catch (error) {
    failed(options, "new category", error);
    return render(503, [], "save");
  }
  if (outcome === "duplicate") {
    return render(422, nameTaken());
  }
  if (outcome === "not-editable") return render(409, [], "changed");
  return {
    kind: "redirect",
    location: eventoNoticePath(evento.slug, "category-added"),
  };
}

const nameTaken = (): CategoryFieldError[] => [
  { field: "name", message: CATEGORY_MESSAGES.nameTaken },
];

/** The category of the URL in a loaded evento, or `undefined`. */
const categoryOf = (
  evento: EventoAdminRecord,
  options: EventoPageOptions
): EventoCategoryAdmin | undefined => {
  const id = options.categoryId ?? "";
  if (!/^\d{1,9}$/.test(id)) return undefined;
  return evento.categories.find(category => category.id === Number(id));
};

export type CategoryNotice =
  | "renamed"
  | "scoring"
  | "scoring-cleared"
  | "moved";

/** The category screen's fixed query keys, each the notice it asks for. */
const CATEGORY_NOTICES = {
  nombre: "renamed",
  puntuacion: "scoring",
  "resultados-borrados": "scoring-cleared",
  movida: "moved",
} as const satisfies Record<string, CategoryNotice>;

export const categoryNoticePath = (
  slug: string,
  id: number,
  notice: CategoryNotice
) => noticePath(categoryPath(slug, id), CATEGORY_NOTICES, notice);

/** A move of the category, up or down, when it has a neighbor that way. */
export type CategoryMove = {
  direction: MoveDirection;
  label: string;
  href: string;
};

export type CategoryView =
  | {
      evento: EventoAdminRecord;
      screen: EventoScreen;
      category: EventoCategoryAdmin;
      /** "Nombre" and "Puntuación", by the refined button rule. */
      rows: EditableRowModel[];
      /** "2 de 3". */
      position: string;
      /** Up and down while the categories may change, at the ends only one. */
      moves: CategoryMove[];
      /** Why the order cannot change now, when it cannot. */
      orderReason?: string;
      /** "Quitar categoría": a link, or its reason when not now. */
      remove: ButtonState & { href: string };
      notice?: CategoryNotice;
    }
  | { failure: "load" };

/** The facts of a category: "2 parejas · 3 partidos (1 con resultado)". */
export function fixtureLabel(category: EventoCategoryAdmin): string {
  const matches =
    category.matches === 1 ? "1 partido" : `${category.matches} partidos`;
  const results =
    category.results === 0
      ? ""
      : category.results === 1
        ? " (1 con resultado)"
        : ` (${category.results} con resultado)`;
  return `${pairsCountLabel(category.pairs)} · ${matches}${results}`;
}

/** A category's screen: its name, scoring and order, and its removal. */
export async function eventoCategoryPage(
  options: EventoPageOptions
): Promise<PageResult<CategoryView>> {
  if (!eventoSettingsAllowed(options.panel)) return FORBIDDEN;
  const loaded = await loadEvento(options, "category (loading)");
  if (!loaded.found) return loaded.answer;
  const evento = loaded.found;
  const category = categoryOf(evento, options);
  if (!category) return { kind: "not-found" };
  const { panel } = options;
  const categories = eventoPermission(
    panel,
    { type: "edit-evento-categories" },
    evento
  );
  const summary = category.scoring && scoringSummary(category.scoring);
  const index = evento.categories.indexOf(category);
  const total = evento.categories.length;
  const neighbors = (["up", "down"] as const).filter(direction =>
    moveNeighbor(evento.categories, category.id, direction)
  );
  const removable: Permission =
    categories.allowed && (category.pairs > 0 || category.matches > 0)
      ? { allowed: false, kind: "not-now", reason: CATEGORY_REASONS.hasFixture }
      : categories;

  return {
    kind: "render",
    status: 200,
    view: {
      evento,
      screen: eventoScreen(evento),
      category,
      // Each row says its own reason, also once the evento finished
      // (issue 36: the row's "Editar" disabled, with the reason).
      rows: settingsRows(
        "evento",
        panel,
        evento,
        [
          {
            label: "Nombre",
            value: category.name,
            editName: "nombre de la categoría",
            edit: {
              action: { type: "edit-evento-categories" },
              href: renameCategoryPath(evento.slug, category.id),
            },
          },
          {
            label: "Puntuación",
            value: summary?.sets ?? EVENTO_FAILURES.scoringUnreadable,
            ...(summary && { detail: `Tantos: ${summary.targets}` }),
            editName: "puntuación",
            edit: {
              action: { type: "edit-tournament-scoring" },
              href: categoryScoringPath(evento.slug, category.id),
            },
          },
          {
            label: "Cargado",
            value: fixtureLabel(category),
            editName: "parejas y partidos",
          },
        ],
        "row"
      ),
      position: `${index + 1} de ${total}`,
      moves: categories.allowed
        ? neighbors.map(direction => ({
            direction,
            label: direction === "up" ? "Subir" : "Bajar",
            href: moveCategoryPath(evento.slug, category.id),
          }))
        : [],
      ...(!categories.allowed &&
        categories.kind === "not-now" && { orderReason: categories.reason }),
      remove: {
        ...buttonState(removable),
        href: removeCategoryPath(evento.slug, category.id),
      },
      notice: noticeIn(
        CATEGORY_NOTICES,
        new URL(options.request.url).searchParams
      ),
    },
  };
}

/** A category edit page's start: the evento's, then the category. */
async function startCategoryEdit(
  options: EventoPageOptions,
  action: TournamentAction,
  what: string
): Promise<
  | { done: StartDone }
  | {
      done?: undefined;
      evento: EventoAdminRecord;
      category: EventoCategoryAdmin;
    }
> {
  const start = await startEventoEdit(options, action, what);
  if (start.done) return start;
  const category = categoryOf(start.evento, options);
  if (!category) return { done: { kind: "not-found" } };
  return { evento: start.evento, category };
}

export type CategoryEditView<Values> = EventoEditView<
  Values,
  CategoryFieldError
> & { category?: EventoCategoryAdmin };

/** A category's name; on POST, validates and saves it. */
export async function renameEventoCategoryPage(
  options: EventoPageOptions
): Promise<PageResult<CategoryEditView<{ name: string }>>> {
  const start = await startCategoryEdit(
    options,
    { type: "edit-evento-categories" },
    "rename category"
  );
  if (start.done) return start.done;
  const { evento, category } = start;
  if (!isPost(options.request)) {
    return {
      kind: "render",
      status: 200,
      view: {
        evento,
        category,
        values: { name: category.name },
        errors: [],
        clubs: [],
      },
    };
  }

  const field = await readForm(options.request);
  const values = { name: field("name") };
  const render = (
    status: number,
    errors: CategoryFieldError[],
    failure?: "save" | "changed"
  ): PageResult<CategoryEditView<{ name: string }>> => ({
    kind: "render",
    status,
    view: { evento, category, values, errors, clubs: [], failure },
  });
  const validation = validateCategoryName(
    values.name,
    evento.categories
      .filter(other => other.id !== category.id)
      .map(other => other.name)
  );
  if (!validation.ok) return render(422, validation.errors);
  if (validation.value === category.name) {
    return {
      kind: "redirect",
      location: categoryNoticePath(evento.slug, category.id, "renamed"),
    };
  }

  let outcome: "renamed" | "duplicate" | "not-editable";
  try {
    outcome = await options.eventos.renameCategory({
      slug: evento.slug,
      categoryId: category.id,
      name: validation.value,
    });
  } catch (error) {
    failed(options, "rename category", error);
    return render(503, [], "save");
  }
  if (outcome === "duplicate") return render(422, nameTaken());
  if (outcome === "not-editable") return render(409, [], "changed");
  return {
    kind: "redirect",
    location: categoryNoticePath(evento.slug, category.id, "renamed"),
  };
}

export type CategoryScoringValues = { bestOf: string; targets: string[] };

/**
 * A category's scoring; on POST, the shared issue 25 save
 * (./scoring-change.ts) on that category: only in a draft, and with
 * results, behind the warning and the confirmation of their count. Only
 * the category's own results go.
 */
export async function eventoCategoryScoringPage(
  options: EventoPageOptions
): Promise<PageResult<CategoryEditView<CategoryScoringValues>>> {
  const action = { type: "edit-tournament-scoring" } as const;
  const start = await startCategoryEdit(options, action, "category scoring");
  if (start.done) return start.done;
  const { evento, category } = start;
  const results = category.results;
  const warning = (problem?: ResultsWarning["problem"], count = results) =>
    count > 0 ? { results: { count, ...(problem && { problem }) } } : {};

  if (!isPost(options.request)) {
    return {
      kind: "render",
      status: 200,
      view: {
        evento,
        category,
        values: scoringFormValues(category.scoring ?? EVENTO_DEFAULT_SCORING),
        errors: [],
        clubs: [],
        ...warning(),
      },
    };
  }

  const field = await readForm(options.request);
  const values = readScoring(field);
  const render = (
    status: number,
    errors: CategoryFieldError[],
    extra: { failure?: "save" | "changed"; results?: ResultsWarning } = {}
  ): PageResult<CategoryEditView<CategoryScoringValues>> => ({
    kind: "render",
    status,
    view: {
      evento,
      category,
      values,
      errors,
      clubs: [],
      ...warning(),
      ...extra,
    },
  });
  const saved = (notice: CategoryNotice): PageResult<never> => ({
    kind: "redirect",
    location: categoryNoticePath(evento.slug, category.id, notice),
  });
  const userId = options.panel?.user.id ?? "";

  const outcome = await submitScoring<StartDone>({
    field,
    current: category.scoring,
    results,
    write: (scoring, expectedResults) =>
      options.eventos.updateCategoryScoring({
        slug: evento.slug,
        categoryId: category.id,
        scoring,
        expectedResults,
        updatedBy: userId,
      }),
    async recheck() {
      const again = await startCategoryEdit(
        options,
        action,
        "category scoring"
      );
      if (again.done) return { done: again.done };
      return { results: again.category.results };
    },
    failed: (step, error) =>
      log(options)(
        `Eventos admin: category scoring (${step}) of ${evento.slug}/${category.id} failed (${errorKind(error)}).`
      ),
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
      if (outcome.deleted === 0) return saved("scoring");
      log(options)(
        `Eventos admin: scoring-cleared slug=${evento.slug} category=${category.id} deleted=${outcome.deleted} user=${userId}`
      );
      return saved("scoring-cleared");
    case "refused":
      return outcome.done;
    case "results-changed":
      return render(409, [], {
        ...warning("changed", outcome.count),
        ...(outcome.count === 0 && { results: undefined, failure: "changed" }),
      });
    case "changed":
      return render(409, [], { failure: "changed" });
  }
}

/** The posted field of a move: `subir` or `bajar`. */
export const MOVE_FIELD = "direccion";
const MOVES: Record<string, MoveDirection> = { subir: "up", bajar: "down" };

/**
 * Moves a category up or down (POST only; a GET goes back to the
 * category): it trades places with its neighbor, while the order is still
 * the one read.
 */
export async function moveEventoCategoryPage(
  options: EventoPageOptions
): Promise<PageResult<CategoryEditView<never>>> {
  const start = await startCategoryEdit(
    options,
    { type: "edit-evento-categories" },
    "move category"
  );
  if (start.done) return start.done;
  const { evento, category } = start;
  const back = (notice?: CategoryNotice): PageResult<never> => ({
    kind: "redirect",
    location: notice
      ? categoryNoticePath(evento.slug, category.id, notice)
      : categoryPath(evento.slug, category.id),
  });
  if (!isPost(options.request)) return back();

  const field = await readForm(options.request);
  const direction = MOVES[field(MOVE_FIELD)];
  const neighbor =
    direction && moveNeighbor(evento.categories, category.id, direction);
  // At an end already (a double tap): nothing to move.
  if (!neighbor) return back();
  const order = evento.categories.map(other =>
    other.id === category.id
      ? neighbor.id
      : other.id === neighbor.id
        ? category.id
        : other.id
  );

  let outcome: "reordered" | "not-editable";
  try {
    outcome = await options.eventos.reorderCategories({
      slug: evento.slug,
      expected: evento.categories.map(({ id, sortOrder }) => ({
        id,
        sortOrder,
      })),
      order,
    });
  } catch (error) {
    failed(options, "move category", error);
    return {
      kind: "render",
      status: 503,
      view: { evento, refused: EVENTO_FAILURES.save },
    };
  }
  if (outcome === "not-editable") {
    return {
      kind: "render",
      status: 409,
      view: { evento, refused: EVENTO_FAILURES.changed },
    };
  }
  return back("moved");
}

/** The confirmation of a category's removal. */
export type RemoveCategoryView =
  | { evento: EventoAdminRecord; category: EventoCategoryAdmin }
  | { evento: EventoAdminRecord; refused: string }
  | { failure: "load" };

/**
 * Removes a category with no pair and no match, from a draft: GET asks for
 * the confirmation, POST removes it and goes back to the evento.
 */
export async function removeEventoCategoryPage(
  options: EventoPageOptions
): Promise<PageResult<RemoveCategoryView>> {
  const start = await startCategoryEdit(
    options,
    { type: "edit-evento-categories" },
    "remove category"
  );
  if (start.done) return start.done;
  const { evento, category } = start;
  const refused = (status: number, reason: string) => ({
    kind: "render" as const,
    status,
    view: { evento, refused: reason },
  });
  if (category.pairs > 0 || category.matches > 0) {
    return refused(409, CATEGORY_REASONS.hasFixture);
  }
  if (!isPost(options.request)) {
    return { kind: "render", status: 200, view: { evento, category } };
  }

  let outcome: "removed" | "not-removable";
  try {
    outcome = await options.eventos.removeCategory({
      slug: evento.slug,
      categoryId: category.id,
    });
  } catch (error) {
    failed(options, "remove category", error);
    return refused(503, EVENTO_FAILURES.save);
  }
  if (outcome === "not-removable") return refused(409, EVENTO_FAILURES.changed);
  return {
    kind: "redirect",
    location: eventoNoticePath(evento.slug, "category-removed"),
  };
}

// ---------------------------------------------------------------- routes

/**
 * The admin's own evento pages (run through `eventoRoute`), by route
 * pattern, with the handler each must call. A test finds the routes in
 * src/pages and holds each to this list, and calls every handler as an
 * operator: each answers 403 before any read.
 */
export const EVENTO_ROUTE_HANDLERS = {
  "/admin/eventos/nuevo": newEventoPage,
  "/admin/eventos/[slug]/editar": editEventoDetailsPage,
  "/admin/eventos/[slug]/lista": eventoListingPage,
  "/admin/eventos/[slug]/categorias/nueva": newEventoCategoryPage,
  "/admin/eventos/[slug]/categorias/[category]": eventoCategoryPage,
  "/admin/eventos/[slug]/categorias/[category]/nombre":
    renameEventoCategoryPage,
  "/admin/eventos/[slug]/categorias/[category]/puntuacion":
    eventoCategoryScoringPage,
  "/admin/eventos/[slug]/categorias/[category]/mover": moveEventoCategoryPage,
  "/admin/eventos/[slug]/categorias/[category]/quitar":
    removeEventoCategoryPage,
} as const satisfies Record<
  string,
  (options: EventoPageOptions) => Promise<PageResult<unknown>>
>;

/**
 * The evento pages both roles open (run through `eventoViewRoute`): the
 * Eventos list and an evento's screen (issue 38).
 */
export const EVENTO_VIEW_ROUTE_HANDLERS = {
  "/admin/eventos": eventoListPage,
  "/admin/eventos/[slug]": eventoPage,
} as const satisfies Record<
  string,
  (options: EventoPageOptions) => Promise<PageResult<unknown>>
>;
