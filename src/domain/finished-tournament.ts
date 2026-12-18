/**
 * Corrections to a finished tournament (issue 30). The admin may still fix
 * its pairs, matches and results, but a finished tournament must keep
 * passing the finish checks: every save is checked on the tournament as it
 * would be after the change, and refused when it would fail them. Pure:
 * the handlers read the tournament, describe their change here, and write
 * only when this finds no problem.
 */

import type { ScoringRule } from "./parse-sets.js";
import { finishProblems } from "./tournament-finish.js";

/** A pair as the finish checks see it: only its category counts. */
export type FinishedPair = { id: number; categoryId: string };

/** A match as the finish checks see it. `sets` is `null` without a result. */
export type FinishedMatch = {
  id: number;
  categoryId: string;
  stageId: string;
  sets: readonly (readonly [number, number])[] | null;
};

/** What the finish checks read of a tournament: its pairs and matches. */
export type FinishedState = {
  pairs: readonly FinishedPair[];
  matches: readonly FinishedMatch[];
};

/** One save on a finished tournament, as it changes what the checks read. */
export type FinishedChange =
  | { kind: "add-pair"; categoryId: string }
  | { kind: "edit-pair"; id: number; categoryId: string }
  | { kind: "add-match"; categoryId: string; stageId: string }
  | { kind: "edit-match"; id: number; categoryId: string; stageId: string }
  | { kind: "delete-match"; id: number }
  | {
      kind: "save-result";
      id: number;
      sets: readonly (readonly [number, number])[];
    }
  | { kind: "clear-result"; id: number };

/** The tournament as it would be after `change`. Never changes `state`. */
export function applyFinishedChange(
  state: FinishedState,
  change: FinishedChange
): FinishedState {
  const matches = (edit: (match: FinishedMatch) => FinishedMatch) =>
    state.matches.map(match =>
      "id" in change && match.id === change.id ? edit(match) : match
    );
  switch (change.kind) {
    case "add-pair":
      return {
        ...state,
        pairs: [...state.pairs, { id: newId(state.pairs), ...change }],
      };
    case "edit-pair":
      return {
        ...state,
        pairs: state.pairs.map(pair =>
          pair.id === change.id
            ? { ...pair, categoryId: change.categoryId }
            : pair
        ),
      };
    case "add-match":
      return {
        ...state,
        matches: [
          ...state.matches,
          {
            id: newId(state.matches),
            categoryId: change.categoryId,
            stageId: change.stageId,
            sets: null,
          },
        ],
      };
    case "edit-match":
      return {
        ...state,
        matches: matches(match => ({
          ...match,
          categoryId: change.categoryId,
          stageId: change.stageId,
        })),
      };
    case "delete-match":
      return {
        ...state,
        matches: state.matches.filter(match => match.id !== change.id),
      };
    case "save-result":
      return {
        ...state,
        matches: matches(match => ({ ...match, sets: change.sets })),
      };
    case "clear-result":
      return {
        ...state,
        matches: matches(match => ({ ...match, sets: null })),
      };
  }
}

/** An id no row of `rows` has, for a row the change would add. */
const newId = (rows: readonly { id: number }[]) =>
  Math.max(0, ...rows.map(row => row.id)) + 1;

/** A finish problem the tournament would have after a change. */
export type FinishedProblem =
  | { kind: "no-pairs" }
  | { kind: "no-matches" }
  | { kind: "no-result"; match: FinishedMatch }
  | { kind: "invalid-result"; match: FinishedMatch }
  | { kind: "no-final"; categoria: string };

/**
 * Every finish problem the tournament would have after `change` (the
 * finish checks of `finishProblems`, with its pairs counted), in their
 * order; empty when the change may be saved.
 */
export function finishedChangeProblems(
  state: FinishedState,
  change: FinishedChange,
  scoringRule: ScoringRule
): FinishedProblem[] {
  const after = applyFinishedChange(state, change);
  const problems = finishProblems(
    {
      parejas: after.pairs.map(pair => ({ categoria: pair.categoryId })),
      partidos: after.matches.map(match => ({
        id: String(match.id),
        categoria: match.categoryId,
        fase: match.stageId,
        sets: match.sets ?? [],
        match,
      })),
    },
    scoringRule
  );
  return problems.map((problem): FinishedProblem => {
    if (problem.kind === "no-result" || problem.kind === "invalid-result")
      return { kind: problem.kind, match: problem.match.match };
    return problem;
  });
}

/** How a screen names what a problem is about. */
export type FinishedNames = {
  category: (id: string) => string;
  /** The match in a few words: category, stage, day and time, pairs. */
  match: (match: FinishedMatch) => string;
};

/** One problem in plain words, as the tournament would be after the change. */
export function describeFinishedProblem(
  problem: FinishedProblem,
  names: FinishedNames
): string {
  switch (problem.kind) {
    case "no-pairs":
      return "El torneo quedaría sin parejas.";
    case "no-matches":
      return "El torneo quedaría sin partidos.";
    case "no-result":
      return `Un partido quedaría sin resultado: ${names.match(problem.match)}.`;
    case "invalid-result":
      return `El resultado no estaría completo: ${names.match(problem.match)}.`;
    case "no-final":
      return `${names.category(problem.categoria)} quedaría sin final.`;
  }
}

/** The title over the problems of a refused save. */
export function finishedRefusalTitle(count: number): string {
  const lead =
    "No se guardó nada. Con este cambio el torneo terminado no pasaría la revisión";
  return count === 1 ? `${lead}:` : `${lead} por estas ${count} cosas:`;
}
