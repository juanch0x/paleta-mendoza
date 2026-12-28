import { codePointLength, slugify, stripInvisible } from "./slug";
import { forKind, type TournamentKind } from "./tournament-kind";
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

/** A form field of a tournament (`slug`: an evento's, typed on create). */
export type TournamentField = "name" | "slug" | "clubId" | ScoringField;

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

/**
 * The fixed segments under a tournament's admin URL
 * (`/admin/torneos/<slug>/<segment>`), which no category slug may take,
 * since `/admin/torneos/<slug>/<category>` is a category's page and a
 * fixed page would hide it. A test holds the pages and the seeded
 * categories to this list.
 */
export const RESERVED_TOURNAMENT_SECTIONS: readonly string[] = [
  "nuevo",
  "editar",
  "puntuacion",
  "parejas",
  "partidos",
  "empezar",
  "terminar",
  "volver-a-borrador",
  "operadores",
  "configuracion",
  "demora",
];

export const TOURNAMENT_MESSAGES = {
  nameRequired: "Escribí el nombre del torneo.",
  nameTooLong: `El nombre puede tener hasta ${TOURNAMENT_NAME_MAX_LENGTH} caracteres.`,
  nameWithoutLetters:
    "El nombre tiene que tener al menos una letra o un número.",
  nameTaken:
    "Ya hay un torneo con ese nombre. Escribí un nombre distinto, por ejemplo con el año.",
  nameReserved: "Ese nombre no se puede usar. Escribí un nombre más completo.",
  clubRequired: "Elegí el club donde se juega el torneo.",
  clubUnknown: "Ese club no está en la lista. Elegí uno de la lista.",
} as const;

/**
 * Slugs an evento may not take: the fixed admin pages directly under
 * `/admin/eventos/` (a test holds the pages to this list).
 */
export const RESERVED_EVENTO_SLUGS: readonly string[] = ["nuevo"];

/**
 * Whether `slug` is the segment of a fixed admin page under
 * /admin/eventos/, which no evento may take: checked by the admin form
 * ({@link validateNewEvento}) and by the evento import (issue 33).
 */
export const isReservedEventoSlug = (slug: string): boolean =>
  RESERVED_EVENTO_SLUGS.includes(slug);

/** The messages of an evento's typed address (its slug). */
export const EVENTO_SLUG_MESSAGES = {
  slugWithoutLetters:
    "La dirección tiene que tener al menos una letra o un número.",
  slugTaken:
    "Ya hay un evento con esa dirección. Escribí otra, por ejemplo con el año.",
  slugReserved: "Esa dirección no se puede usar. Escribí una más completa.",
} as const;

/** The messages of a kind: the federation's, with "evento" for an evento. */
export function tournamentMessages(
  kind: TournamentKind
): typeof TOURNAMENT_MESSAGES {
  if (kind === "federation") return TOURNAMENT_MESSAGES;
  return Object.fromEntries(
    Object.entries(TOURNAMENT_MESSAGES).map(([key, text]) => [
      key,
      forKind(text, kind),
    ])
  ) as typeof TOURNAMENT_MESSAGES;
}

/** Strips invisible characters, trims and collapses repeated spaces. */
export function cleanTournamentName(raw: string): string {
  return stripInvisible(raw).trim().replace(/\s+/g, " ");
}

function nameErrors(name: string, kind: TournamentKind): string[] {
  const messages = tournamentMessages(kind);
  if (!name) return [messages.nameRequired];
  if (codePointLength(name) > TOURNAMENT_NAME_MAX_LENGTH)
    return [messages.nameTooLong];
  return [];
}

function clubErrors(
  clubId: string,
  clubIds: readonly string[],
  kind: TournamentKind
): string[] {
  const messages = tournamentMessages(kind);
  if (!clubId) return [messages.clubRequired];
  if (!clubIds.includes(clubId)) return [messages.clubUnknown];
  return [];
}

const errorsOf = (checks: [TournamentField, string[]][]) =>
  checks.flatMap(([field, messages]) =>
    messages.map(message => ({ field, message }))
  );

/**
 * The errors of a cleaned name: required, length, letters, and taken when
 * its slug is one of `takenSlugs` (two names with the same slug are the
 * same name in the list).
 */
function nameMessagesFor(
  name: string,
  takenSlugs: readonly string[],
  checkReserved: boolean
): string[] {
  const messages = nameErrors(name, "federation");
  if (messages.length) return messages;
  const slug = slugify(name);
  if (!slug) return [TOURNAMENT_MESSAGES.nameWithoutLetters];
  if (checkReserved && RESERVED_TOURNAMENT_SLUGS.includes(slug))
    return [TOURNAMENT_MESSAGES.nameReserved];
  if (takenSlugs.includes(slug)) return [TOURNAMENT_MESSAGES.nameTaken];
  return [];
}

/**
 * Validates the name and club of an existing tournament or evento. A
 * federation tournament's slug comes from its name, so `otherSlugs` are the
 * slugs of every other tournament: a new name whose slug is one of them is
 * refused, as on create, so the list never shows the same name twice. An
 * evento's slug was typed apart from its name, so its name is not checked
 * against them. The slug itself never changes, so it is not checked.
 */
export function validateTournamentDetails(
  input: TournamentDetailsInput,
  context: { clubIds: readonly string[]; otherSlugs: readonly string[] },
  kind: TournamentKind = "federation"
): TournamentValidation<TournamentDetails> {
  const value = {
    name: cleanTournamentName(input.name),
    clubId: input.clubId.trim(),
  };
  const errors = errorsOf([
    [
      "name",
      kind === "federation"
        ? nameMessagesFor(value.name, context.otherSlugs, false)
        : nameErrors(value.name, kind),
    ],
    ["clubId", clubErrors(value.clubId, context.clubIds, kind)],
  ]);
  return errors.length ? { ok: false, errors } : { ok: true, value };
}

/** A new evento as stored: its typed (or derived) slug and details. */
export type NewEvento = TournamentDetails & { slug: string };

/**
 * Validates a new evento. Its address (`slug`) is typed, because it goes
 * on printed QR codes; left empty, it comes from the name. Either way it
 * goes through `slugify`, and is refused when another evento has it or a
 * fixed admin page does ({@link RESERVED_EVENTO_SLUGS}). It never changes
 * afterwards.
 */
export function validateNewEvento(
  input: TournamentDetailsInput & { slug: string },
  context: { existingSlugs: readonly string[]; clubIds: readonly string[] }
): TournamentValidation<NewEvento> {
  const name = cleanTournamentName(input.name);
  const clubId = input.clubId.trim();
  const nameMessages = nameErrors(name, "evento");
  const typed = cleanTournamentName(input.slug);
  const slug = slugify(typed || name);
  const slugMessages = (() => {
    // Without a name nor an address, the name's error says it all.
    if (!typed && nameMessages.length) return [];
    if (!slug) return [EVENTO_SLUG_MESSAGES.slugWithoutLetters];
    if (isReservedEventoSlug(slug)) return [EVENTO_SLUG_MESSAGES.slugReserved];
    if (context.existingSlugs.includes(slug))
      return [EVENTO_SLUG_MESSAGES.slugTaken];
    return [];
  })();
  const errors = errorsOf([
    ["name", nameMessages],
    ["slug", slugMessages],
    ["clubId", clubErrors(clubId, context.clubIds, "evento")],
  ]);
  return errors.length
    ? { ok: false, errors }
    : { ok: true, value: { slug, name, clubId } };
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
  const nameMessages = nameMessagesFor(name, context.existingSlugs, true);

  const scoring = validateScoring(input);
  const errors = [
    ...errorsOf([
      ["name", nameMessages],
      ["clubId", clubErrors(clubId, context.clubIds, "federation")],
    ]),
    ...(scoring.ok ? [] : scoring.errors),
  ];
  if (errors.length || !scoring.ok) return { ok: false, errors };
  return { ok: true, value: { slug, name, clubId, scoring: scoring.value } };
}
