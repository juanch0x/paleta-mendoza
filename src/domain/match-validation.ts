import { isRealDay, isRealTime } from "./match-schedule";
import { cleanZone } from "./pair-validation";

// The matches of a tournament as the admin creates and edits them, and as a
// future bulk loader will: pure functions, the typed input and the current
// state (the categories, the stages, the tournament's pairs and match
// numbers) in, errors or a cleaned match out. No request or database
// object, so a script can reuse them. Messages are UI copy (Spanish).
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
  | "number"
  | "date"
  | "time"
  | "sideA"
  | "sideB"
  | "note";

/** The fields in form order (the error summary follows it). */
export const MATCH_FIELDS: readonly MatchField[] = [
  "categoryId",
  "stageId",
  "zone",
  "number",
  "date",
  "time",
  "sideA",
  "sideB",
  "note",
];

export type MatchFieldError = { field: MatchField; message: string };

/**
 * A match as typed in the form. A side is a pair id, or empty for "a
 * definir". The date is `YYYY-MM-DD` (a date input) or `D/M/YYYY` (typed
 * where the browser has no date input); the time is `HH:MM` or `H:MM`.
 */
export type MatchFormInput = Record<MatchField, string>;

/** A match to write. */
export type MatchInput = {
  categoryId: string;
  stageId: string;
  /** One letter or digit, or `null`; required for the `grupo` stage. */
  zone: string | null;
  number: number;
  /** `YYYY-MM-DDTHH:MM`, Mendoza local time. */
  scheduledAt: string;
  /** A pair id, or `null` for "a definir". */
  sideA: number | null;
  sideB: number | null;
  note: string | null;
};

/** What a match is checked against. */
export type MatchState = {
  categories: readonly { id: string; name: string }[];
  stages: readonly { id: string; name: string }[];
  /** Every pair of the tournament, any category. */
  pairs: readonly { id: number; categoryId: string }[];
  /** Every match of the tournament: its id and number. */
  matches: readonly { id: number; number: number }[];
  /**
   * The match being edited, when editing (it is among `matches`): with a
   * result, its category and sides as stored, which must stay as they are.
   */
  editing?: {
    id: number;
    hasResult: boolean;
    categoryId: string;
    sideA: number | null;
    sideB: number | null;
  };
};

/** The stage that needs a zone. */
export const GROUP_STAGE = "grupo";

export const MATCH_NOTE_MAX_LENGTH = 200;

export const MATCH_MESSAGES = {
  categoryRequired: "Elegí la categoría del partido.",
  categoryUnknown: "Esa categoría no está en la lista. Elegí una de la lista.",
  stageRequired: "Elegí la etapa del partido.",
  stageUnknown: "Esa etapa no está en la lista. Elegí una de la lista.",
  zoneRequired:
    "Un partido de grupo necesita la zona. Escribila, por ejemplo A.",
  zoneInvalid: "La zona es una sola letra o un número, por ejemplo A o 1.",
  numberRequired: "Escribí el número del partido.",
  numberInvalid:
    "El número del partido es un número entero mayor que 0, por ejemplo 12.",
  numberTaken: (number: number, free: number) =>
    `Ya hay un partido con el número ${number} en este torneo. Usá otro, por ejemplo el ${free}.`,
  dateRequired: "Elegí el día del partido.",
  dateInvalid: "Esa fecha no existe. Revisá el día y el mes.",
  timeRequired: "Elegí la hora del partido.",
  timeInvalid: "Esa hora no existe. Escribila así: 18:30.",
  sideUnknown: "Esa pareja no está en este torneo. Elegí una de la lista.",
  sideWrongCategory: (category: string) =>
    `Esa pareja no es de ${category}. Elegí una pareja de ${category} o «A definir».`,
  sameSides: "Elegí dos parejas distintas.",
  sidesLocked:
    "Este partido ya tiene resultado, así que las parejas no se cambian. Borrá el resultado primero.",
  noteTooLong: `La nota puede tener hasta ${MATCH_NOTE_MAX_LENGTH} letras.`,
} as const;

/** The number a new match gets offered: one more than the highest. */
export function nextMatchNumber(numbers: readonly number[]): number {
  return numbers.length ? Math.max(...numbers) + 1 : 1;
}

/** A typed date as `YYYY-MM-DD` when it reads as one; else as typed. */
export function cleanDay(raw: string): string {
  const typed = raw.trim();
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(typed);
  if (!local) return typed;
  const [, date, month, year] = local;
  return `${year}-${month.padStart(2, "0")}-${date.padStart(2, "0")}`;
}

/** A typed time as `HH:MM` when it reads as one; else as typed. */
export function cleanTime(raw: string): string {
  const typed = raw.trim();
  const short = /^(\d):(\d{2})$/.exec(typed);
  return short ? `0${short[1]}:${short[2]}` : typed;
}

/** A side as typed: a pair id, `null` for "a definir", or `NaN` if garbage. */
function readSide(raw: string): number | null {
  const typed = raw.trim();
  if (typed === "") return null;
  return /^[1-9][0-9]{0,15}$/.test(typed) ? Number(typed) : Number.NaN;
}

/**
 * A typed match checked against the current state: the match to write, or
 * every field error (at most one per field), in form order. Checks: a known
 * category and stage; a zone of one letter or digit, required for `grupo`;
 * a whole number above 0 that no other match of the tournament has; a real
 * date and time; each side "a definir" or a pair of the match's category in
 * this tournament; two different sides; a note of at most
 * {@link MATCH_NOTE_MAX_LENGTH} characters. While the match has a result,
 * its category and both sides stay exactly as stored: the sets are stored
 * from side A's view, so even swapping A and B would flip the winner.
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

  const zone = cleanZone(form.zone);
  if (zone !== null && !/^[A-Z0-9]$/.test(zone))
    fail("zone", MATCH_MESSAGES.zoneInvalid);
  else if (zone === null && stageId === GROUP_STAGE)
    fail("zone", MATCH_MESSAGES.zoneRequired);

  const typedNumber = form.number.trim();
  const number = /^[0-9]{1,6}$/.test(typedNumber)
    ? Number(typedNumber)
    : Number.NaN;
  const others = state.matches.filter(m => m.id !== state.editing?.id);
  if (!typedNumber) fail("number", MATCH_MESSAGES.numberRequired);
  else if (!(number > 0)) fail("number", MATCH_MESSAGES.numberInvalid);
  else if (others.some(m => m.number === number))
    fail(
      "number",
      MATCH_MESSAGES.numberTaken(
        number,
        nextMatchNumber(state.matches.map(m => m.number))
      )
    );

  const day = cleanDay(form.date);
  if (!day) fail("date", MATCH_MESSAGES.dateRequired);
  else if (!isRealDay(day)) fail("date", MATCH_MESSAGES.dateInvalid);
  const time = cleanTime(form.time);
  if (!time) fail("time", MATCH_MESSAGES.timeRequired);
  else if (!isRealTime(time)) fail("time", MATCH_MESSAGES.timeInvalid);

  const sides = { sideA: readSide(form.sideA), sideB: readSide(form.sideB) };
  const { editing } = state;
  if (editing?.hasResult) {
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
      number,
      scheduledAt: `${day}T${time}`,
      sideA: sides.sideA,
      sideB: sides.sideB,
      note: note || null,
    },
  };
}
