import type { ScoringRule } from "./parse-sets";

// A tournament's scoring: how many sets a match is played to and the target
// of each set. Two shapes exist: the stored JSON of `tournaments.scoring`
// (`{ bestOf, targets }`, src/db/schema.ts) and the domain `ScoringRule`
// (`{ mejorDe, tantos }`, ./parse-sets.ts) that `parseSets` reads. This
// module is the one place that maps between them, and the one place that
// validates a scoring typed in the admin. Pure, no database access.

/** A tournament's scoring as stored (`tournaments.scoring`). */
export type TournamentScoring = { bestOf: number; targets: number[] };

/** The federation scoring, the default of a new tournament. */
export const DEFAULT_SCORING: TournamentScoring = {
  bestOf: 3,
  targets: [12, 12, 7],
};

/** The most sets a match may be played to (and target fields in the form). */
export const MAX_BEST_OF = 5;

/** The domain rule `parseSets` reads, from the stored scoring. */
export function scoringRuleOf(scoring: TournamentScoring): ScoringRule {
  return { mejorDe: scoring.bestOf, tantos: [...scoring.targets] };
}

/** The stored scoring of a domain rule. */
export function scoringOf(rule: ScoringRule): TournamentScoring {
  return { bestOf: rule.mejorDe, targets: [...rule.tantos] };
}

/** The JSON text stored in `tournaments.scoring`. */
export function serializeScoring(scoring: TournamentScoring): string {
  return JSON.stringify({ bestOf: scoring.bestOf, targets: scoring.targets });
}

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/**
 * Whether a scoring is one `parseSets` accepts and the form can show: best
 * of 1 to {@link MAX_BEST_OF} sets, one positive integer target per set.
 */
export function isValidScoring(value: unknown): value is TournamentScoring {
  if (typeof value !== "object" || value === null) return false;
  const { bestOf, targets } = value as Record<string, unknown>;
  return (
    isPositiveInteger(bestOf) &&
    bestOf <= MAX_BEST_OF &&
    Array.isArray(targets) &&
    targets.length === bestOf &&
    targets.every(isPositiveInteger)
  );
}

/**
 * The scoring stored as `text`, or `undefined` when it is not valid JSON or
 * not a scoring `parseSets` accepts.
 */
export function parseStoredScoring(
  text: string
): TournamentScoring | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  return isValidScoring(value)
    ? { bestOf: value.bestOf, targets: [...value.targets] }
    : undefined;
}

/** A form field of the scoring. */
export type ScoringField = "bestOf" | "targets";

export type ScoringFieldError = { field: ScoringField; message: string };

/**
 * The scoring as typed: "Mejor de" and one text per set field, in order
 * (fields left empty at the end are ignored).
 */
export type ScoringInput = { bestOf: string; targets: readonly string[] };

export type ScoringValidation =
  | { ok: true; value: TournamentScoring }
  | { ok: false; errors: ScoringFieldError[] };

export const SCORING_MESSAGES = {
  bestOfRequired: "Elegí a cuántos sets se juega el partido.",
  bestOfInvalid: `«Mejor de» tiene que ser un número entero entre 1 y ${MAX_BEST_OF}.`,
  targetMissing: (set: number) => `Falta el tanto del set ${set}.`,
  targetInvalid: (set: number) =>
    `El tanto del set ${set} tiene que ser un número entero mayor que 0.`,
  targetCount: (bestOf: number, count: number) =>
    `Mejor de ${bestOf} necesita el tanto de ${bestOf} ${bestOf === 1 ? "set" : "sets"}. Cargaste ${count}.`,
} as const;

const DIGITS = /^\d+$/;

/** A typed whole number, or `undefined` when it is not one. */
function wholeNumber(text: string): number | undefined {
  if (!DIGITS.test(text)) return undefined;
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : undefined;
}

/**
 * Validates a scoring typed in the admin: "Mejor de" is a whole number from
 * 1 to {@link MAX_BEST_OF}, every set up to the last one filled has a
 * positive whole target, and there is exactly one target per set, so the
 * result is always a scoring `parseSets` accepts.
 */
export function validateScoring(input: ScoringInput): ScoringValidation {
  const errors: ScoringFieldError[] = [];

  const bestOfText = input.bestOf.trim();
  const bestOf = wholeNumber(bestOfText);
  if (!bestOfText) {
    errors.push({ field: "bestOf", message: SCORING_MESSAGES.bestOfRequired });
  } else if (bestOf === undefined || bestOf < 1 || bestOf > MAX_BEST_OF) {
    errors.push({ field: "bestOf", message: SCORING_MESSAGES.bestOfInvalid });
  }

  // Empty fields after the last filled one are not sets.
  const texts = input.targets.map(text => text.trim());
  while (texts.length > 0 && texts[texts.length - 1] === "") texts.pop();

  const targets: number[] = [];
  texts.forEach((text, index) => {
    const set = index + 1;
    const target = wholeNumber(text);
    if (!text) {
      errors.push({
        field: "targets",
        message: SCORING_MESSAGES.targetMissing(set),
      });
    } else if (target === undefined || target < 1) {
      errors.push({
        field: "targets",
        message: SCORING_MESSAGES.targetInvalid(set),
      });
    } else {
      targets.push(target);
    }
  });

  const setsChecked = errors.length === 0;
  if (setsChecked && bestOf !== undefined && targets.length !== bestOf) {
    errors.push({
      field: "targets",
      message: SCORING_MESSAGES.targetCount(bestOf, targets.length),
    });
  }

  if (errors.length > 0 || bestOf === undefined) {
    return { ok: false, errors };
  }
  return { ok: true, value: { bestOf, targets } };
}

/** The scoring as the form shows it: "Mejor de" and one text per set field. */
export function scoringFormValues(scoring: TournamentScoring): {
  bestOf: string;
  targets: string[];
} {
  return {
    bestOf: String(scoring.bestOf),
    targets: Array.from({ length: MAX_BEST_OF }, (_, index) =>
      scoring.targets[index] === undefined ? "" : String(scoring.targets[index])
    ),
  };
}

/** The scoring in plain words: "Mejor de 3 sets, a 12, 12 y 7 tantos". */
export function describeScoring(scoring: TournamentScoring): string {
  const sets =
    scoring.bestOf === 1 ? "1 set" : `Mejor de ${scoring.bestOf} sets`;
  const targets = scoring.targets.map(String);
  const list =
    targets.length > 1
      ? `${targets.slice(0, -1).join(", ")} y ${targets[targets.length - 1]}`
      : targets.join("");
  return `${sets}, a ${list} tantos`;
}
