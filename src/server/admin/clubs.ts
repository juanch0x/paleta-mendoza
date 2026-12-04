import { slugify } from "../../domain/club-slug";
import {
  validateClubChanges,
  validateNewClub,
  CLUB_MESSAGES,
  type ClubFieldError,
  type ClubValues,
} from "../../domain/club-validation";
import type { Club, ClubAdminRepository } from "../../data/repositories/types";

// Request handling for the clubs admin pages (src/pages/admin/clubes/).
// Each handler takes the request and returns what the page must do: render
// a view, redirect after a successful save (POST, redirect, GET), or answer
// 404. Only POST ever writes; GET (and any other method) only reads. The
// pages are thin templates over these, so the rules are unit-tested here.

export const CLUBS_PATH = "/admin/clubes";
export const NEW_CLUB_PATH = `${CLUBS_PATH}/nuevo`;
export const editClubPath = (id: string) =>
  `${CLUBS_PATH}/${encodeURIComponent(id)}/editar`;

export const CLUB_FAILURES = {
  load: "No pudimos cargar los clubes. Revisá tu conexión y volvé a intentar.",
  save: "No pudimos guardar. Lo que escribiste sigue en el formulario: revisá tu conexión y volvé a tocar el botón para guardar.",
} as const;

/**
 * What a club form shows: the values to fill in, errors, and a failure. On
 * create, `values.id` is the id derived from the typed name (a preview).
 */
export type ClubFormView = {
  values: ClubValues;
  errors: ClubFieldError[];
  /**
   * Set when the database failed. `"save"`: the form keeps the values and
   * the user can submit again. `"load"`: the club could not be read, so
   * there is no form, only a way to retry.
   */
  failure?: keyof typeof CLUB_FAILURES;
};

export type PageResult<View> =
  | { kind: "render"; status: number; view: View }
  | { kind: "redirect"; location: string }
  | { kind: "not-found" };

type Logger = (message: string) => void;

// eslint-disable-next-line no-console -- server log, read in Workers Logs
const defaultLog: Logger = message => console.error(message);

/** Logs a failure without its message, which may hold data or internals. */
function logFailure(log: Logger, action: string, error: unknown) {
  log(
    `Clubs admin: ${action} failed (${error instanceof Error ? error.name : "unknown error"}).`
  );
}

type Deps = {
  clubs: ClubAdminRepository;
  logoPaths: readonly string[];
  log?: Logger;
};

const EMPTY: ClubValues = { id: "", name: "", logoPath: "" };

/**
 * The name and logo posted by a club form. Any posted `id` is ignored: on
 * create the id is derived from the name, on edit it comes from the URL.
 */
async function readForm(
  request: Request
): Promise<Pick<ClubValues, "name" | "logoPath">> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    // Not a form submission: validate it as an empty form.
    return EMPTY;
  }
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  return { name: text("name"), logoPath: text("logoPath") };
}

const isPost = (request: Request) => request.method.toUpperCase() === "POST";

// ---------------------------------------------------------------- list

export type ClubListView =
  | { clubs: Club[]; savedId?: string; createdId?: string }
  | { failure: "load" };

/** The list of clubs, with a confirmation after a save. Never writes. */
export async function clubListPage(options: {
  url: URL;
  clubs: Pick<ClubAdminRepository, "list">;
  log?: Logger;
}): Promise<PageResult<ClubListView>> {
  const { url, log = defaultLog } = options;
  let clubs: Club[];
  try {
    clubs = await options.clubs.list();
  } catch (error) {
    logFailure(log, "list", error);
    return {
      kind: "render",
      status: 503,
      view: { failure: "load" },
    };
  }
  // The confirmation names a club only if it exists, so a crafted link
  // cannot make the page claim something was saved.
  const known = (id: string | null) =>
    id && clubs.some(club => club.id === id) ? id : undefined;
  return {
    kind: "render",
    status: 200,
    view: {
      clubs,
      createdId: known(url.searchParams.get("creado")),
      savedId: known(url.searchParams.get("guardado")),
    },
  };
}

// ---------------------------------------------------------------- create

/**
 * The new-club form; on POST, validates and creates the club, with the id
 * derived from its name.
 */
export async function newClubPage(
  options: Deps & { request: Request }
): Promise<PageResult<ClubFormView>> {
  const { request, clubs, logoPaths, log = defaultLog } = options;
  if (!isPost(request)) {
    return { kind: "render", status: 200, view: { values: EMPTY, errors: [] } };
  }

  const form = await readForm(request);
  const values = { ...form, id: slugify(form.name) };
  const failed = (error: unknown, action: string): PageResult<ClubFormView> => {
    logFailure(log, action, error);
    return {
      kind: "render",
      status: 503,
      view: { values, errors: [], failure: "save" },
    };
  };

  let existingIds: string[];
  try {
    existingIds = (await clubs.list()).map(club => club.id);
  } catch (error) {
    return failed(error, "create (reading ids)");
  }

  const validation = validateNewClub(form, { existingIds, logoPaths });
  if (!validation.ok) {
    return {
      kind: "render",
      status: 422,
      view: { values, errors: validation.errors },
    };
  }

  let outcome: "created" | "duplicate";
  try {
    outcome = await clubs.create(validation.value);
  } catch (error) {
    return failed(error, "create");
  }
  if (outcome === "duplicate") {
    // Someone saved the same id between our check and the insert.
    return {
      kind: "render",
      status: 422,
      view: {
        values,
        errors: [{ field: "name", message: CLUB_MESSAGES.nameTaken }],
      },
    };
  }
  return {
    kind: "redirect",
    location: `${CLUBS_PATH}?creado=${encodeURIComponent(validation.value.id)}`,
  };
}

// ---------------------------------------------------------------- edit

/**
 * The edit form of the club `id`; on POST, validates and saves its name and
 * logo. The id comes from the URL only; an `id` field in the form is ignored.
 */
export async function editClubPage(
  options: Deps & { request: Request; id: string }
): Promise<PageResult<ClubFormView>> {
  const { request, id, clubs, logoPaths, log = defaultLog } = options;

  if (!isPost(request)) {
    let club: Club | undefined;
    try {
      club = await clubs.get(id);
    } catch (error) {
      logFailure(log, "edit (loading)", error);
      return {
        kind: "render",
        status: 503,
        view: {
          values: { ...EMPTY, id },
          errors: [],
          failure: "load",
        },
      };
    }
    if (!club) return { kind: "not-found" };
    return { kind: "render", status: 200, view: { values: club, errors: [] } };
  }

  const form = await readForm(request);
  const values = { ...form, id };
  const failedSave = (
    error: unknown,
    action: string
  ): PageResult<ClubFormView> => {
    logFailure(log, action, error);
    return {
      kind: "render",
      status: 503,
      view: { values, errors: [], failure: "save" },
    };
  };

  // A club that does not exist is a 404, whatever the form holds.
  let exists: boolean;
  try {
    exists = (await clubs.get(id)) !== undefined;
  } catch (error) {
    return failedSave(error, "update (loading)");
  }
  if (!exists) return { kind: "not-found" };

  const validation = validateClubChanges(form, { logoPaths });
  if (!validation.ok) {
    return {
      kind: "render",
      status: 422,
      view: { values, errors: validation.errors },
    };
  }

  let outcome: "updated" | "not-found";
  try {
    outcome = await clubs.update({ id, ...validation.value });
  } catch (error) {
    return failedSave(error, "update");
  }
  // Clubs are never deleted, so this should not happen; answer 404 if it does.
  if (outcome === "not-found") return { kind: "not-found" };
  return {
    kind: "redirect",
    location: `${CLUBS_PATH}?guardado=${encodeURIComponent(id)}`,
  };
}
