import { codePointLength, slugify, stripInvisible } from "./slug";
import {
  validateScoring,
  type ScoringField,
  type ScoringInput,
  type TournamentScoring,
} from "./tournament-scoring";

// Validation for creating a tournament and editing its name and club. Pure
// functions: the input and the current state (existing slugs, club ids) come
// in, a cleaned tournament or a list of field errors comes out. Messages are
// UI copy (Spanish).
//
// A tournament's slug is never typed: on create it is derived from the name
// with `slugify`, refused when another tournament has it, and never changed
// afterwards (renaming keeps the public URL).

/** A form field of a tournament. */
export type TournamentField = "name" | "clubId" | ScoringField;

export type TournamentFieldError = { field: TournamentField; message: string };

/** The name and club as typed or chosen in a form. */
export type TournamentDetailsInput = { name: string; clubId: string };

/** The name and club, cleaned. */
export type TournamentDetails = { name: string; clubId: string };

/** A new tournament as stored: its slug, details and scoring. */
export type NewTournament = TournamentDetails & {
  slug: string;
  scoring: TournamentScoring;
};

export type TournamentValidation<T> =
  | { ok: true; value: T }
  | { ok: false; errors: TournamentFieldError[] };

export const TOURNAMENT_NAME_MAX_LENGTH = 100;

/**
 * Slugs a tournament may not take because a fixed admin page has that URL
 * (`/admin/torneos/nuevo` would hide the screen of a tournament "Nuevo").
 */
export const RESERVED_TOURNAMENT_SLUGS: readonly string[] = ["nuevo"];

export const TOURNAMENT_MESSAGES = {
  nameRequired: "Escribí el nombre del torneo.",
  nameTooLong: `El nombre puede tener hasta ${TOURNAMENT_NAME_MAX_LENGTH} caracteres.`,
  nameWithoutLetters:
    "El nombre tiene que tener al menos una letra o un número.",
  nameTaken:
    "Ya existe un torneo con un nombre equivalente. Escribí un nombre distinto, por ejemplo con el año.",
  nameReserved: "Ese nombre no se puede usar. Escribí un nombre más completo.",
  clubRequired: "Elegí el club donde se juega el torneo.",
  clubUnknown: "Ese club no está en la lista. Elegí uno de la lista.",
} as const;

/** Strips invisible characters, trims and collapses repeated spaces. */
export function cleanTournamentName(raw: string): string {
  return stripInvisible(raw).trim().replace(/\s+/g, " ");
}

function nameErrors(name: string): string[] {
  if (!name) return [TOURNAMENT_MESSAGES.nameRequired];
  if (codePointLength(name) > TOURNAMENT_NAME_MAX_LENGTH)
    return [TOURNAMENT_MESSAGES.nameTooLong];
  return [];
}

function clubErrors(clubId: string, clubIds: readonly string[]): string[] {
  if (!clubId) return [TOURNAMENT_MESSAGES.clubRequired];
  if (!clubIds.includes(clubId)) return [TOURNAMENT_MESSAGES.clubUnknown];
  return [];
}

const errorsOf = (checks: [TournamentField, string[]][]) =>
  checks.flatMap(([field, messages]) =>
    messages.map(message => ({ field, message }))
  );

/** Validates the name and club of an existing tournament. */
export function validateTournamentDetails(
  input: TournamentDetailsInput,
  context: { clubIds: readonly string[] }
): TournamentValidation<TournamentDetails> {
  const value = {
    name: cleanTournamentName(input.name),
    clubId: input.clubId.trim(),
  };
  const errors = errorsOf([
    ["name", nameErrors(value.name)],
    ["clubId", clubErrors(value.clubId, context.clubIds)],
  ]);
  return errors.length ? { ok: false, errors } : { ok: true, value };
}

/**
 * Validates a new tournament and derives its slug from the name.
 * `existingSlugs` are the slugs already stored (two names with the same slug
 * are "equivalent"); `clubIds` are the clubs that may be chosen.
 */
export function validateNewTournament(
  input: TournamentDetailsInput & ScoringInput,
  context: { existingSlugs: readonly string[]; clubIds: readonly string[] }
): TournamentValidation<NewTournament> {
  const name = cleanTournamentName(input.name);
  const slug = slugify(name);
  const clubId = input.clubId.trim();

  let nameMessages = nameErrors(name);
  if (!nameMessages.length) {
    if (!slug) nameMessages = [TOURNAMENT_MESSAGES.nameWithoutLetters];
    else if (RESERVED_TOURNAMENT_SLUGS.includes(slug))
      nameMessages = [TOURNAMENT_MESSAGES.nameReserved];
    else if (context.existingSlugs.includes(slug))
      nameMessages = [TOURNAMENT_MESSAGES.nameTaken];
  }

  const scoring = validateScoring(input);
  const errors = [
    ...errorsOf([
      ["name", nameMessages],
      ["clubId", clubErrors(clubId, context.clubIds)],
    ]),
    ...(scoring.ok ? [] : scoring.errors),
  ];
  if (errors.length || !scoring.ok) return { ok: false, errors };
  return { ok: true, value: { slug, name, clubId, scoring: scoring.value } };
}
