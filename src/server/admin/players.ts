import { isoYear } from "../../domain/archived-tournament";
import { categorySlug } from "../../domain/categories";
import { categoryOn, positionIn } from "../../domain/player-official";
import {
  latestCategoryRow,
  confirmationParagraphs,
  planOfficialChange,
  positionRowIn,
  type CategoryOption,
  type OfficialField,
  type OfficialInput,
  type PositionValue,
} from "../../domain/player-official-change";
import {
  PLAYER_MESSAGES,
  validateNewPlayer,
  validatePlayerChanges,
  type ExistingPlayer,
  type PlayerFieldError,
  type PlayerInput,
} from "../../domain/player-validation";
import { slugify } from "../../domain/slug";
import type {
  CategoryRepository,
  Club,
  ClubRepository,
  PlayerAdminRepository,
  PlayerListEntry,
  PlayerOfficialRows,
  PlayerRecord,
} from "../../data/repositories/types";
import type { ArchivePlayerProblems } from "../public/archive-player-problems";
import type { PageResult } from "./clubs";

// Request handling for the players admin pages (src/pages/admin/jugadores/).
// Each handler takes the request and returns what the page must do: render
// a view, redirect after a successful save (POST, redirect, GET), or answer
// 404. Only POST ever writes; GET (and any other method) only reads. The
// pages are thin templates over these, so the rules are unit-tested here.
//
// Players are never deleted, and a player's slug never changes: on create
// it is derived from the name, on edit it comes from the URL.
//
// The official category and position are two more fields of the form
// (owner decision, 2026-12-08); the history rows behind them are planned by
// `planOfficialChange` (a category change is dated today) and written with
// the player in one batch. A change of either needs a confirmation: a
// dialog with JavaScript, otherwise a confirmation page the server answers
// with. There is no history screen: older rows are corrected by hand.

export const PLAYERS_PATH = "/admin/jugadores";
export const NEW_PLAYER_PATH = `${PLAYERS_PATH}/nuevo`;
export const editPlayerPath = (slug: string) =>
  `${PLAYERS_PATH}/${encodeURIComponent(slug)}/editar`;

export const PLAYER_FAILURES = {
  load: "No pudimos cargar los jugadores. Revisá tu conexión y volvé a intentar.",
  save: "No pudimos guardar. Lo que escribiste sigue en el formulario: revisá tu conexión y volvé a tocar el botón para guardar.",
} as const;

/** A club the form offers. */
export type ClubOption = Pick<Club, "id" | "name">;

/**
 * Values a player form shows, as typed: `clubId` is `""` for no club, and
 * `categoryId` and `position` are `""` for none. On create, `slug` is the
 * slug derived from the typed name (a preview).
 */
export type PlayerFormValues = PlayerInput & OfficialInput & { slug: string };

/** An error of a player form field, official fields included. */
export type PlayerFormError = Omit<PlayerFieldError, "field"> & {
  field: PlayerFieldError["field"] | OfficialField;
};

/**
 * The latest category and the position in effect this year, as the edit
 * form loads them (`""` for none).
 */
export type PlayerOfficialCurrent = {
  categoryId: string;
  position: string;
};

/** What a player form shows: values, club options, errors and a failure. */
export type PlayerFormView = {
  values: PlayerFormValues;
  /** The clubs to choose from, by name. Empty if they could not be read. */
  clubs: ClubOption[];
  /** The categories, highest first. Empty if they could not be read. */
  categories: CategoryOption[];
  /** Edit only: what the form loaded with. */
  current?: PlayerOfficialCurrent;
  /**
   * Edit only: the player's stored rows, so the confirmation dialog plans
   * the save with the same rules as the server.
   */
  rows?: PlayerOfficialRows;
  /** Today in Mendoza, `YYYY-MM-DD`. */
  today: string;
  /** This year in Mendoza: a position change is written for it. */
  year: number;
  errors: PlayerFormError[];
  /**
   * Set when a save changes the category or the position and was not
   * confirmed: the confirmation paragraphs. The page then asks first.
   */
  confirm?: string[];
  /**
   * Set when the database failed. `"save"`: the form keeps the values and
   * the user can submit again. `"load"`: the form could not be prepared, so
   * there is no form, only a way to retry.
   */
  failure?: keyof typeof PLAYER_FAILURES;
};

type Logger = (message: string) => void;

// eslint-disable-next-line no-console -- server log, read in Workers Logs
const defaultLog: Logger = message => console.error(message);

/** Logs a failure without its message, which may hold data or internals. */
function logFailure(log: Logger, action: string, error: unknown) {
  log(
    `Players admin: ${action} failed (${error instanceof Error ? error.name : "unknown error"}).`
  );
}

type Deps = {
  players: PlayerAdminRepository;
  clubs: Pick<ClubRepository, "list">;
  categories: Pick<CategoryRepository, "list">;
  log?: Logger;
  /** Today in Mendoza; defaults to the real date. */
  today?: string;
};

type PostedForm = {
  form: PlayerInput & OfficialInput;
  /** `confirmar=1`: the category or position change was confirmed. */
  confirmed: boolean;
  /** `volver=1`: back from the confirmation page, without saving. */
  back: boolean;
  /**
   * `hoy`: the day (Mendoza) the confirmed plan was made on. Only compared
   * with today, never written.
   */
  planDay: string;
};

/**
 * The fields posted by a player form. Any posted `slug` is ignored: on
 * create the slug is derived from the name, on edit it comes from the URL.
 */
async function readForm(request: Request): Promise<PostedForm> {
  let form: FormData | undefined;
  try {
    form = await request.formData();
  } catch {
    // Not a form submission: validate it as an empty form.
  }
  const text = (name: string) => {
    const value = form?.get(name);
    return typeof value === "string" ? value : "";
  };
  return {
    form: {
      name: text("name"),
      clubId: text("clubId"),
      categoryId: text("categoryId"),
      position: text("position"),
    },
    confirmed: text("confirmar") === "1",
    back: text("volver") === "1",
    planDay: text("hoy"),
  };
}

const isPost = (request: Request) => request.method.toUpperCase() === "POST";

/** Clubs as form options, ordered by name. */
async function clubOptions(clubs: Deps["clubs"]): Promise<ClubOption[]> {
  return (await clubs.list())
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

const asExisting = (players: readonly PlayerListEntry[]): ExistingPlayer[] =>
  players.map(({ slug, name }) => ({ slug, name }));

/** Today in Mendoza, as `YYYY-MM-DD`. */
export function mendozaToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Mendoza",
  }).format(now);
}

// ---------------------------------------------------------------- list

/** A row of the players list. */
export type PlayerListItem = {
  slug: string;
  /** The player's name, under the field name `filterPlayers` reads. */
  nombreOficial: string;
  clubName?: string;
  /** The official category in effect today, by name. */
  categoria?: string;
  /**
   * That category's id (`categorySlug` of the name, as stored ids are), the
   * key of the category filter.
   */
  categoryId?: string;
  /** The position for this year (the latest earlier year carries forward). */
  posicion?: PositionValue;
};

/**
 * The archive player check on the list (players below their official
 * category in a finished tournament): the tournaments with problems, or
 * `failed` when the check could not run. Absent when there is no problem.
 */
export type ArchiveCheckView =
  | { kind: "problems"; tournaments: ArchivePlayerProblems[] }
  | { kind: "failed" };

export type PlayerListView =
  | {
      players: PlayerListItem[];
      /**
       * The categories, highest first (`sort_order`), for the filter. Empty
       * if they could not be read: the list still shows.
       */
      categories: Pick<CategoryOption, "id" | "name">[];
      savedSlug?: string;
      createdSlug?: string;
      archiveCheck?: ArchiveCheckView;
    }
  | { failure: "load" };

/**
 * Runs the archive check, if any. Its failure never fails the list: the page
 * says the check could not run.
 */
async function runArchiveCheck(
  check: (() => Promise<ArchivePlayerProblems[]>) | undefined,
  log: Logger
): Promise<ArchiveCheckView | undefined> {
  if (!check) return undefined;
  try {
    const tournaments = await check();
    return tournaments.length > 0
      ? { kind: "problems", tournaments }
      : undefined;
  } catch (error) {
    logFailure(log, "archive check", error);
    return { kind: "failed" };
  }
}

/**
 * The categories the list filter offers. Their failure never fails the
 * list: the filter then offers only "Todas" and "Sin cargar".
 */
async function listCategories(
  categories: Pick<CategoryRepository, "list">,
  log: Logger
): Promise<CategoryOption[]> {
  try {
    return await categoryOptions(categories);
  } catch (error) {
    logFailure(log, "category list", error);
    return [];
  }
}

/**
 * The list of players by name, with their club and the category in effect on
 * `today`, a confirmation after a save, and the archived pairs that break the
 * below-category diagnostic (`archiveCheck`; during the recess no other page
 * shows it).
 * Never writes.
 */
export async function playerListPage(options: {
  url: URL;
  players: Pick<PlayerAdminRepository, "list">;
  clubs: Pick<ClubRepository, "list">;
  categories: Pick<CategoryRepository, "list">;
  /** The archive player check (`listArchivePlayerProblems` on D1). */
  archiveCheck?: () => Promise<ArchivePlayerProblems[]>;
  today?: string;
  log?: Logger;
}): Promise<PageResult<PlayerListView>> {
  const { url, today = mendozaToday(), log = defaultLog } = options;
  let players: PlayerListEntry[];
  let clubs: Club[];
  let categories: CategoryOption[];
  let archiveCheck: ArchiveCheckView | undefined;
  try {
    [players, clubs, categories, archiveCheck] = await Promise.all([
      options.players.list(),
      options.clubs.list(),
      listCategories(options.categories, log),
      runArchiveCheck(options.archiveCheck, log),
    ]);
  } catch (error) {
    logFailure(log, "list", error);
    return { kind: "render", status: 503, view: { failure: "load" } };
  }

  const clubNames = new Map(clubs.map(club => [club.id, club.name]));
  const items = players.map(player => {
    const categoria = categoryOn(player, today)?.categoria;
    return {
      slug: player.slug,
      nombreOficial: player.name,
      clubName: player.clubId ? clubNames.get(player.clubId) : undefined,
      categoria,
      categoryId: categoria === undefined ? undefined : categorySlug(categoria),
      posicion: positionIn(player, isoYear(today))?.posicion,
    };
  });
  // The confirmation names a player only if they exist, so a crafted link
  // cannot make the page claim something was saved.
  const known = (slug: string | null) =>
    slug && players.some(player => player.slug === slug) ? slug : undefined;
  return {
    kind: "render",
    status: 200,
    view: {
      players: items,
      categories: categories.map(({ id, name }) => ({ id, name })),
      createdSlug: known(url.searchParams.get("creado")),
      savedSlug: known(url.searchParams.get("guardado")),
      archiveCheck,
    },
  };
}

// ---------------------------------------------------------------- forms

/** What the official fields offer and how the form was loaded. */
type OfficialContext = {
  categories: CategoryOption[];
  /** The player's stored rows; empty for a new player. */
  rows: PlayerOfficialRows;
};

const NO_ROWS: PlayerOfficialRows = { categories: [], positions: [] };

/**
 * The latest category row and the position in effect this year, as the edit
 * form preselects them (`""` for none). The latest row is the one a save
 * changes (see `planOfficialChange`); it is also the one in effect today,
 * unless imported data dates it after today.
 */
function currentOfficial(
  rows: PlayerOfficialRows,
  today: string
): PlayerOfficialCurrent {
  const category = latestCategoryRow(rows.categories);
  const position = positionRowIn(rows.positions, isoYear(today));
  return {
    categoryId: category?.categoryId ?? "",
    position: position?.position ?? "",
  };
}

/** Categories as form options, highest first (`sort_order`). */
async function categoryOptions(
  categories: Deps["categories"]
): Promise<CategoryOption[]> {
  return (await categories.list())
    .map(({ id, name, sortOrder }) => ({ id, name, sortOrder }))
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

/** A form view with no errors, failure or confirmation. */
function formView(
  values: PlayerFormValues,
  clubs: ClubOption[],
  official: OfficialContext | undefined,
  today: string,
  withCurrent: boolean
): PlayerFormView {
  return {
    values,
    clubs,
    categories: official?.categories ?? [],
    ...(withCurrent &&
      official && {
        current: currentOfficial(official.rows, today),
        rows: official.rows,
      }),
    today,
    year: isoYear(today),
    errors: [],
  };
}

/** The empty new-player form. */
const emptyValues = (): PlayerFormValues => ({
  slug: "",
  name: "",
  clubId: "",
  categoryId: "",
  position: "",
});

// ---------------------------------------------------------------- create

/**
 * The new-player form; on POST, validates and creates the player, with the
 * slug derived from the name, and their first category and position when
 * chosen (no confirmation: there is no history to change yet). A name
 * another player already has is refused.
 */
export async function newPlayerPage(
  options: Deps & { request: Request }
): Promise<PageResult<PlayerFormView>> {
  const {
    request,
    players,
    log = defaultLog,
    today = mendozaToday(),
  } = options;

  if (!isPost(request)) {
    try {
      const [clubs, categories] = await Promise.all([
        clubOptions(options.clubs),
        categoryOptions(options.categories),
      ]);
      return {
        kind: "render",
        status: 200,
        view: formView(
          emptyValues(),
          clubs,
          { categories, rows: NO_ROWS },
          today,
          false
        ),
      };
    } catch (error) {
      logFailure(log, "create (loading clubs)", error);
      return {
        kind: "render",
        status: 503,
        view: {
          ...formView(emptyValues(), [], undefined, today, false),
          failure: "load",
        },
      };
    }
  }

  const { form } = await readForm(request);
  const values = { ...form, slug: slugify(form.name) };
  let clubs: ClubOption[] = [];
  let categories: CategoryOption[] = [];
  const view = (): PlayerFormView =>
    formView(values, clubs, { categories, rows: NO_ROWS }, today, false);
  const failed = (
    error: unknown,
    action: string
  ): PageResult<PlayerFormView> => {
    logFailure(log, action, error);
    return {
      kind: "render",
      status: 503,
      view: { ...view(), failure: "save" },
    };
  };

  let existing: PlayerListEntry[];
  try {
    [existing, clubs, categories] = await Promise.all([
      players.list(),
      clubOptions(options.clubs),
      categoryOptions(options.categories),
    ]);
  } catch (error) {
    return failed(error, "create (reading players)");
  }

  const validation = validateNewPlayer(form, {
    players: asExisting(existing),
    clubIds: clubs.map(club => club.id),
  });
  const plan = planOfficialChange(form, {
    categories,
    history: [],
    positions: [],
    today,
  });
  const errors = [
    ...(validation.ok ? [] : validation.errors),
    ...(plan.ok ? [] : plan.errors),
  ];
  if (!validation.ok || !plan.ok) {
    return { kind: "render", status: 422, view: { ...view(), errors } };
  }

  let outcome: "created" | "duplicate";
  try {
    outcome = await players.create(validation.value, plan.writes);
  } catch (error) {
    return failed(error, "create");
  }
  if (outcome === "duplicate") {
    // Someone saved the same name between our check and the insert.
    let winner: PlayerRecord | undefined;
    try {
      winner = await players.get(validation.value.slug);
    } catch (error) {
      logFailure(log, "create (reading the duplicate)", error);
    }
    const error: PlayerFormError = {
      field: "name",
      message: PLAYER_MESSAGES.nameTaken,
      ...(winner && { existing: { slug: winner.slug, name: winner.name } }),
    };
    return {
      kind: "render",
      status: 422,
      view: { ...view(), errors: [error] },
    };
  }
  return {
    kind: "redirect",
    location: `${PLAYERS_PATH}?creado=${encodeURIComponent(validation.value.slug)}`,
  };
}

// ---------------------------------------------------------------- edit

/**
 * The edit form of the player `slug`, filled with their stored name and
 * club, their latest category, and the position in effect this year.
 * Never writes.
 */
export async function playerFormPage(
  options: Deps & { slug: string }
): Promise<PageResult<PlayerFormView>> {
  const { slug, players, log = defaultLog, today = mendozaToday() } = options;
  let player: PlayerRecord | undefined;
  let rows: PlayerOfficialRows | undefined;
  let clubs: ClubOption[];
  let categories: CategoryOption[];
  try {
    [player, rows, clubs, categories] = await Promise.all([
      players.get(slug),
      players.official(slug),
      clubOptions(options.clubs),
      categoryOptions(options.categories),
    ]);
  } catch (error) {
    logFailure(log, "edit (loading)", error);
    return {
      kind: "render",
      status: 503,
      view: {
        ...formView({ ...emptyValues(), slug }, [], undefined, today, false),
        failure: "load",
      },
    };
  }
  if (!player || !rows) return { kind: "not-found" };
  const current = currentOfficial(rows, today);
  return {
    kind: "render",
    status: 200,
    view: formView(
      {
        slug,
        name: player.name,
        clubId: player.clubId ?? "",
        categoryId: current.categoryId,
        position: current.position,
      },
      clubs,
      { categories, rows },
      today,
      true
    ),
  };
}

/**
 * The edit form of the player `slug`; on POST, validates and saves their
 * name, club, category and position in one batch. A change of category or
 * position needs `confirmar=1` with `hoy` on today (the dialog, or the
 * confirmation page that answers a save without it); `volver=1` goes back to the form, keeping
 * what was typed, without saving. The slug comes from the URL only and
 * never changes; a `slug` field in the form is ignored.
 */
export async function editPlayerPage(
  options: Deps & { request: Request; slug: string }
): Promise<PageResult<PlayerFormView>> {
  const {
    request,
    slug,
    players,
    log = defaultLog,
    today = mendozaToday(),
  } = options;

  if (!isPost(request)) return playerFormPage(options);

  const { form, confirmed, back, planDay } = await readForm(request);
  const values = { ...form, slug };
  let clubs: ClubOption[] = [];
  // Filled once the player's rows are read; the form shows them from then on.
  const loaded: { official?: OfficialContext } = {};
  const view = (): PlayerFormView =>
    formView(values, clubs, loaded.official, today, true);
  const failedSave = (
    error: unknown,
    action: string
  ): PageResult<PlayerFormView> => {
    logFailure(log, action, error);
    return {
      kind: "render",
      status: 503,
      view: { ...view(), failure: "save" },
    };
  };

  let existing: PlayerListEntry[];
  let rows: PlayerOfficialRows | undefined;
  let categories: CategoryOption[];
  try {
    [existing, rows, clubs, categories] = await Promise.all([
      players.list(),
      players.official(slug),
      clubOptions(options.clubs),
      categoryOptions(options.categories),
    ]);
  } catch (error) {
    return failedSave(error, "update (loading)");
  }
  // A player who does not exist is a 404, whatever the form holds.
  if (!rows || !existing.some(player => player.slug === slug)) {
    return { kind: "not-found" };
  }
  loaded.official = { categories, rows };

  const validation = validatePlayerChanges(form, {
    slug,
    players: asExisting(existing),
    clubIds: clubs.map(club => club.id),
  });
  const plan = planOfficialChange(form, {
    categories,
    history: rows.categories,
    positions: rows.positions,
    today,
  });
  if (!validation.ok || !plan.ok) {
    const errors = [
      ...(validation.ok ? [] : validation.errors),
      ...(plan.ok ? [] : plan.errors),
    ];
    return { kind: "render", status: 422, view: { ...view(), errors } };
  }

  // "Volver" on the confirmation page: back to the form, nothing saved.
  if (back) return { kind: "render", status: 200, view: view() };

  const changes = plan.changes;
  // A confirmation holds only for the day its plan was made on: after
  // midnight the same form can plan other writes (a same-day undo becomes
  // a new row, a position lands in another year). Then nothing is written
  // and the confirmation is asked again from today's plan.
  const confirmedToday = confirmed && planDay === today;
  if ((changes.category || changes.position) && !confirmedToday) {
    return {
      kind: "render",
      status: 200,
      view: { ...view(), confirm: confirmationParagraphs(changes, categories) },
    };
  }

  let outcome: "updated" | "not-found";
  try {
    // Read, plan, write: two admins saving the same player at the same
    // moment could each plan from the rows before the other's save. That is
    // acceptable with a single admin; the primary keys still refuse a
    // duplicate date or year, and the batch then writes nothing.
    outcome = await players.update({ slug, ...validation.value }, plan.writes);
  } catch (error) {
    return failedSave(error, "update");
  }
  // Players are never deleted, so this should not happen; answer 404 if it does.
  if (outcome === "not-found") return { kind: "not-found" };
  return {
    kind: "redirect",
    location: `${PLAYERS_PATH}?guardado=${encodeURIComponent(slug)}`,
  };
}
