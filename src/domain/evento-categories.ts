import { codePointLength, stripInvisible } from "./slug";
import {
  validateScoring,
  type ScoringField,
  type ScoringInput,
  type TournamentScoring,
} from "./tournament-scoring";

// The categories of an evento (issue 36): free names ("Núcleo A", "Goma
// B"), an order, and a scoring each, with the shape and the validation of a
// federation tournament's scoring (./tournament-scoring.ts). Where the
// federation has one scoring per tournament and official categories, an
// evento has one scoring per category and its own names: this module is
// that difference. Pure, no database access. Messages are UI copy.

/** A new evento category's scoring: one set to 21 (Núcleo GYE's). */
export const EVENTO_DEFAULT_SCORING: TournamentScoring = {
  bestOf: 1,
  targets: [21],
};

export const CATEGORY_NAME_MAX_LENGTH = 40;

export const CATEGORY_MESSAGES = {
  nameRequired: "Escribí el nombre de la categoría.",
  nameTooLong: `El nombre puede tener hasta ${CATEGORY_NAME_MAX_LENGTH} caracteres.`,
  nameTaken:
    "Ya hay una categoría con ese nombre en este evento. Escribí otro nombre.",
} as const;

/** A form field of a category. */
export type CategoryField = "name" | ScoringField;

export type CategoryFieldError = { field: CategoryField; message: string };

export type CategoryValidation<T> =
  | { ok: true; value: T }
  | { ok: false; errors: CategoryFieldError[] };

/** Strips invisible characters, trims and collapses repeated spaces. */
export function cleanCategoryName(raw: string): string {
  return stripInvisible(raw).trim().replace(/\s+/g, " ");
}

/**
 * What makes two names the same category: case and accents do not count
 * ("Núcleo A" and "nucleo a" are one), any other character does.
 */
export function categoryNameKey(name: string): string {
  return cleanCategoryName(name)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

/**
 * Validates a category's name against the other names of its evento
 * (`otherNames`: every category but the one being renamed).
 */
export function validateCategoryName(
  raw: string,
  otherNames: readonly string[]
): CategoryValidation<string> {
  const name = cleanCategoryName(raw);
  const taken = new Set(otherNames.map(categoryNameKey));
  const message = !name
    ? CATEGORY_MESSAGES.nameRequired
    : codePointLength(name) > CATEGORY_NAME_MAX_LENGTH
      ? CATEGORY_MESSAGES.nameTooLong
      : taken.has(categoryNameKey(name))
        ? CATEGORY_MESSAGES.nameTaken
        : undefined;
  return message
    ? { ok: false, errors: [{ field: "name", message }] }
    : { ok: true, value: name };
}

/** A new category as stored, without its order (the store puts it last). */
export type NewCategory = { name: string; scoring: TournamentScoring };

/** Validates a new category: its name and its scoring. */
export function validateNewCategory(
  input: { name: string } & ScoringInput,
  context: { otherNames: readonly string[] }
): CategoryValidation<NewCategory> {
  const name = validateCategoryName(input.name, context.otherNames);
  const scoring = validateScoring(input);
  if (name.ok && scoring.ok) {
    return { ok: true, value: { name: name.value, scoring: scoring.value } };
  }
  return {
    ok: false,
    errors: [
      ...(name.ok ? [] : name.errors),
      ...(scoring.ok ? [] : scoring.errors),
    ],
  };
}

/** A category's scoring in a row: "al mejor de 1 a 21", "al mejor de 3 a 12 · 12 · 7". */
export function categoryScoringPhrase(scoring: TournamentScoring): string {
  return `al mejor de ${scoring.bestOf} a ${scoring.targets.join(" · ")}`;
}

/** "Sin parejas", "1 pareja", "6 parejas". */
export function pairsCountLabel(count: number): string {
  if (count === 0) return "Sin parejas";
  return count === 1 ? "1 pareja" : `${count} parejas`;
}

/** Up or down in the list of an evento's categories. */
export type MoveDirection = "up" | "down";

/**
 * The category that trades places with `id` when it moves `direction`, in
 * the order given (the screen's), or `undefined` at that end of the list
 * or when `id` is not there.
 */
export function moveNeighbor<T extends { id: number }>(
  ordered: readonly T[],
  id: number,
  direction: MoveDirection
): T | undefined {
  const index = ordered.findIndex(category => category.id === id);
  if (index < 0) return undefined;
  return ordered[direction === "up" ? index - 1 : index + 1];
}
