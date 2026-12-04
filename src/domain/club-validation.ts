// Validation for creating and editing a club. Pure functions: the input and
// the current state (existing ids, allowed logo paths) come in, a cleaned
// club or a list of field errors comes out. No database access, so the admin
// pages and a future CLI share the same rules. Messages are UI copy (Spanish).

/** A form field of a club. */
export type ClubField = "id" | "name" | "logoPath";

export type ClubFieldError = { field: ClubField; message: string };

/** Raw values as typed or chosen in a form. */
export type ClubInput = { id: string; name: string; logoPath: string };

/** The fields an edit may change: the id is the primary key and never changes. */
export type ClubChangesInput = Omit<ClubInput, "id">;

export type ClubValidation<T> =
  | { ok: true; value: T }
  | { ok: false; errors: ClubFieldError[] };

/** Lowercase letters without accents, digits and single hyphens between them. */
export const CLUB_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const CLUB_ID_MAX_LENGTH = 60;
export const CLUB_NAME_MAX_LENGTH = 80;

export const CLUB_MESSAGES = {
  idRequired: "Escribí el identificador del club.",
  idFormat:
    "El identificador solo puede tener letras minúsculas sin acentos, números y guiones entre palabras. Por ejemplo: villa-emilia.",
  idTooLong: `El identificador puede tener hasta ${CLUB_ID_MAX_LENGTH} caracteres.`,
  idTaken: "Ya existe un club con ese identificador. Elegí otro.",
  nameRequired: "Escribí el nombre del club.",
  nameTooLong: `El nombre puede tener hasta ${CLUB_NAME_MAX_LENGTH} caracteres.`,
  logoRequired: "Elegí el logo del club.",
  logoUnknown: "Ese logo no está en la lista. Elegí uno de la lista.",
} as const;

/**
 * Removes invisible characters: format characters (`\p{Cf}`: zero-width
 * spaces and joiners, soft hyphens, direction marks) are dropped, and control
 * characters (`\p{Cc}`: tabs, newlines, NUL) become a space, so words they
 * separated stay apart. Runs before any trim, empty or length check.
 */
export function stripInvisible(raw: string): string {
  return raw.replace(/\p{Cf}/gu, "").replace(/\p{Cc}/gu, " ");
}

/** Length in Unicode code points, not UTF-16 units ("🏓" counts as 1). */
export function codePointLength(value: string): number {
  return [...value].length;
}

/** Strips invisible characters, trims and lowercases an id, as stored. */
export function normalizeClubId(raw: string): string {
  return stripInvisible(raw).trim().toLowerCase();
}

/** Strips invisible characters, trims and collapses repeated spaces. */
export function normalizeClubName(raw: string): string {
  return stripInvisible(raw).trim().replace(/\s+/g, " ");
}

function idErrors(id: string, existingIds: readonly string[]): string[] {
  if (!id) return [CLUB_MESSAGES.idRequired];
  if (codePointLength(id) > CLUB_ID_MAX_LENGTH)
    return [CLUB_MESSAGES.idTooLong];
  if (!CLUB_ID_PATTERN.test(id)) return [CLUB_MESSAGES.idFormat];
  if (existingIds.includes(id)) return [CLUB_MESSAGES.idTaken];
  return [];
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
 * Validates a new club. `existingIds` are the ids already stored (the id must
 * be unique); `logoPaths` are the logos that may be chosen.
 */
export function validateNewClub(
  input: ClubInput,
  context: { existingIds: readonly string[]; logoPaths: readonly string[] }
): ClubValidation<ClubInput> {
  const value = {
    id: normalizeClubId(input.id),
    name: normalizeClubName(input.name),
    logoPath: input.logoPath.trim(),
  };
  return result(value, [
    ["id", idErrors(value.id, context.existingIds)],
    ["name", nameErrors(value.name)],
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
