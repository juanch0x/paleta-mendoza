/**
 * The finish checks: what a tournament must satisfy before it counts as
 * finished. Every match has a complete result under the tournament's
 * scoring, and every category has a final. Pure: phase 4 runs them when
 * the admin finishes a tournament or edits a finished one. They replace the
 * score and final rules of the archive validation, deleted with the archive
 * JSON (issue 17).
 */

import { parseSets, type ScoringRule } from "./parse-sets.js";

export type FinishCheckMatch = {
  id: string;
  categoria: string;
  fase: string;
  /** `[a, b]` points per set, as `matches.sets` stores them. */
  sets: readonly unknown[];
};

export type FinishCheckTournament<
  M extends FinishCheckMatch = FinishCheckMatch,
> = {
  /** Pairs count too: a category with pairs but no matches has no final. */
  parejas?: readonly { categoria: string }[];
  partidos: readonly M[];
};

/**
 * One reason a tournament cannot be finished, as data, so a screen can say
 * it in its own words and link to the fix: no pairs or no matches at all
 * (an empty tournament never finishes), a match with no result, a match
 * whose result is not a complete one under the scoring, a category
 * without a final, or a category with more than one final. Generic over the match, so a caller keeps its own facts
 * (a time, the pairs) on each problem.
 */
export type FinishProblem<M extends FinishCheckMatch = FinishCheckMatch> =
  | { kind: "no-pairs" }
  | { kind: "no-matches" }
  | { kind: "no-result"; match: M }
  | { kind: "invalid-result"; match: M }
  | { kind: "no-final"; categoria: string }
  | { kind: "two-finals"; categoria: string };

/**
 * The scoring a tournament's results are checked against: one rule for
 * every match (a federation tournament's), or one per category (an
 * evento's, by the category id; `undefined` reads every result of that
 * category as invalid).
 */
export type FinishScoring =
  | ScoringRule
  | ((categoria: string) => ScoringRule | undefined);

const ruleFor = (
  scoring: FinishScoring,
  categoria: string
): ScoringRule | undefined =>
  typeof scoring === "function" ? scoring(categoria) : scoring;

/**
 * Every reason the tournament cannot be finished, in this order: no pairs
 * (only when `parejas` is given), no matches, the matches without a
 * result, the matches with an invalid result, the categories without a
 * final, then the categories with more than one. Empty when it can be
 * finished.
 */
export function finishProblems<M extends FinishCheckMatch>(
  tournament: FinishCheckTournament<M>,
  scoringRule: FinishScoring
): FinishProblem<M>[] {
  const unscored = tournament.partidos.filter(
    partido => partido.sets.length === 0
  );
  const invalid = tournament.partidos.filter(partido => {
    const text = toScoreText(partido.sets);
    const rule = ruleFor(scoringRule, partido.categoria);
    return text === null || !rule || !parsesUnderRule(text, rule);
  });
  return [
    ...(tournament.parejas?.length === 0
      ? [{ kind: "no-pairs" as const }]
      : []),
    ...(tournament.partidos.length === 0
      ? [{ kind: "no-matches" as const }]
      : []),
    ...unscored.map(match => ({ kind: "no-result" as const, match })),
    // A match with no sets is reported once, as without a result.
    ...invalid
      .filter(match => match.sets.length > 0)
      .map(match => ({ kind: "invalid-result" as const, match })),
    ...categoriesWithoutFinal(tournament).map(categoria => ({
      kind: "no-final" as const,
      categoria,
    })),
    ...categoriesWithTwoFinals(tournament).map(categoria => ({
      kind: "two-finals" as const,
      categoria,
    })),
  ];
}

/** The categories, of the pairs or the matches, without a final match. */
function categoriesWithoutFinal(tournament: FinishCheckTournament): string[] {
  const categorias = new Set([
    ...(tournament.parejas ?? []).map(pareja => pareja.categoria),
    ...tournament.partidos.map(partido => partido.categoria),
  ]);
  const conFinal = new Set(
    tournament.partidos
      .filter(partido => partido.fase === "final")
      .map(partido => partido.categoria)
  );
  return [...categorias].filter(categoria => !conFinal.has(categoria));
}

/** The categories with more than one final match, in match order. */
function categoriesWithTwoFinals(tournament: FinishCheckTournament): string[] {
  const finals = new Map<string, number>();
  for (const partido of tournament.partidos)
    if (partido.fase === "final")
      finals.set(partido.categoria, (finals.get(partido.categoria) ?? 0) + 1);
  return [...finals].filter(([, count]) => count > 1).map(([c]) => c);
}

/** One problem per match with no sets at all. */
export function unscoredMatchProblems(
  tournament: FinishCheckTournament
): string[] {
  return tournament.partidos
    .filter(partido => partido.sets.length === 0)
    .map(
      partido =>
        `el partido ${partido.id} (${partido.categoria}, ${partido.fase}) está sin resultado.`
    );
}

/**
 * One problem per match whose sets are malformed or do not make a complete
 * result under `scoringRule` (a missing deciding set, a set short of its
 * target). A match with no sets is left to `unscoredMatchProblems`.
 */
export function invalidResultProblems(
  tournament: FinishCheckTournament,
  scoringRule: ScoringRule
): string[] {
  return tournament.partidos.flatMap(partido => {
    const text = toScoreText(partido.sets);
    return text !== null && parsesUnderRule(text, scoringRule)
      ? []
      : [`el partido ${partido.id} tiene un resultado inválido.`];
  });
}

/** One problem per category, of the pairs or the matches, without a final. */
export function categoriesWithoutFinalProblems(
  tournament: FinishCheckTournament
): string[] {
  return categoriesWithoutFinal(tournament).map(
    categoria => `la categoría ${categoria} no tiene final.`
  );
}

/** Every reason the tournament cannot be finished; empty when it can. */
export function findFinishProblems(
  tournament: FinishCheckTournament,
  scoringRule: ScoringRule
): string[] {
  return [
    ...unscoredMatchProblems(tournament),
    ...invalidResultProblems(tournament, scoringRule),
    ...categoriesWithoutFinalProblems(tournament),
  ];
}

/** Converts raw `[a, b]` sets to the `"a-b"` text form, or null when any set is malformed. */
function toScoreText(sets: readonly unknown[]): string | null {
  const parts: string[] = [];
  for (const set of sets) {
    if (
      !Array.isArray(set) ||
      set.length !== 2 ||
      !set.every(score => typeof score === "number")
    )
      return null;
    parts.push(`${set[0]}-${set[1]}`);
  }
  return parts.join(" ");
}

function parsesUnderRule(text: string, scoringRule: ScoringRule): boolean {
  try {
    parseSets(text, scoringRule);
    return true;
  } catch {
    return false;
  }
}
