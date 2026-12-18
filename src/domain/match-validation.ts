import { isRealDay, isRealTime } from "./match-schedule";
import { cleanZone } from "./pair-validation";

// The matches of a tournament as the admin creates and edits them, and as a
// future bulk loader will: pure functions, the typed input and the current
// state (the categories, the stages, the tournament's pairs, today in
// Mendoza) in, errors or a cleaned match out. No request or database
// object, so a script can reuse them. Messages are UI copy (Spanish).
//
// The match number is not typed: the store gives a new match the next
// number of its tournament (src/data/repositories/d1.ts).
//
// The database repeats the rules as its last guard: `matches_distinct_sides`,
// `matches_sets_need_sides`, `matches_scheduled_at`, `matches_zone`,
// `matches_grupo_has_zone`, the composite foreign keys to `pairs` (a side is
// a pair of the same tournament and category) and
// `matches_tournament_number_unique`.

/** A form field of a match. */
export type MatchField =
  | "categoryId"
  | "stageId"
  | "zone"
  | "scheduledAt"
  | "sideA"
  | "sideB"
  | "note";

/** The fields in form order (the error summary follows it). */
export const MATCH_FIELDS: readonly MatchField[] = [
  "categoryId",
  "stageId",
  "zone",
  "scheduledAt",
  "sideA",
  "sideB",
  "note",
];

export type MatchFieldError = { field: MatchField; message: string };

/**
 * A match as typed in the form. A side is a pair id, or empty for "a
 * definir". `scheduledAt` is what a `datetime-local` input sends:
 * `YYYY-MM-DDTHH:MM`, Mendoza local time.
 */
export type MatchFormInput = Record<MatchField, string>;

/** A match to write. */
export type MatchInput = {
  categoryId: string;
  stageId: string;
  /** A zone of the category's pairs for a group match; else `null`. */
  zone: string | null;
  /** `YYYY-MM-DDTHH:MM`, Mendoza local time. */
  scheduledAt: string;
  /** A pair id, or `null` for "a definir". */
  sideA: number | null;
  sideB: number | null;
  note: string | null;
};

/** A pair as the match checks see it. */
export type MatchPairFacts = {
  id: number;
  categoryId: string;
  zone: string | null;
};

/** What a match is checked against. */
export type MatchState = {
  categories: readonly { id: string; name: string }[];
  stages: readonly { id: string; name: string }[];
  /** Every pair of the tournament, any category. */
  pairs: readonly MatchPairFacts[];
  /** Today in Mendoza, `YYYY-MM-DD` (`mendozaToday`). */
  today: string;
  /**
   * The tournament's other matches as the same-time check sees them (any
   * category). The edited match itself may be among them: it is skipped.
   */
  timetable: readonly MatchSlot[];
  /**
   * The match being edited, when editing: its date as stored (a past date
   * may stay), and, with a result, its category and sides as stored, which
   * must stay as they are.
   */
  editing?: {
    id: number;
    hasResult: boolean;
    categoryId: string;
    sideA: number | null;
    sideB: number | null;
    scheduledAt: string | null;
  };
  /**
   * A correction to a finished tournament (issue 30): any past date may be
   * chosen, and a match with a result may get other sides (the result
   * stays as stored), though never "a definir". The finish checks run on
   * top, in the handler.
   */
  finished?: boolean;
};

/** The stage that needs a zone. */
export const GROUP_STAGE = "grupo";

export const MATCH_NOTE_MAX_LENGTH = 200;

export const MATCH_MESSAGES = {
  categoryRequired: "Elegí la categoría del partido.",
  categoryUnknown: "Esa categoría no está en la lista. Elegí una de la lista.",
  stageRequired: "Elegí la etapa del partido.",
  stageUnknown: "Esa etapa no está en la lista. Elegí una de la lista.",
  groupWithoutZones: (category: string) =>
    `Las parejas de ${category} no tienen zona. Si juegan en un solo grupo, poneles la zona A en Parejas; si no, elegí otra etapa.`,
  zoneRequired: "Elegí la zona del partido.",
  zoneUnknown: (category: string) =>
    `Esa zona no tiene parejas de ${category}. Elegí una de la lista.`,
  scheduledAtRequired: "Elegí el día y la hora del partido.",
  scheduledAtInvalid:
    "Esa fecha u hora no existe. Revisá el día, el mes y la hora.",
  timeRequired: "Elegí la hora del partido.",
  scheduledAtPast: "La fecha ya pasó. Elegí hoy o un día que venga.",
  sameTime: (match: string) =>
    `Ya hay un partido a esa hora: ${match}. Elegí otro horario.`,
  sideUnknown: "Esa pareja no está en este torneo. Elegí una de la lista.",
  sideWrongCategory: (category: string) =>
    `Esa pareja no es de ${category}. Elegí una pareja de ${category} o «A definir».`,
  sideWrongZone: (zone: string) =>
    `Esa pareja no es de la Zona ${zone}. Elegí una pareja de la Zona ${zone} o «A definir».`,
  sameSides: "Elegí dos parejas distintas.",
  sidesLocked:
    "Este partido ya tiene resultado, así que las parejas no se cambian. Borrá el resultado primero.",
  sidesRequiredWithResult:
    "Este partido tiene resultado: elegí las dos parejas que lo jugaron.",
  noteTooLong: `La nota puede tener hasta ${MATCH_NOTE_MAX_LENGTH} letras.`,
} as const;

/** The zones of a category's pairs, in order (none: the category has no zones). */
export function zonesOf(
  pairs: readonly MatchPairFacts[],
  categoryId: string
): string[] {
  return [
    ...new Set(
      pairs.flatMap(pair =>
        pair.categoryId === categoryId && pair.zone !== null ? [pair.zone] : []
      )
    ),
  ].sort();
}

/** A side as typed: a pair id, `null` for "a definir", or `NaN` if garbage. */
function readSide(raw: string): number | null {
  const typed = raw.trim();
  if (typed === "") return null;
  return /^[1-9][0-9]{0,15}$/.test(typed) ? Number(typed) : Number.NaN;
}

/** A stored match as the same-time check sees it. */
export type MatchSlot = {
  id: number;
  /** `YYYY-MM-DDTHH:MM`, or `null` for a match with no time yet. */
  scheduledAt: string | null;
  /** How the message names it: "Tercera · Ana Díaz / Beto Paz vs A definir". */
  label: string;
};

/**
 * Another match of the tournament at exactly `scheduledAt` (same day and
 * minute), in any category, if any. Matches with no time never clash, and
 * the edited match (`editingId`) does not clash with itself. Pure.
 *
 * V1 single-court assumption (owner, 2026-12-14): no two matches of a
 * tournament are played at the same time. This check names the clashing
 * match in the form; the store enforces the same rule at write time
 * (`timeFree` in src/data/repositories/d1.ts, a NOT EXISTS in the INSERT
 * and the UPDATE, no UNIQUE index), so two near-simultaneous saves cannot
 * both land. When a court column appears, the rule becomes "same time and
 * same court": change this function and `timeFree`.
 */
export function sameTimeMatch<T extends MatchSlot>(
  scheduledAt: string,
  timetable: readonly T[],
  editingId?: number
): T | undefined {
  return timetable.find(
    other =>
      other.id !== editingId &&
      other.scheduledAt !== null &&
      other.scheduledAt === scheduledAt
  );
}

const SCHEDULED_AT = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/;

/**
 * A typed match checked against the current state: the match to write, or
 * every field error (at most one per field), in form order. Checks: a known
 * category and stage; for a group match, a zone among the category's pair
 * zones (a category without zones has no group matches), any other stage
 * stores no zone; a real date and time in 2000 to 2099, not before today in
 * Mendoza (only when the date is new: an edit that keeps a past date is
 * fine); no other match of the tournament at the same day and minute
 * ({@link sameTimeMatch}; only when the time is new, likewise); each side "a definir" or a pair of the match's category (and of
 * its zone, for a group match) in this tournament; two different sides; a
 * note of at most {@link MATCH_NOTE_MAX_LENGTH} characters. While the match
 * has a result, its category and both sides stay exactly as stored: the
 * sets are stored from side A's view, so even swapping A and B would flip
 * the winner.
 */
export function checkMatch(
  form: MatchFormInput,
  state: MatchState
): { ok: true; value: MatchInput } | { ok: false; errors: MatchFieldError[] } {
  const errors: MatchFieldError[] = [];
  const fail = (field: MatchField, message: string) => {
    if (!errors.some(error => error.field === field))
      errors.push({ field, message });
  };

  const categoryId = form.categoryId.trim();
  const category = state.categories.find(c => c.id === categoryId);
  if (!categoryId) fail("categoryId", MATCH_MESSAGES.categoryRequired);
  else if (!category) fail("categoryId", MATCH_MESSAGES.categoryUnknown);

  const stageId = form.stageId.trim();
  if (!stageId) fail("stageId", MATCH_MESSAGES.stageRequired);
  else if (!state.stages.some(s => s.id === stageId))
    fail("stageId", MATCH_MESSAGES.stageUnknown);

  // A zone only for a group match, and then one of the category's.
  const group = stageId === GROUP_STAGE;
  const zones = category ? zonesOf(state.pairs, category.id) : [];
  const typedZone = cleanZone(form.zone);
  let zone: string | null = null;
  if (group && category) {
    if (zones.length === 0)
      fail("stageId", MATCH_MESSAGES.groupWithoutZones(category.name));
    else if (typedZone === null) fail("zone", MATCH_MESSAGES.zoneRequired);
    else if (!zones.includes(typedZone))
      fail("zone", MATCH_MESSAGES.zoneUnknown(category.name));
    else zone = typedZone;
  }

  const scheduledAt = form.scheduledAt.trim();
  const parts = SCHEDULED_AT.exec(scheduledAt);
  const storedDay = state.editing?.scheduledAt?.slice(0, 10);
  if (!scheduledAt) fail("scheduledAt", MATCH_MESSAGES.scheduledAtRequired);
  else if (!parts || !isRealDay(parts[1]) || !isRealTime(parts[2]))
    fail("scheduledAt", MATCH_MESSAGES.scheduledAtInvalid);
  else if (!state.finished && parts[1] < state.today && parts[1] !== storedDay)
    fail("scheduledAt", MATCH_MESSAGES.scheduledAtPast);
  else if (scheduledAt !== state.editing?.scheduledAt) {
    // As the past-day rule: only on create or when the time changes, so a
    // clash stored before this rule does not block editing other fields.
    const clash = sameTimeMatch(
      scheduledAt,
      state.timetable,
      state.editing?.id
    );
    if (clash) fail("scheduledAt", MATCH_MESSAGES.sameTime(clash.label));
  }

  const sides = { sideA: readSide(form.sideA), sideB: readSide(form.sideB) };
  const { editing } = state;
  if (editing?.hasResult && state.finished) {
    for (const field of ["sideA", "sideB"] as const)
      if (sides[field] === null)
        fail(field, MATCH_MESSAGES.sidesRequiredWithResult);
  } else if (editing?.hasResult) {
    if (categoryId !== editing.categoryId)
      fail("categoryId", MATCH_MESSAGES.sidesLocked);
    for (const field of ["sideA", "sideB"] as const)
      if (sides[field] !== editing[field])
        fail(field, MATCH_MESSAGES.sidesLocked);
  }
  for (const field of ["sideA", "sideB"] as const) {
    const id = sides[field];
    if (id === null) continue;
    const pair = state.pairs.find(p => p.id === id);
    if (!pair) fail(field, MATCH_MESSAGES.sideUnknown);
    else if (category && pair.categoryId !== category.id)
      fail(field, MATCH_MESSAGES.sideWrongCategory(category.name));
    else if (zone !== null && pair.zone !== zone)
      fail(field, MATCH_MESSAGES.sideWrongZone(zone));
  }
  if (sides.sideA !== null && sides.sideA === sides.sideB)
    fail("sideB", MATCH_MESSAGES.sameSides);

  const note = form.note.trim();
  if (note.length > MATCH_NOTE_MAX_LENGTH)
    fail("note", MATCH_MESSAGES.noteTooLong);

  if (errors.length) {
    const order = (field: MatchField) => MATCH_FIELDS.indexOf(field);
    return {
      ok: false,
      errors: errors.sort((a, b) => order(a.field) - order(b.field)),
    };
  }
  return {
    ok: true,
    value: {
      categoryId,
      stageId,
      zone,
      scheduledAt,
      sideA: sides.sideA,
      sideB: sides.sideB,
      note: note || null,
    },
  };
}

/** A match as the repeated-pairing check sees it. */
export type MatchPairing = {
  id: number;
  categoryId: string;
  stageId: string;
  zone: string | null;
  sideA: number | null;
  sideB: number | null;
};

const sameSides = (
  a: Pick<MatchPairing, "sideA" | "sideB">,
  b: Pick<MatchPairing, "sideA" | "sideB">
) =>
  (a.sideA === b.sideA && a.sideB === b.sideB) ||
  (a.sideA === b.sideB && a.sideB === b.sideA);

/**
 * Another match with the same two pairs (in either order) in the same
 * category, stage and zone, if any: allowed, but only once the user
 * confirmed it. Only when both sides are pairs, and on an edit only when
 * the sides change (an edit of the date of a repeated match asks nothing).
 * Pure.
 */
export function repeatedPairing(
  match: MatchInput,
  matches: readonly MatchPairing[],
  editing?: Pick<MatchPairing, "id" | "sideA" | "sideB">
): MatchPairing | undefined {
  if (match.sideA === null || match.sideB === null) return undefined;
  if (editing && sameSides(match, editing)) return undefined;
  return matches.find(
    other =>
      other.id !== editing?.id &&
      other.categoryId === match.categoryId &&
      other.stageId === match.stageId &&
      other.zone === match.zone &&
      sameSides(other, match)
  );
}
