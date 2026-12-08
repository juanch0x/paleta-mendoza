import type { CategoryChange } from "../../domain/categories";
import { categoryHistory } from "../../domain/player-official";
import {
  CATEGORY_ENTRY_MESSAGES,
  displayDate,
  POSITION_MESSAGES,
  validateCategoryEntry,
  validateCategoryEntryDelete,
  validatePositionEntry,
  type CategoryChoice,
  type CategoryEntry,
  type CategoryEntryField,
  type FieldError,
  type PositionEntry,
  type PositionField,
  type PositionInput,
} from "../../domain/player-validation";
import type {
  Category,
  CategoryRepository,
  PlayerAdminRepository,
  PlayerHistory,
  PlayerHistoryRepository,
} from "../../data/repositories/types";
import type { PageResult } from "./clubs";
import { editPlayerPath, PLAYERS_PATH } from "./players";

// Request handling for a player's category history and positions, edited
// on the player's edit page (src/pages/admin/jugadores/[slug]/). Same
// pattern as the player form: each handler takes the request and returns
// what the page must do. Only POST writes, and every successful write
// redirects (303) back to the edit page with a saved notice. GET never
// writes: a GET of a write route redirects to the edit page, and the delete
// routes answer GET with a confirmation page whose button posts.
//
// Unlike players, these rows can be deleted (owner decision, 2026-12-04).
// The rules live in src/domain/player-validation.ts.

const playerBase = (slug: string) =>
  `${PLAYERS_PATH}/${encodeURIComponent(slug)}`;
export const categoriesPath = (slug: string) =>
  `${playerBase(slug)}/categorias`;
export const positionsPath = (slug: string) => `${playerBase(slug)}/posiciones`;
export const deleteCategoryPath = (slug: string, since?: string) =>
  `${categoriesPath(slug)}/borrar${since ? `?desde=${encodeURIComponent(since)}` : ""}`;
export const deletePositionPath = (slug: string, year?: number) =>
  `${positionsPath(slug)}/borrar${year === undefined ? "" : `?anio=${year}`}`;

export const HISTORY_FAILURES = {
  load: "No pudimos cargar las categorías y posiciones. Revisá tu conexión y volvé a intentar.",
  save: "No pudimos guardar. Lo que elegiste sigue en el formulario: revisá tu conexión y volvé a tocar el botón para guardar.",
  delete: "No pudimos borrar. Revisá tu conexión y volvé a tocar «Sí, borrar».",
} as const;

/** The notice shown on the edit page after a successful write. */
export const SAVED_NOTICES = {
  "categoria-agregada": "Se agregó la categoría.",
  "categoria-guardada": "Se guardó el cambio de categoría.",
  "categoria-borrada": "Se borró la fila de categoría.",
  "posicion-agregada": "Se agregó la posición.",
  "posicion-guardada": "Se guardó el cambio de posición.",
  "posicion-borrada": "Se borró la posición.",
} as const;

export type SavedNotice = keyof typeof SAVED_NOTICES;

const isSavedNotice = (value: string | null): value is SavedNotice =>
  value !== null && Object.hasOwn(SAVED_NOTICES, value);

/**
 * Where a successful write goes: the edit page with a notice. No `#section`
 * fragment: browsers skip `autofocus` when the URL has one, and the notice's
 * autofocus is what scrolls to the changed section and announces the save.
 */
const savedLocation = (slug: string, notice: SavedNotice) =>
  `${editPlayerPath(slug)}?guardado=${notice}`;

/** An entry of the history as listed: oldest first, with its change. */
export type CategoryRowView = CategoryEntry & {
  categoryName: string;
  /** Derived from the previous entry, as on the public pages (issue 07). */
  change: CategoryChange;
};

/** The category form that was posted and failed, with what was typed. */
export type CategoryFormState = {
  /** The stored date of the edited entry; absent for the add form. */
  currentSince?: string;
  values: CategoryEntry;
  errors: FieldError<CategoryEntryField>[];
  failure?: "save";
};

/** The position form that was posted and failed, with what was typed. */
export type PositionFormState = {
  /** The year of the edited row; absent for the add form. */
  currentYear?: number;
  values: PositionInput;
  errors: FieldError<PositionField>[];
  failure?: "save";
};

/** The category and position sections of a player's edit page. */
export type PlayerHistoryView = {
  slug: string;
  /** The categories to choose from, highest first (`sort_order`). */
  categories: CategoryChoice[];
  /** The category history, oldest first. */
  history: CategoryRowView[];
  /** The positions, newest first. */
  positions: PositionEntry[];
  saved?: SavedNotice;
  categoryForm?: CategoryFormState;
  positionForm?: PositionFormState;
  /**
   * Set when the history could not be read: the sections show a retry
   * instead of the rows. A posted form is still shown with its values.
   */
  failure?: "load";
  /**
   * Set (with status 404) when an edit form named a row that is no longer
   * stored, such as a stale page after the row was deleted. The player
   * exists; only the row is gone.
   */
  rowGone?: "category" | "position";
};

type Logger = (message: string) => void;

// eslint-disable-next-line no-console -- server log, read in Workers Logs
const defaultLog: Logger = message => console.error(message);

/** Logs a failure without its message, which may hold data or internals. */
function logFailure(log: Logger, action: string, error: unknown) {
  log(
    `Player history admin: ${action} failed (${error instanceof Error ? error.name : "unknown error"}).`
  );
}

type Deps = {
  history: PlayerHistoryRepository;
  categories: CategoryRepository;
  log?: Logger;
};

const isPost = (request: Request) => request.method.toUpperCase() === "POST";

/** The posted text fields, `""` for a missing one; `{}` for a non-form body. */
async function readFields(
  request: Request,
  names: readonly string[]
): Promise<Record<string, string | undefined>> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return {};
  }
  return Object.fromEntries(
    names.map(name => {
      const value = form.get(name);
      return [name, typeof value === "string" ? value : undefined];
    })
  );
}

/** The player's history and the categories, read together. */
async function load(deps: Deps, slug: string) {
  const [stored, categories] = await Promise.all([
    deps.history.get(slug),
    deps.categories.list(),
  ]);
  return { stored, categories };
}

/** The sections' view of the stored history. */
function sectionsView(
  slug: string,
  stored: PlayerHistory,
  categories: readonly Category[]
): PlayerHistoryView {
  const names = new Map(categories.map(({ id, name }) => [id, name]));
  const nameOf = (id: string) => names.get(id) ?? id;
  const rows = categoryHistory(
    {
      categorias: stored.categories.map(entry => ({
        desde: entry.since,
        categoria: nameOf(entry.categoryId),
      })),
    },
    categories
  );
  const byDate = [...stored.categories].sort((a, b) =>
    a.since.localeCompare(b.since)
  );
  return {
    slug,
    categories: [...categories]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(({ id, name }) => ({ id, name })),
    history: byDate.map((entry, index) => ({
      ...entry,
      categoryName: nameOf(entry.categoryId),
      change: rows[index].cambio,
    })),
    positions: [...stored.positions].sort((a, b) => b.year - a.year),
  };
}

/** The sections when nothing could be read, keeping a posted form. */
const unreadable = (slug: string): PlayerHistoryView => ({
  slug,
  categories: [],
  history: [],
  positions: [],
  failure: "load",
});

// ---------------------------------------------------------------- read

/**
 * The category and position sections of the edit page of `slug`, with the
 * notice of the last save (`?guardado=`, only a known notice). Never writes.
 */
export async function playerHistorySections(
  options: Deps & { slug: string; url?: URL }
): Promise<PageResult<PlayerHistoryView>> {
  const { slug, url, log = defaultLog } = options;
  let loaded: Awaited<ReturnType<typeof load>>;
  try {
    loaded = await load(options, slug);
  } catch (error) {
    logFailure(log, "read", error);
    return { kind: "render", status: 503, view: unreadable(slug) };
  }
  if (!loaded.stored) return { kind: "not-found" };
  const notice = url?.searchParams.get("guardado") ?? null;
  return {
    kind: "render",
    status: 200,
    view: {
      ...sectionsView(slug, loaded.stored, loaded.categories),
      ...(isSavedNotice(notice) && { saved: notice }),
    },
  };
}

// ---------------------------------------------------------------- categories

/**
 * POST adds a category entry, or, with a `currentSince` field, changes that
 * entry (its date and category). On a refused or failed save the sections
 * render again with the form's typed values. A GET only redirects to the
 * edit page.
 */
export async function categoryEntryPage(
  options: Deps & { request: Request; slug: string }
): Promise<PageResult<PlayerHistoryView>> {
  const { request, slug, history, log = defaultLog } = options;
  if (!isPost(request)) {
    return { kind: "redirect", location: editPlayerPath(slug) };
  }

  const fields = await readFields(request, [
    "since",
    "categoryId",
    "currentSince",
  ]);
  const currentSince = fields.currentSince?.trim() || undefined;
  const values = {
    since: fields.since ?? "",
    categoryId: fields.categoryId ?? "",
  };
  const form = (
    errors: FieldError<CategoryEntryField>[],
    failure?: "save"
  ): CategoryFormState => ({
    ...(currentSince && { currentSince }),
    values,
    errors,
    ...(failure && { failure }),
  });

  let loaded: Awaited<ReturnType<typeof load>>;
  try {
    loaded = await load(options, slug);
  } catch (error) {
    logFailure(log, "category save (loading)", error);
    return {
      kind: "render",
      status: 503,
      view: { ...unreadable(slug), categoryForm: form([], "save") },
    };
  }
  const { stored, categories } = loaded;
  if (!stored) return { kind: "not-found" };
  const sections = sectionsView(slug, stored, categories);
  // The player exists but the entry this form edits does not (a stale
  // page): a 404 about the row, writing nothing.
  const rowGone = {
    kind: "render" as const,
    status: 404,
    view: { ...sections, rowGone: "category" as const },
  };
  if (
    currentSince &&
    !stored.categories.some(entry => entry.since === currentSince)
  ) {
    return rowGone;
  }
  const refused = (errors: FieldError<CategoryEntryField>[]) => ({
    kind: "render" as const,
    status: 422,
    view: { ...sections, categoryForm: form(errors) },
  });

  // Read, validate, write: two admins saving at the same moment could
  // together leave two consecutive entries with the same category. That is
  // acceptable with a single admin; the primary key still refuses a
  // duplicate date.
  const validation = validateCategoryEntry(values, {
    history: stored.categories,
    categories,
    currentSince,
  });
  if (!validation.ok) return refused(validation.errors);
  const entry = validation.value;

  let outcome: "added" | "updated" | "duplicate" | "not-found";
  try {
    outcome = currentSince
      ? await history.updateCategory(slug, currentSince, entry)
      : await history.addCategory(slug, entry);
  } catch (error) {
    logFailure(log, "category save", error);
    return {
      kind: "render",
      status: 503,
      view: { ...sections, categoryForm: form([], "save") },
    };
  }
  if (outcome === "not-found") {
    return currentSince ? rowGone : { kind: "not-found" };
  }
  if (outcome === "duplicate") {
    // Someone saved the same date between our check and the write.
    return refused([
      {
        field: "since",
        message: CATEGORY_ENTRY_MESSAGES.sinceTaken(displayDate(entry.since)),
      },
    ]);
  }
  return {
    kind: "redirect",
    location: savedLocation(
      slug,
      currentSince ? "categoria-guardada" : "categoria-agregada"
    ),
  };
}

// ---------------------------------------------------------------- positions

/**
 * POST adds a position, or, with a `currentYear` field, changes the
 * position of that year (the year never changes). On a refused or failed
 * save the sections render again with the form's typed values. A GET only
 * redirects to the edit page.
 */
export async function positionEntryPage(
  options: Deps & { request: Request; slug: string }
): Promise<PageResult<PlayerHistoryView>> {
  const { request, slug, history, log = defaultLog } = options;
  if (!isPost(request)) {
    return { kind: "redirect", location: editPlayerPath(slug) };
  }

  const fields = await readFields(request, ["year", "position", "currentYear"]);
  const typedCurrentYear = fields.currentYear?.trim();
  const currentYear = typedCurrentYear ? Number(typedCurrentYear) : undefined;
  // On edit the year is the row's key, so the typed year is ignored.
  const values = {
    year: currentYear !== undefined ? String(currentYear) : (fields.year ?? ""),
    position: fields.position ?? "",
  };
  const form = (
    errors: FieldError<PositionField>[],
    failure?: "save"
  ): PositionFormState => ({
    ...(currentYear !== undefined && { currentYear }),
    values,
    errors,
    ...(failure && { failure }),
  });

  let loaded: Awaited<ReturnType<typeof load>>;
  try {
    loaded = await load(options, slug);
  } catch (error) {
    logFailure(log, "position save (loading)", error);
    return {
      kind: "render",
      status: 503,
      view: { ...unreadable(slug), positionForm: form([], "save") },
    };
  }
  const { stored, categories } = loaded;
  if (!stored) return { kind: "not-found" };
  const sections = sectionsView(slug, stored, categories);
  // The player exists but the year this form edits has no position (a
  // stale page): a 404 about the row, writing nothing.
  const rowGone = {
    kind: "render" as const,
    status: 404,
    view: { ...sections, rowGone: "position" as const },
  };
  if (
    currentYear !== undefined &&
    !stored.positions.some(entry => entry.year === currentYear)
  ) {
    return rowGone;
  }

  // Read, validate, write: the primary key (player, year) still refuses a
  // duplicate year when two saves race.
  const validation = validatePositionEntry(values, {
    positions: stored.positions,
    currentYear,
  });
  if (!validation.ok) {
    return {
      kind: "render",
      status: 422,
      view: { ...sections, positionForm: form(validation.errors) },
    };
  }
  const entry = validation.value;

  let outcome: "added" | "updated" | "duplicate" | "not-found";
  try {
    outcome =
      currentYear !== undefined
        ? await history.updatePosition(slug, entry)
        : await history.addPosition(slug, entry);
  } catch (error) {
    logFailure(log, "position save", error);
    return {
      kind: "render",
      status: 503,
      view: { ...sections, positionForm: form([], "save") },
    };
  }
  if (outcome === "not-found") {
    return currentYear !== undefined ? rowGone : { kind: "not-found" };
  }
  if (outcome === "duplicate") {
    // Someone saved the same year between our check and the insert.
    const taken = POSITION_MESSAGES.yearTaken(entry.year);
    return {
      kind: "render",
      status: 422,
      view: {
        ...sections,
        positionForm: form([{ field: "year", message: taken }]),
      },
    };
  }
  return {
    kind: "redirect",
    location: savedLocation(
      slug,
      currentYear !== undefined ? "posicion-guardada" : "posicion-agregada"
    ),
  };
}

// ---------------------------------------------------------------- delete

/**
 * What a delete confirmation page shows: the row, and why the delete was
 * refused or failed. `row` is absent only when nothing could be read
 * (`failure: "load"`, on GET or POST): then nothing was deleted, and the
 * page offers `retryHref`, the confirmation page of the same row.
 */
export type DeleteConfirmView<Row> = {
  slug: string;
  /** The confirmation page (GET) of the requested row. */
  retryHref: string;
  playerName?: string;
  row?: Row;
  /** Why this delete is not allowed (a rule, not a failure). */
  refusal?: string;
  /** `"load"`: nothing could be read. `"delete"`: the delete itself failed. */
  failure?: "load" | "delete";
};

type DeleteDeps = Deps & {
  players: Pick<PlayerAdminRepository, "get">;
};

/** The player's name and history, read together. */
async function loadForDelete(deps: DeleteDeps, slug: string) {
  const [player, loaded] = await Promise.all([
    deps.players.get(slug),
    load(deps, slug),
  ]);
  return { playerName: player?.name, ...loaded };
}

/**
 * GET: asks to confirm the delete of the category entry `?desde=` (and says
 * upfront if the delete is not allowed). Never writes. POST: deletes the
 * entry in the `since` field, unless it would leave two consecutive entries
 * with the same category. A missing player or entry is a 404 and writes
 * nothing.
 */
export async function deleteCategoryPage(
  options: DeleteDeps & { request: Request; url: URL; slug: string }
): Promise<PageResult<DeleteConfirmView<CategoryRowView>>> {
  const { request, url, slug, history, log = defaultLog } = options;
  const posting = isPost(request);
  const since = (
    posting
      ? ((await readFields(request, ["since"])).since ?? "")
      : (url.searchParams.get("desde") ?? "")
  ).trim();
  // No date at all names no row: 404 without reading.
  if (!since) return { kind: "not-found" };
  const retryHref = deleteCategoryPath(slug, since);

  let loaded: Awaited<ReturnType<typeof loadForDelete>>;
  try {
    loaded = await loadForDelete(options, slug);
  } catch (error) {
    logFailure(log, "category delete (loading)", error);
    return {
      kind: "render",
      status: 503,
      view: { slug, retryHref, failure: "load" },
    };
  }
  const { stored, categories, playerName } = loaded;
  if (!stored) return { kind: "not-found" };
  const row = sectionsView(slug, stored, categories).history.find(
    entry => entry.since === since
  );
  if (!row) return { kind: "not-found" };

  const view = { slug, retryHref, playerName, row };
  const check = validateCategoryEntryDelete(since, {
    history: stored.categories,
    categories,
  });
  if (!check.ok) {
    return {
      kind: "render",
      status: posting ? 422 : 200,
      view: { ...view, refusal: check.message },
    };
  }
  if (!posting) return { kind: "render", status: 200, view };

  let outcome: "deleted" | "not-found";
  try {
    outcome = await history.deleteCategory(slug, since);
  } catch (error) {
    logFailure(log, "category delete", error);
    return {
      kind: "render",
      status: 503,
      view: { ...view, failure: "delete" },
    };
  }
  if (outcome === "not-found") return { kind: "not-found" };
  return {
    kind: "redirect",
    location: savedLocation(slug, "categoria-borrada"),
  };
}

/**
 * GET: asks to confirm the delete of the position of `?anio=`. Never
 * writes. POST: deletes the position of the year in the `year` field. A
 * missing player or position is a 404 and writes nothing.
 */
export async function deletePositionPage(
  options: DeleteDeps & { request: Request; url: URL; slug: string }
): Promise<PageResult<DeleteConfirmView<PositionEntry>>> {
  const { request, url, slug, history, log = defaultLog } = options;
  const posting = isPost(request);
  const typed = posting
    ? ((await readFields(request, ["year"])).year ?? "")
    : (url.searchParams.get("anio") ?? "");
  // A missing, empty or non-numeric year names no row: 404 without reading.
  if (!/^\d{1,4}$/.test(typed.trim())) return { kind: "not-found" };
  const year = Number(typed);
  const retryHref = deletePositionPath(slug, year);

  let loaded: Awaited<ReturnType<typeof loadForDelete>>;
  try {
    loaded = await loadForDelete(options, slug);
  } catch (error) {
    logFailure(log, "position delete (loading)", error);
    return {
      kind: "render",
      status: 503,
      view: { slug, retryHref, failure: "load" },
    };
  }
  const { stored, playerName } = loaded;
  if (!stored) return { kind: "not-found" };
  const row = stored.positions.find(entry => entry.year === year);
  if (!row) return { kind: "not-found" };

  const view = { slug, retryHref, playerName, row };
  if (!posting) return { kind: "render", status: 200, view };

  let outcome: "deleted" | "not-found";
  try {
    outcome = await history.deletePosition(slug, year);
  } catch (error) {
    logFailure(log, "position delete", error);
    return {
      kind: "render",
      status: 503,
      view: { ...view, failure: "delete" },
    };
  }
  if (outcome === "not-found") return { kind: "not-found" };
  return {
    kind: "redirect",
    location: savedLocation(slug, "posicion-borrada"),
  };
}
