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
