import { categoryOn } from "../../domain/player-official";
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
  Club,
  ClubRepository,
  PlayerAdminRepository,
  PlayerListEntry,
  PlayerRecord,
} from "../../data/repositories/types";
import type { PageResult } from "./clubs";

// Request handling for the players admin pages (src/pages/admin/jugadores/).
// Each handler takes the request and returns what the page must do: render
// a view, redirect after a successful save (POST, redirect, GET), or answer
// 404. Only POST ever writes; GET (and any other method) only reads. The
// pages are thin templates over these, so the rules are unit-tested here.
//
// Players are never deleted, and a player's slug never changes: on create
// it is derived from the name, on edit it comes from the URL.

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
 * Values a player form shows, as typed: `clubId` is `""` for no club. On
 * create, `slug` is the slug derived from the typed name (a preview).
 */
export type PlayerFormValues = PlayerInput & { slug: string };

/** What a player form shows: values, club options, errors and a failure. */
export type PlayerFormView = {
  values: PlayerFormValues;
  /** The clubs to choose from, by name. Empty if they could not be read. */
  clubs: ClubOption[];
  errors: PlayerFieldError[];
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
  log?: Logger;
};

const EMPTY: PlayerFormValues = { slug: "", name: "", clubId: "" };

/**
 * The name and club posted by a player form. Any posted `slug` is ignored:
 * on create the slug is derived from the name, on edit it comes from the URL.
 */
async function readForm(request: Request): Promise<PlayerInput> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    // Not a form submission: validate it as an empty form.
    return { name: "", clubId: "" };
  }
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  return { name: text("name"), clubId: text("clubId") };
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
  /** The official category in effect today. */
  categoria?: string;
};

export type PlayerListView =
  | { players: PlayerListItem[]; savedSlug?: string; createdSlug?: string }
  | { failure: "load" };

/**
 * The list of players by name, with their club and the category in effect on
 * `today`, and a confirmation after a save. Never writes.
 */
export async function playerListPage(options: {
  url: URL;
  players: Pick<PlayerAdminRepository, "list">;
  clubs: Pick<ClubRepository, "list">;
  today?: string;
  log?: Logger;
}): Promise<PageResult<PlayerListView>> {
  const { url, today = mendozaToday(), log = defaultLog } = options;
  let players: PlayerListEntry[];
  let clubs: Club[];
  try {
    [players, clubs] = await Promise.all([
      options.players.list(),
      options.clubs.list(),
    ]);
  } catch (error) {
    logFailure(log, "list", error);
    return { kind: "render", status: 503, view: { failure: "load" } };
  }

  const clubNames = new Map(clubs.map(club => [club.id, club.name]));
  const items = players.map(player => ({
    slug: player.slug,
    nombreOficial: player.name,
    clubName: player.clubId ? clubNames.get(player.clubId) : undefined,
    categoria: categoryOn(player, today)?.categoria,
  }));
  // The confirmation names a player only if they exist, so a crafted link
  // cannot make the page claim something was saved.
  const known = (slug: string | null) =>
    slug && players.some(player => player.slug === slug) ? slug : undefined;
  return {
    kind: "render",
    status: 200,
    view: {
      players: items,
      createdSlug: known(url.searchParams.get("creado")),
      savedSlug: known(url.searchParams.get("guardado")),
    },
  };
}

// ---------------------------------------------------------------- create

/**
 * The new-player form; on POST, validates and creates the player, with the
 * slug derived from the name. A name another player already has is refused.
 */
export async function newPlayerPage(
  options: Deps & { request: Request }
): Promise<PageResult<PlayerFormView>> {
  const { request, players, log = defaultLog } = options;

  if (!isPost(request)) {
    try {
      const clubs = await clubOptions(options.clubs);
      return {
        kind: "render",
        status: 200,
        view: { values: EMPTY, clubs, errors: [] },
      };
    } catch (error) {
      logFailure(log, "create (loading clubs)", error);
      return {
        kind: "render",
        status: 503,
        view: { values: EMPTY, clubs: [], errors: [], failure: "load" },
      };
    }
  }

  const form = await readForm(request);
  const values = { ...form, slug: slugify(form.name) };
  let clubs: ClubOption[] = [];
  const failed = (
    error: unknown,
    action: string
  ): PageResult<PlayerFormView> => {
    logFailure(log, action, error);
    return {
      kind: "render",
      status: 503,
      view: { values, clubs, errors: [], failure: "save" },
    };
  };

  let existing: PlayerListEntry[];
  try {
    [existing, clubs] = await Promise.all([
      players.list(),
      clubOptions(options.clubs),
    ]);
  } catch (error) {
    return failed(error, "create (reading players)");
  }

  const validation = validateNewPlayer(form, {
    players: asExisting(existing),
    clubIds: clubs.map(club => club.id),
  });
  if (!validation.ok) {
    return {
      kind: "render",
      status: 422,
      view: { values, clubs, errors: validation.errors },
    };
  }

  let outcome: "created" | "duplicate";
  try {
    outcome = await players.create(validation.value);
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
    const error: PlayerFieldError = {
      field: "name",
      message: PLAYER_MESSAGES.nameTaken,
      ...(winner && { existing: { slug: winner.slug, name: winner.name } }),
    };
    return {
      kind: "render",
      status: 422,
      view: { values, clubs, errors: [error] },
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
 * club. Never writes. Also used by the category and position routes, which
 * render the whole edit page when one of their forms fails.
 */
export async function playerFormPage(
  options: Deps & { slug: string }
): Promise<PageResult<PlayerFormView>> {
  const { slug, players, log = defaultLog } = options;
  let player: PlayerRecord | undefined;
  let clubs: ClubOption[];
  try {
    [player, clubs] = await Promise.all([
      players.get(slug),
      clubOptions(options.clubs),
    ]);
  } catch (error) {
    logFailure(log, "edit (loading)", error);
    return {
      kind: "render",
      status: 503,
      view: {
        values: { ...EMPTY, slug },
        clubs: [],
        errors: [],
        failure: "load",
      },
    };
  }
  if (!player) return { kind: "not-found" };
  return {
    kind: "render",
    status: 200,
    view: {
      values: { slug, name: player.name, clubId: player.clubId ?? "" },
      clubs,
      errors: [],
    },
  };
}

/**
 * The edit form of the player `slug`; on POST, validates and saves their
 * name and club. The slug comes from the URL only and never changes; a
 * `slug` field in the form is ignored.
 */
export async function editPlayerPage(
  options: Deps & { request: Request; slug: string }
): Promise<PageResult<PlayerFormView>> {
  const { request, slug, players, log = defaultLog } = options;

  if (!isPost(request)) return playerFormPage(options);

  const form = await readForm(request);
  const values = { ...form, slug };
  let clubs: ClubOption[] = [];
  const failedSave = (
    error: unknown,
    action: string
  ): PageResult<PlayerFormView> => {
    logFailure(log, action, error);
    return {
      kind: "render",
      status: 503,
      view: { values, clubs, errors: [], failure: "save" },
    };
  };

  let existing: PlayerListEntry[];
  try {
    [existing, clubs] = await Promise.all([
      players.list(),
      clubOptions(options.clubs),
    ]);
  } catch (error) {
    return failedSave(error, "update (loading)");
  }
  // A player who does not exist is a 404, whatever the form holds.
  if (!existing.some(player => player.slug === slug)) {
    return { kind: "not-found" };
  }

  const validation = validatePlayerChanges(form, {
    slug,
    players: asExisting(existing),
    clubIds: clubs.map(club => club.id),
  });
  if (!validation.ok) {
    return {
      kind: "render",
      status: 422,
      view: { values, clubs, errors: validation.errors },
    };
  }

  let outcome: "updated" | "not-found";
  try {
    outcome = await players.update({ slug, ...validation.value });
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
