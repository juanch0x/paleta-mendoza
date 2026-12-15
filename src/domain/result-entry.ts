import {
  isFinishedSet,
  parseSets,
  setsProblem,
  setsToWinOf,
  type ScoringRule,
} from "./parse-sets";
import type { SetScore } from "./types";

// The result form of a match (issue 24): a scoreboard, one row per pair and
// one column per set, with a number input per side and set. Pure and free
// of server code, so the browser runs the same checks before sending
// anything (the modal on the matches page) and the server
// runs them again before writing. The rules themselves live in
// ./parse-sets.ts (`isFinishedSet`, `setsProblem`, `parseSets`); this module
// only reads the typed numbers, ties each problem to its set and words it
// for the form. v1 takes final results only: an incomplete set or result is
// refused.

/** One set as typed: side A's games and side B's games. */
export type SetInput = { a: string; b: string };

/** A problem with the typed result, shown next to set `set` (1-based). */
export type ResultError = { set: number; message: string };

export type ResultCheck =
  | { ok: true; sets: [number, number][] }
  | { ok: false; errors: ResultError[] };

export const RESULT_MESSAGES = {
  empty: "Cargá los números de cada set.",
  half: "Completá los dos números de este set.",
  notNumber: "Escribí solo números, sin letras ni signos.",
  tie: "Un set no puede terminar empatado.",
  target: (target: number) =>
    `Este set termina cuando una pareja llega a ${target}. Revisá los números.`,
  gap: "Falta este set. Cargalo antes de los que siguen.",
  missing: "Falta este set: con los anteriores todavía no hay ganador.",
  noWinner:
    "Con estos sets nadie ganó el partido. Revisá los números de cada set.",
  extra:
    "El partido ya se definió en los sets anteriores. Dejá este set vacío.",
} as const;

/** A typed number of games: up to three digits. */
const GAMES = /^[0-9]{1,3}$/;

/** The typed sets, padded or cut to the rule's sets, trimmed. */
const normalized = (inputs: readonly SetInput[], rule: ScoringRule) =>
  Array.from({ length: rule.mejorDe }, (_, index) => ({
    a: (inputs[index]?.a ?? "").trim(),
    b: (inputs[index]?.b ?? "").trim(),
  }));

/** A typed set as a score, when both numbers are whole numbers. */
function scoreOf(set: SetInput): SetScore | undefined {
  if (!GAMES.test(set.a) || !GAMES.test(set.b)) return undefined;
  return [Number(set.a), Number(set.b)];
}

/**
 * Checks a typed result against the tournament's scoring: every set up to
 * the last one typed is complete and finished (`isFinishedSet`: it ends
 * exactly at its target, with no tie), there are enough sets for a winner
 * and none after it (`setsProblem`). Empty sets at the end are ignored (the
 * form shows them all without JavaScript). Each error names its set, so
 * the form shows it next to that set.
 */
export function checkResult(
  inputs: readonly SetInput[],
  rule: ScoringRule
): ResultCheck {
  const typed = normalized(inputs, rule);
  const filled = (set: SetInput) => set.a !== "" || set.b !== "";
  let last = typed.length - 1;
  while (last >= 0 && !filled(typed[last])) last--;
  if (last < 0)
    return { ok: false, errors: [{ set: 1, message: RESULT_MESSAGES.empty }] };

  const errors: ResultError[] = [];
  const sets: [number, number][] = [];
  typed.slice(0, last + 1).forEach((set, index) => {
    const at = index + 1;
    if (!filled(set)) {
      errors.push({ set: at, message: RESULT_MESSAGES.gap });
      return;
    }
    if (set.a === "" || set.b === "") {
      errors.push({ set: at, message: RESULT_MESSAGES.half });
      return;
    }
    const score = scoreOf(set);
    if (!score) {
      errors.push({ set: at, message: RESULT_MESSAGES.notNumber });
      return;
    }
    const target = rule.tantos[index];
    if (!isFinishedSet(score, target)) {
      errors.push({
        set: at,
        message:
          score[0] === score[1]
            ? RESULT_MESSAGES.tie
            : RESULT_MESSAGES.target(target),
      });
      return;
    }
    sets.push([score[0], score[1]]);
  });
  if (errors.length) return { ok: false, errors };

  const problem = setsProblem(sets, rule);
  if (problem?.kind === "extra")
    return {
      ok: false,
      errors: [{ set: problem.index + 1, message: RESULT_MESSAGES.extra }],
    };
  if (problem?.kind === "missing")
    return {
      ok: false,
      errors: [
        sets.length < rule.mejorDe
          ? { set: sets.length + 1, message: RESULT_MESSAGES.missing }
          : { set: sets.length, message: RESULT_MESSAGES.noWinner },
      ],
    };

  // The last word is the shared parser's: the form never accepts what
  // `parseSets` would refuse.
  try {
    parseSets(sets.map(([a, b]) => `${a}-${b}`).join(" "), rule);
  } catch (error) {
    return {
      ok: false,
      errors: [
        {
          set: 1,
          message: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }
  return { ok: true, sets };
}

/**
 * How many sets, from the first, take games now (the form's scoreboard,
 * with JavaScript): the first set always, and each next one only while
 * every set before it is a finished set of its target (`isFinishedSet`)
 * and nobody has won the match yet. Best of 3: set 2 once set 1 is valid,
 * set 3 only at one set each. Pure.
 */
export function enabledSets(
  inputs: readonly SetInput[],
  rule: ScoringRule
): number {
  const typed = normalized(inputs, rule);
  const setsToWin = setsToWinOf(rule);
  const wins = [0, 0];
  let enabled = Math.min(1, rule.mejorDe);
  while (enabled < rule.mejorDe) {
    const score = scoreOf(typed[enabled - 1]);
    if (!score || !isFinishedSet(score, rule.tantos[enabled - 1])) break;
    wins[score[0] > score[1] ? 0 : 1]++;
    if (Math.max(...wins) >= setsToWin) break;
    enabled++;
  }
  return enabled;
}

/**
 * Which side won a set, when it is a finished set of `target` (its games
 * show bold, as on the match card); `undefined` while it is not. Pure.
 */
export function setWinner(
  set: SetInput,
  target: number
): "a" | "b" | undefined {
  const score = scoreOf({ a: set.a.trim(), b: set.b.trim() });
  if (!score || !isFinishedSet(score, target)) return undefined;
  return score[0] > score[1] ? "a" : "b";
}

/**
 * Whether a side's games, as typed so far, are complete: no further digit
 * could still make a score of a set to `target` ("1" could become 10, 11
 * or 12 in a set to 12, so it waits; "8", "0" or "12" cannot grow). The
 * form moves on to the next input only then. Pure.
 */
export function gamesComplete(
  value: string,
  target: number | undefined
): boolean {
  // No target (a set the scoring does not have): never complete.
  if (target === undefined || !Number.isFinite(target)) return false;
  if (!/^[0-9]+$/.test(value)) return false;
  const games = Number(value);
  return games === 0 || games * 10 > target;
}

/**
 * The scoring in one line: "Sets a 12 games.", or by set when the targets
 * differ: "Sets 1 y 2 a 12 games; set 3 a 7.".
 */
export function scoringHint(rule: ScoringRule): string {
  const targets = rule.tantos.slice(0, rule.mejorDe);
  if (targets.every(target => target === targets[0]))
    return `Sets a ${targets[0]} games.`;
  const runs: { from: number; to: number; target: number }[] = [];
  targets.forEach((target, index) => {
    const last = runs[runs.length - 1];
    if (last && last.target === target) last.to = index + 1;
    else runs.push({ from: index + 1, to: index + 1, target });
  });
  const named = (run: (typeof runs)[number]) => {
    if (run.from === run.to) return `set ${run.from}`;
    const numbers = Array.from(
      { length: run.to - run.from + 1 },
      (_, index) => run.from + index
    );
    return `sets ${listed(numbers)}`;
  };
  const text = runs
    .map((run, index) =>
      index === 0
        ? `${named(run)} a ${run.target} games`
        : `${named(run)} a ${run.target}`
    )
    .join("; ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** "2", "2 y 3", "2, 3 y 4". */
const listed = (numbers: readonly number[]) =>
  numbers.length === 1
    ? String(numbers[0])
    : `${numbers.slice(0, -1).join(", ")} y ${numbers[numbers.length - 1]}`;

/**
 * Why set `set` (1-based) takes no games yet, for screen readers: a set a
 * side needs to win waits for the one before it; a later one only plays
 * while nobody has won ("Solo si quedan 1 a 1" for the third of a best of
 * 3). Pure.
 */
export function disabledSetReason(set: number, rule: ScoringRule): string {
  const setsToWin = setsToWinOf(rule);
  if (set <= setsToWin) return `Se habilita al terminar el set ${set - 1}`;
  if (set === rule.mejorDe)
    return `Solo si quedan ${setsToWin - 1} a ${setsToWin - 1}`;
  return "Solo si nadie ganó todavía";
}

/**
 * The line under the scoreboard while disabled sets still hold games (the
 * form keeps them, in case the change before them is a slip, but does not
 * send them): "El set 3 no se va a guardar.", "Los sets 2 y 3 no se van a
 * guardar.". Empty when there are none. Pure.
 */
export function skippedSetsText(sets: readonly number[]): string {
  if (sets.length === 0) return "";
  return sets.length === 1
    ? `El set ${sets[0]} no se va a guardar.`
    : `Los sets ${listed(sets)} no se van a guardar.`;
}

/**
 * A walkover as the form takes it, the maximum in each set needed:
 * "12-0 12-0".
 */
export function walkoverText(rule: ScoringRule): string {
  return rule.tantos
    .slice(0, setsToWinOf(rule))
    .map(target => `${target}-0`)
    .join(" ");
}

/** A stored result as the form shows it: one line per set of the scoring. */
export function resultInputs(
  sets: readonly (readonly [number, number])[] | null,
  rule: ScoringRule
): SetInput[] {
  return Array.from({ length: rule.mejorDe }, (_, index) => {
    const set = sets?.[index];
    return set ? { a: String(set[0]), b: String(set[1]) } : { a: "", b: "" };
  });
}

/** A match in the order of a list, as "the next one to load" sees it. */
export type PendingCandidate = {
  id: number;
  /** In the current filtered list, without a result, with both pairs. */
  pending: boolean;
};

/**
 * The match to load next after saving `savedId`: the first pending one
 * after it in the list's date and time order (`ordered` holds every match
 * of the tournament in that order, the saved one included), or `undefined`
 * when none is left after it. Pure.
 */
export function nextPendingId(
  ordered: readonly PendingCandidate[],
  savedId: number
): number | undefined {
  const at = ordered.findIndex(match => match.id === savedId);
  return ordered.slice(at + 1).find(match => match.pending)?.id;
}
