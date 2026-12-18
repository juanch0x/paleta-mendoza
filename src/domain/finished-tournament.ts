/**
 * Corrections to a finished tournament (issue 30). The admin may still fix
 * its pairs, matches and results, but a finished tournament must keep
 * passing the finish checks: every save is checked on the tournament as it
 * would be after the change, and refused when it would fail them. Some
 * changes are refused whatever the checks say, because they would move a
 * stored result to where it was not played: a match with a result keeps
 * its category, stage and zone and is never deleted, and a pair keeps its
 * category while it plays matches and its zone while it has group
 * results (the store refuses the same writes). Pure: the handlers read the
 * tournament, describe their change here, and write only when this finds
 * no problem.
 */

import type { ScoringRule } from "./parse-sets.js";
import { finishProblems } from "./tournament-finish.js";

export type StoredSets = readonly (readonly [number, number])[];

/** A pair as the corrections see it. */
export type FinishedPair = {
  id: number;
  categoryId: string;
  zone: string | null;
};

/**
 * A match as the corrections see it. `sets` is `null` without a result,
 * and also when the stored sets cannot be read (`unreadable`).
 */
export type FinishedMatch = {
  id: number;
  categoryId: string;
  stageId: string;
  zone: string | null;
  sideA: number | null;
  sideB: number | null;
  sets: StoredSets | null;
  /** The stored sets are not a list of `[a, b]` numbers. */
  unreadable?: true;
};

/** What the corrections read of a tournament: its pairs and matches. */
export type FinishedState = {
  pairs: readonly FinishedPair[];
  matches: readonly FinishedMatch[];
};

/** One save on a finished tournament, as it changes what the checks read. */
export type FinishedChange =
  | { kind: "add-pair"; categoryId: string; zone: string | null }
  | { kind: "edit-pair"; id: number; categoryId: string; zone: string | null }
  | { kind: "add-match"; categoryId: string; stageId: string }
  | {
      kind: "edit-match";
      id: number;
      categoryId: string;
      stageId: string;
      zone: string | null;
      sideA: number | null;
      sideB: number | null;
    }
  | { kind: "delete-match"; id: number }
  | { kind: "save-result"; id: number; sets: StoredSets }
  | { kind: "clear-result"; id: number };

// ------------------------------------------------------------ the sides

/**
 * How new sides relate to the stored ones: the same, the same two pairs
 * on the other sides (`swap`), or at least one other pair (`replace`).
 */
export type SideChange = "same" | "swap" | "replace";

type Sides = { sideA: number | null; sideB: number | null };

export function sideChange(stored: Sides, next: Sides): SideChange {
  if (stored.sideA === next.sideA && stored.sideB === next.sideB) return "same";
  if (stored.sideA === next.sideB && stored.sideB === next.sideA) return "swap";
  return "replace";
}

/**
 * The sets from the other side's view. Sets are stored from side A's
 * view, so a swap of the sides writes them inverted: the same pair wins.
 */
export const invertSets = (sets: StoredSets): [number, number][] =>
  sets.map(([a, b]) => [b, a]);

/** The side that won more sets, or undefined on a tie. */
export function setWinner(sets: StoredSets): "a" | "b" | undefined {
  const a = sets.filter(([x, y]) => x > y).length;
  const b = sets.filter(([x, y]) => y > x).length;
  return a === b ? undefined : a > b ? "a" : "b";
}

/**
 * What a confirmation of new sides on a match with a result says: the
 * stored sets stay as they are, from side A's view, so the pair now on
 * the winning side wins.
 */
export function replacementWarning(winner: string | undefined): string {
  return winner
    ? `Con este cambio, el partido lo gana ${winner}.`
    : "Con este cambio, el partido queda empatado en sets.";
}

// ---------------------------------------------------------- the change

/**
 * The tournament as it would be after `change`. Never changes `state`. A
 * swap of a result's sides inverts its sets, as the store writes them.
 */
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
        pairs: [
          ...state.pairs,
          {
            id: newId(state.pairs),
            categoryId: change.categoryId,
            zone: change.zone,
          },
        ],
      };
    case "edit-pair":
      return {
        ...state,
        pairs: state.pairs.map(pair =>
          pair.id === change.id
            ? { ...pair, categoryId: change.categoryId, zone: change.zone }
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
            zone: null,
            sideA: null,
            sideB: null,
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
          zone: change.zone,
          sideA: change.sideA,
          sideB: change.sideB,
          sets:
            match.sets && sideChange(match, change) === "swap"
              ? invertSets(match.sets)
              : match.sets,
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
        matches: matches(match => {
          const fixed: FinishedMatch = { ...match, sets: change.sets };
          // A new result replaces the stored sets it could not read.
          delete fixed.unreadable;
          return fixed;
        }),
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

/** A reason a correction cannot be saved. */
export type FinishedProblem =
  // The change itself, whatever the finish checks say.
  | { kind: "pair-category-in-use" }
  | { kind: "pair-zone-has-results" }
  | { kind: "result-moves"; match: FinishedMatch }
  | { kind: "result-deleted"; match: FinishedMatch }
  // The finish checks, on the tournament after the change.
  | { kind: "no-pairs" }
  | { kind: "no-matches" }
  | { kind: "no-result"; match: FinishedMatch }
  | { kind: "invalid-result"; match: FinishedMatch }
  | { kind: "unreadable-result"; match: FinishedMatch }
  | { kind: "no-final"; categoria: string }
  | { kind: "two-finals"; categoria: string };

/** Whether `pair` plays a match of `state`, any side. */
const plays = (match: FinishedMatch, pairId: number) =>
  match.sideA === pairId || match.sideB === pairId;

/**
 * What the change itself may not do, whatever the finish checks say. The
 * store refuses the same writes (a pair's category and zone, a delete).
 */
export function changeRefusals(
  state: FinishedState,
  change: FinishedChange
): FinishedProblem[] {
  switch (change.kind) {
    case "edit-pair": {
      const pair = state.pairs.find(p => p.id === change.id);
      if (!pair) return [];
      const problems: FinishedProblem[] = [];
      if (
        pair.categoryId !== change.categoryId &&
        state.matches.some(match => plays(match, pair.id))
      )
        problems.push({ kind: "pair-category-in-use" });
      if (
        pair.zone !== change.zone &&
        state.matches.some(
          match =>
            plays(match, pair.id) &&
            match.zone !== null &&
            (match.sets !== null || match.unreadable)
        )
      )
        problems.push({ kind: "pair-zone-has-results" });
      return problems;
    }
    case "edit-match": {
      const match = state.matches.find(m => m.id === change.id);
      const hasResult = match && (match.sets !== null || match.unreadable);
      if (
        match &&
        hasResult &&
        (match.categoryId !== change.categoryId ||
          match.stageId !== change.stageId ||
          match.zone !== change.zone)
      )
        return [{ kind: "result-moves", match }];
      return [];
    }
    case "delete-match": {
      const match = state.matches.find(m => m.id === change.id);
      return match && (match.sets !== null || match.unreadable)
        ? [{ kind: "result-deleted", match }]
        : [];
    }
    default:
      return [];
  }
}

/**
 * Every reason `change` cannot be saved: what the change itself may not
 * do, then the finish checks of `finishProblems` (with its pairs counted)
 * on the tournament as it would be after it. Stored sets that cannot be
 * read are named as such, so the admin knows which result to load again.
 * Empty when the change may be saved.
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
        // Unreadable: one malformed set, so it reads as invalid, not empty.
        sets: match.unreadable ? [null] : (match.sets ?? []),
        match,
      })),
    },
    scoringRule
  );
  return [
    ...changeRefusals(state, change),
    ...problems.map((problem): FinishedProblem => {
      if (problem.kind === "no-result" || problem.kind === "invalid-result") {
        const { match } = problem.match;
        return match.unreadable
          ? { kind: "unreadable-result", match }
          : { kind: problem.kind, match };
      }
      return problem;
    }),
  ];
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
    case "pair-category-in-use":
      return "Esta pareja ya juega partidos, así que no se puede cambiar de categoría.";
    case "pair-zone-has-results":
      return "Esta pareja ya tiene resultados en partidos de su zona, así que no se puede cambiar de zona.";
    case "result-moves":
      return `Este partido tiene resultado, así que no se puede cambiar su categoría, su etapa ni su zona: ${names.match(problem.match)}.`;
    case "result-deleted":
      return `Un partido con resultado no se borra: ${names.match(problem.match)}.`;
    case "no-pairs":
      return "El torneo quedaría sin parejas.";
    case "no-matches":
      return "El torneo quedaría sin partidos.";
    case "no-result":
      return `Un partido quedaría sin resultado: ${names.match(problem.match)}.`;
    case "invalid-result":
      return `El resultado no estaría completo: ${names.match(problem.match)}.`;
    case "unreadable-result":
      return `No se puede leer el resultado guardado de un partido: ${names.match(problem.match)}. Cargá su resultado de nuevo.`;
    case "no-final":
      return `${names.category(problem.categoria)} quedaría sin final.`;
    case "two-finals":
      return `${names.category(problem.categoria)} quedaría con más de una final.`;
  }
}

/** The title over the problems of a refused save. */
export function finishedRefusalTitle(count: number): string {
  const lead =
    "No se guardó nada. Con este cambio el torneo terminado no pasaría la revisión";
  return count === 1 ? `${lead}:` : `${lead} por estas ${count} cosas:`;
}
