import { codePointLength, slugify, stripInvisible } from "./slug";

// Validation for creating and editing a registry player. Pure functions: the
// input and the current state (existing players, club ids) come in, a cleaned
// player or a list of field errors comes out. No database access, so the
// admin pages and a future CLI (players loaded from WhatsApp messages) share
// the same rules. Messages are UI copy (Spanish).
//
// A player's slug is never typed: on create it is derived from the name with
// `slugify`, and it never changes afterwards, so shared profile links keep
// working after a rename.
//
// Duplicate names are refused for now (owner decision, 2026-12-04): two
// names are the same when their slugs are equal. A real homonym is told
// apart in the name, such as "Juan Pérez (Regatas)".

/** A form field of a player that the user fills in. */
export type PlayerField = "name" | "clubId";

/** A player that already exists, as a duplicate-name error points to it. */
export type ExistingPlayer = { slug: string; name: string };

export type PlayerFieldError = {
  field: PlayerField;
  message: string;
  /** For a duplicate name: the player who already has it. */
  existing?: ExistingPlayer;
};

/** Raw values as typed or chosen in a form. `clubId` is `""` for no club. */
export type PlayerInput = { name: string; clubId: string };

/** A player's editable values, cleaned. `clubId` is `null` for no club. */
export type PlayerChanges = { name: string; clubId: string | null };

/** A new player as stored: its slug, derived from the name, plus its values. */
export type NewPlayer = PlayerChanges & { slug: string };

export type PlayerValidation<T> =
  | { ok: true; value: T }
  | { ok: false; errors: PlayerFieldError[] };

export const PLAYER_NAME_MAX_LENGTH = 80;

export const PLAYER_MESSAGES = {
  nameRequired: "Escribí el nombre del jugador.",
  nameTooLong: `El nombre puede tener hasta ${PLAYER_NAME_MAX_LENGTH} caracteres.`,
  nameWithoutLetters:
    "El nombre tiene que tener al menos una letra o un número.",
  nameTaken: "Ya existe un jugador con ese nombre",
  clubUnknown:
    "Ese club no está en la lista. Elegí uno de la lista o «Sin club».",
} as const;

/** Strips invisible characters, trims and collapses repeated spaces. */
export function cleanPlayerName(raw: string): string {
  return stripInvisible(raw).trim().replace(/\s+/g, " ");
}

/**
 * The other player whose name is the same as `slug`'s name: their slug is
 * `slug`, or their current name slugifies to it (after a rename the stored
 * slug and the name can differ). `exceptSlug` is the player being edited.
 */
export function findPlayerWithSameName(
  slug: string,
  players: readonly ExistingPlayer[],
  exceptSlug?: string
): ExistingPlayer | undefined {
  return players.find(
    player =>
      player.slug !== exceptSlug &&
      (player.slug === slug || slugify(player.name) === slug)
  );
}

/** Name errors for an already cleaned name, duplicates included. */
function nameErrors(
  name: string,
  players: readonly ExistingPlayer[],
  exceptSlug?: string
): PlayerFieldError[] {
  const error = (message: string, existing?: ExistingPlayer) => [
    { field: "name" as const, message, ...(existing && { existing }) },
  ];
  if (!name) return error(PLAYER_MESSAGES.nameRequired);
  if (codePointLength(name) > PLAYER_NAME_MAX_LENGTH)
    return error(PLAYER_MESSAGES.nameTooLong);
  const slug = slugify(name);
  if (!slug) return error(PLAYER_MESSAGES.nameWithoutLetters);
  const existing = findPlayerWithSameName(slug, players, exceptSlug);
  if (existing) return error(PLAYER_MESSAGES.nameTaken, existing);
  return [];
}

function clubErrors(
  clubId: string | null,
  clubIds: readonly string[]
): PlayerFieldError[] {
  if (clubId === null || clubIds.includes(clubId)) return [];
  return [{ field: "clubId", message: PLAYER_MESSAGES.clubUnknown }];
}

function cleanChanges(input: PlayerInput): PlayerChanges {
  const clubId = input.clubId.trim();
  return { name: cleanPlayerName(input.name), clubId: clubId || null };
}

function result<T>(value: T, errors: PlayerFieldError[]): PlayerValidation<T> {
  return errors.length ? { ok: false, errors } : { ok: true, value };
}

/**
 * Validates a new player and derives their slug from the name. `players` are
 * the players already stored; `clubIds` are the clubs that may be chosen.
 */
export function validateNewPlayer(
  input: PlayerInput,
  context: {
    players: readonly ExistingPlayer[];
    clubIds: readonly string[];
  }
): PlayerValidation<NewPlayer> {
  const changes = cleanChanges(input);
  return result({ ...changes, slug: slugify(changes.name) }, [
    ...nameErrors(changes.name, context.players),
    ...clubErrors(changes.clubId, context.clubIds),
  ]);
}

/**
 * Validates the changes to the player `slug` (name and club; the slug never
 * changes). A name that another player already has is refused.
 */
export function validatePlayerChanges(
  input: PlayerInput,
  context: {
    slug: string;
    players: readonly ExistingPlayer[];
    clubIds: readonly string[];
  }
): PlayerValidation<PlayerChanges> {
  const changes = cleanChanges(input);
  return result(changes, [
    ...nameErrors(changes.name, context.players, context.slug),
    ...clubErrors(changes.clubId, context.clubIds),
  ]);
}

// ------------------------------------------------- category history

// A player's category history is a list of entries, each one the category
// in effect from its `since` date; (player, since) is the key. Promotion and
// demotion are derived from consecutive entries (see `categoryHistory`), so
// two consecutive entries with the same category would be neither: every
// change (add, edit or delete) is refused when it would leave such a pair.
// Unlike players, history rows can be deleted (owner decision, 2026-12-04):
// they are leaves, and a row added by mistake would otherwise show a fake
// promotion or demotion forever.

/** A form field of a category history entry. */
export type CategoryEntryField = "since" | "categoryId";

/** An entry of a player's category history, as stored. */
export type CategoryEntry = {
  /** First day of the category, `YYYY-MM-DD`. */
  since: string;
  /** The category's id, such as `tercera`. */
  categoryId: string;
};

/** A category an entry may point to. */
export type CategoryChoice = { id: string; name: string };

export type FieldError<Field extends string> = {
  field: Field;
  message: string;
};

export type EntryValidation<T, Field extends string> =
  | { ok: true; value: T }
  | { ok: false; errors: FieldError<Field>[] };

export const CATEGORY_ENTRY_MESSAGES = {
  sinceRequired: "Elegí la fecha desde la que juega en esa categoría.",
  sinceInvalid:
    "Esa fecha no existe. Elegila en el calendario o escribila como año-mes-día, por ejemplo 2026-08-28.",
  sinceTaken: (date: string) =>
    `Ya hay una fila desde el ${date}. Cambiá esa fila o elegí otra fecha.`,
  categoryRequired: "Elegí la categoría.",
  categoryUnknown: "Esa categoría no está en la lista. Elegí una de la lista.",
  sameAsNeighbour: (category: string, first: string, second: string) =>
    `Quedarían dos filas seguidas con ${category} (desde el ${first} y desde el ${second}), y eso no es ni ascenso ni descenso. Elegí otra categoría u otra fecha.`,
  deleteLeavesSame: (category: string, first: string, second: string) =>
    `No se puede borrar: quedarían dos filas seguidas con ${category} (desde el ${first} y desde el ${second}). Primero cambiá la categoría de la fila desde el ${second}, o borrala.`,
} as const;

/** `YYYY-MM-DD` as `DD/MM/YYYY`, as the admin shows dates. */
export function displayDate(isoDate: string): string {
  return isoDate.split("-").reverse().join("/");
}

/**
 * True when `value` is a real calendar date written `YYYY-MM-DD`, as the
 * `player_categories` CHECK requires (no 2026-02-30, no 2026-2-1).
 */
export function isIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1) return false;
  // Day 0 of the next month is the last day of this one (UTC, no DST).
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

/**
 * The first pair of consecutive entries (by date) with the same category,
 * or undefined when every entry changes the category.
 */
export function findRepeatedCategory(
  history: readonly CategoryEntry[]
): [CategoryEntry, CategoryEntry] | undefined {
  const ordered = [...history].sort((a, b) => a.since.localeCompare(b.since));
  for (let index = 1; index < ordered.length; index++) {
    if (ordered[index].categoryId === ordered[index - 1].categoryId) {
      return [ordered[index - 1], ordered[index]];
    }
  }
  return undefined;
}

const categoryName = (id: string, categories: readonly CategoryChoice[]) =>
  categories.find(category => category.id === id)?.name ?? id;

/**
 * Validates a category history entry to add, or the new values of the entry
 * `currentSince` (its date may change too). `history` is the player's whole
 * history as stored; `categories` are the categories that may be chosen.
 */
export function validateCategoryEntry(
  input: CategoryEntry,
  context: {
    history: readonly CategoryEntry[];
    categories: readonly CategoryChoice[];
    /** The entry being edited, by its stored date; absent when adding. */
    currentSince?: string;
  }
): EntryValidation<CategoryEntry, CategoryEntryField> {
  const entry = {
    since: input.since.trim(),
    categoryId: input.categoryId.trim(),
  };
  const others = context.history.filter(
    other => other.since !== context.currentSince
  );
  const errors: FieldError<CategoryEntryField>[] = [];
  const fail = (field: CategoryEntryField, message: string) =>
    errors.push({ field, message });

  if (!entry.since) fail("since", CATEGORY_ENTRY_MESSAGES.sinceRequired);
  else if (!isIsoDate(entry.since))
    fail("since", CATEGORY_ENTRY_MESSAGES.sinceInvalid);
  else if (others.some(other => other.since === entry.since))
    fail("since", CATEGORY_ENTRY_MESSAGES.sinceTaken(displayDate(entry.since)));

  if (!entry.categoryId)
    fail("categoryId", CATEGORY_ENTRY_MESSAGES.categoryRequired);
  else if (!context.categories.some(({ id }) => id === entry.categoryId))
    fail("categoryId", CATEGORY_ENTRY_MESSAGES.categoryUnknown);

  // The neighbour rule only makes sense once the entry itself is valid.
  if (!errors.length) {
    const repeated = findRepeatedCategory([...others, entry]);
    if (repeated) {
      const [first, second] = repeated;
      fail(
        "categoryId",
        CATEGORY_ENTRY_MESSAGES.sameAsNeighbour(
          categoryName(first.categoryId, context.categories),
          displayDate(first.since),
          displayDate(second.since)
        )
      );
    }
  }

  return errors.length ? { ok: false, errors } : { ok: true, value: entry };
}

/**
 * Whether the entry `since` may be deleted from `history`: refused when the
 * remaining history would have two consecutive entries with the same
 * category, with a message that names the row to fix first. Whether the
 * entry exists is not checked here (a missing row is a 404, not a refusal).
 */
export function validateCategoryEntryDelete(
  since: string,
  context: {
    history: readonly CategoryEntry[];
    categories: readonly CategoryChoice[];
  }
): { ok: true } | { ok: false; message: string } {
  const repeated = findRepeatedCategory(
    context.history.filter(entry => entry.since !== since)
  );
  if (!repeated) return { ok: true };
  const [first, second] = repeated;
  return {
    ok: false,
    message: CATEGORY_ENTRY_MESSAGES.deleteLeavesSame(
      categoryName(first.categoryId, context.categories),
      displayDate(first.since),
      displayDate(second.since)
    ),
  };
}

// ------------------------------------------------- positions

/** A form field of a position row. */
export type PositionField = "year" | "position";

export const POSITIONS = ["delantero", "zaguero"] as const;

export type PositionValue = (typeof POSITIONS)[number];

/** A player's position in one season, as stored. One per player per year. */
export type PositionEntry = { year: number; position: PositionValue };

/** Raw values as typed or chosen in a position form. */
export type PositionInput = { year: string; position: string };

/** How the admin shows a position. */
export const POSITION_LABELS: Record<PositionValue, string> = {
  delantero: "Delantero",
  zaguero: "Zaguero",
};

export const POSITION_YEAR_MIN = 2000;
export const POSITION_YEAR_MAX = 2100;

export const POSITION_MESSAGES = {
  yearRequired: "Escribí el año.",
  yearInvalid: `El año tiene que ser un número entre ${POSITION_YEAR_MIN} y ${POSITION_YEAR_MAX}, por ejemplo 2026.`,
  yearTaken: (year: number) =>
    `Ya hay una posición para ${year}. Cambiá esa fila en lugar de agregar otra.`,
  positionInvalid: "Elegí Delantero o Zaguero.",
} as const;

const isPosition = (value: string): value is PositionValue =>
  (POSITIONS as readonly string[]).includes(value);

/**
 * Validates a position to add, or the new position of the year
 * `currentYear`. On edit the year is the key and does not change: it comes
 * from `currentYear` and `input.year` is ignored. `positions` are the
 * player's positions as stored.
 */
export function validatePositionEntry(
  input: PositionInput,
  context: {
    positions: readonly PositionEntry[];
    /** The year being edited; absent when adding. */
    currentYear?: number;
  }
): EntryValidation<PositionEntry, PositionField> {
  const errors: FieldError<PositionField>[] = [];
  let year = context.currentYear;

  if (year === undefined) {
    const typed = input.year.trim();
    const parsed = /^\d{1,4}$/.test(typed) ? Number(typed) : NaN;
    if (!typed) {
      errors.push({ field: "year", message: POSITION_MESSAGES.yearRequired });
    } else if (!(parsed >= POSITION_YEAR_MIN && parsed <= POSITION_YEAR_MAX)) {
      errors.push({ field: "year", message: POSITION_MESSAGES.yearInvalid });
    } else if (context.positions.some(entry => entry.year === parsed)) {
      errors.push({
        field: "year",
        message: POSITION_MESSAGES.yearTaken(parsed),
      });
    } else {
      year = parsed;
    }
  }

  const position = input.position.trim();
  if (!isPosition(position)) {
    errors.push({
      field: "position",
      message: POSITION_MESSAGES.positionInvalid,
    });
  }

  if (errors.length || year === undefined || !isPosition(position)) {
    return { ok: false, errors };
  }
  return { ok: true, value: { year, position } };
}
