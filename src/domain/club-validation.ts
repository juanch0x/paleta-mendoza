import {
  codePointLength,
  slugify,
  SLUG_MAX_LENGTH,
  stripInvisible,
} from "./slug";

// Validation for creating and editing a club. Pure functions: the input and
// the current state (existing ids, allowed logo paths) come in, a cleaned
// club or a list of field errors comes out. No database access, so the admin
// pages and a future CLI share the same rules. Messages are UI copy (Spanish).
//
// A club's id is never typed: on create it is derived from the name with
// `slugify`, and it never changes afterwards.

/** Most code points a club id may have (the shared slug cap). */
export const CLUB_ID_MAX_LENGTH = SLUG_MAX_LENGTH;

/** A form field of a club that the user fills in. */
export type ClubField = "name" | "logoPath";

export type ClubFieldError = { field: ClubField; message: string };

/** Raw values as typed or chosen in a form. */
export type ClubChangesInput = { name: string; logoPath: string };

/** A club as stored: its id, derived from the name, plus the form values. */
export type ClubValues = ClubChangesInput & { id: string };

export type ClubValidation<T> =
  | { ok: true; value: T }
  | { ok: false; errors: ClubFieldError[] };

/** Lowercase letters without accents, digits and single hyphens between them. */
export const CLUB_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const CLUB_NAME_MAX_LENGTH = 80;

export const CLUB_MESSAGES = {
  nameRequired: "Escribí el nombre del club.",
  nameTooLong: `El nombre puede tener hasta ${CLUB_NAME_MAX_LENGTH} caracteres.`,
  nameWithoutLetters:
    "El nombre tiene que tener al menos una letra o un número.",
  nameTaken:
    "Ya existe un club con un nombre equivalente. Escribí un nombre distinto.",
  logoRequired: "Elegí el logo del club.",
  logoUnknown: "Ese logo no está en la lista. Elegí uno de la lista.",
} as const;

/** Strips invisible characters, trims and collapses repeated spaces. */
export function normalizeClubName(raw: string): string {
  return stripInvisible(raw).trim().replace(/\s+/g, " ");
}

function nameErrors(name: string): string[] {
  if (!name) return [CLUB_MESSAGES.nameRequired];
  if (codePointLength(name) > CLUB_NAME_MAX_LENGTH)
    return [CLUB_MESSAGES.nameTooLong];
  return [];
}

function logoErrors(logoPath: string, logoPaths: readonly string[]): string[] {
  if (!logoPath) return [CLUB_MESSAGES.logoRequired];
  if (!logoPaths.includes(logoPath)) return [CLUB_MESSAGES.logoUnknown];
  return [];
}

function result<T>(
  value: T,
  checks: [ClubField, string[]][]
): ClubValidation<T> {
  const errors = checks.flatMap(([field, messages]) =>
    messages.map(message => ({ field, message }))
  );
  return errors.length ? { ok: false, errors } : { ok: true, value };
}

/**
 * Validates a new club and derives its id from the name. `existingIds` are
 * the ids already stored (two names with the same id are "equivalent");
 * `logoPaths` are the logos that may be chosen.
 */
export function validateNewClub(
  input: ClubChangesInput,
  context: { existingIds: readonly string[]; logoPaths: readonly string[] }
): ClubValidation<ClubValues> {
  const name = normalizeClubName(input.name);
  const value = { id: slugify(name), name, logoPath: input.logoPath.trim() };

  let nameMessages = nameErrors(name);
  if (!nameMessages.length) {
    if (!value.id) nameMessages = [CLUB_MESSAGES.nameWithoutLetters];
    else if (context.existingIds.includes(value.id))
      nameMessages = [CLUB_MESSAGES.nameTaken];
  }

  return result(value, [
    ["name", nameMessages],
    ["logoPath", logoErrors(value.logoPath, context.logoPaths)],
  ]);
}

/** Validates the changes to an existing club (everything but its id). */
export function validateClubChanges(
  input: ClubChangesInput,
  context: { logoPaths: readonly string[] }
): ClubValidation<ClubChangesInput> {
  const value = {
    name: normalizeClubName(input.name),
    logoPath: input.logoPath.trim(),
  };
  return result(value, [
    ["name", nameErrors(value.name)],
    ["logoPath", logoErrors(value.logoPath, context.logoPaths)],
  ]);
}
