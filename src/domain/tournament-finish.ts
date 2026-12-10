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

export type FinishCheckTournament = {
  /** Pairs count too: a category with pairs but no matches has no final. */
  parejas?: readonly { categoria: string }[];
  partidos: readonly FinishCheckMatch[];
};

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
  const categorias = new Set([
    ...(tournament.parejas ?? []).map(pareja => pareja.categoria),
    ...tournament.partidos.map(partido => partido.categoria),
  ]);
  const conFinal = new Set(
    tournament.partidos
      .filter(partido => partido.fase === "final")
      .map(partido => partido.categoria)
  );
  return [...categorias]
    .filter(categoria => !conFinal.has(categoria))
    .map(categoria => `la categoría ${categoria} no tiene final.`);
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
