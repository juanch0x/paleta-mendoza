import {
  describeFinishedProblem,
  finishedChangeProblems,
  type FinishedChange,
  type FinishedMatch,
  type FinishedProblem,
} from "../../domain/finished-tournament";
import { dayOf, dayShort, timeOf } from "../../domain/match-schedule";
import { forKind, scoringOfMatch } from "../../domain/tournament-kind";
import type { FinishScoring } from "../../domain/tournament-finish";
import { scoringRuleOf } from "../../domain/tournament-scoring";
import type {
  FinishedWrite,
  MatchAdminEntry,
  TournamentAdminRecord,
} from "../../data/repositories/types";
import { A_DEFINIR, matchWhere } from "./match-row";
import {
  defaultLog,
  errorKind,
  TOURNAMENT_FAILURES,
  kindOf,
  type PlayPageOptions,
} from "./tournaments";

// Every save on a finished tournament (issue 30) runs through here: the
// pairs, matches and results screens describe their change, this reads the
// tournament as the finish checks see it (one batch), checks it as it
// would be after the change, and either refuses the save with the problems
// in plain words or hands back the stamp the write must carry. The store
// writes only while that stamp still holds, so a correction saved in
// between (another tab) makes the write change nothing: check and write
// never race. A tournament that is not finished is not read at all.

/** An evento with a category whose stored scoring cannot be read. */
export const EVENTO_SCORING_UNREADABLE =
  "No pudimos leer la puntuación guardada de una categoría de este evento. Avisale a quien mantiene el sitio.";

/**
 * The scoring the finish checks read the results with (issues 25 and 30):
 * the tournament's one scoring for the federation, each category's for an
 * evento (`scoringOfMatch`, the one place that choice is made). `undefined`
 * when a stored scoring cannot be read: the tournament's, or any of the
 * evento's categories'.
 */
export function finishScoringOf(
  tournament: TournamentAdminRecord
): FinishScoring | undefined {
  if (tournament.kind !== "evento") {
    return tournament.scoring && scoringRuleOf(tournament.scoring);
  }
  const scorings = Object.values(tournament.categoryScorings ?? {});
  if (scorings.some(scoring => !scoring)) return undefined;
  return categoryId => {
    const scoring = scoringOfMatch(tournament, categoryId);
    return scoring && scoringRuleOf(scoring);
  };
}

/** Why the finish checks cannot run: a stored scoring cannot be read. */
export const scoringUnreadableOf = (tournament: TournamentAdminRecord) =>
  tournament.kind === "evento"
    ? EVENTO_SCORING_UNREADABLE
    : TOURNAMENT_FAILURES.scoringUnreadable;

/** What a save on a tournament may do next. */
export type FinishedCheck =
  /** Write, with this added to the write (empty unless finished). */
  | { ok: true; write: FinishedWrite }
  /** Refused: what would be wrong after the change, in plain words. */
  | { ok: false; problems: string[] }
  /** The tournament could not be read; nothing was written. */
  | { ok: false; failure: "load" };

/**
 * Checks `change` on `tournament` before it is written. Not finished: no
 * read, `{ ok: true, write: {} }`. Finished: the finish checks on the
 * tournament as it would be after the change.
 */
export async function checkFinishedChange(
  options: PlayPageOptions,
  tournament: TournamentAdminRecord,
  change: FinishedChange
): Promise<FinishedCheck> {
  if (tournament.status !== "finished") return { ok: true, write: {} };
  const log = options.log ?? defaultLog;
  // Either kind (issue 39 for eventos): the finish checks read each
  // match's result with its own scoring.
  const scoring = finishScoringOf(tournament);
  if (!scoring)
    return { ok: false, problems: [scoringUnreadableOf(tournament)] };

  let state: Awaited<ReturnType<typeof options.matches.finishedState>>;
  try {
    state = await options.matches.finishedState(tournament.slug);
  } catch (error) {
    log(
      `Tournaments admin: finished check of ${tournament.slug} failed (${errorKind(error)}).`
    );
    return { ok: false, failure: "load" };
  }
  // It was finished when this request read it; nothing leaves `finished`.
  if (!state) return { ok: false, failure: "load" };

  const problems = finishedChangeProblems(state, change, scoring);
  if (!problems.length)
    return { ok: true, write: { finishedStamp: state.stamp } };

  log(
    `Tournaments admin: correction to finished ${tournament.slug} refused (${change.kind}, ${problems.map(p => p.kind).join(", ")}).`
  );
  return {
    ok: false,
    problems: (await describeProblems(options, tournament.slug, problems)).map(
      problem => forKind(problem, kindOf(tournament))
    ),
  };
}

/**
 * The problems in plain words. Only a refused save pays for the names: the
 * categories, the stages and the matches (for their time and pairs).
 */
async function describeProblems(
  options: PlayPageOptions,
  slug: string,
  problems: FinishedProblem[]
): Promise<string[]> {
  let names: {
    categories: { id: string; name: string }[];
    stages: { id: string; name: string }[];
    entries: MatchAdminEntry[];
  };
  try {
    const [categories, stages, entries] = await Promise.all([
      options.pairs.categories(slug),
      options.matches.stages(),
      options.matches.list(slug),
    ]);
    names = { categories, stages, entries };
  } catch {
    // Still refused; the problems are named by their ids.
    names = { categories: [], stages: [], entries: [] };
  }
  const category = (id: string) =>
    names.categories.find(c => c.id === id)?.name ?? id;
  const match = (after: FinishedMatch) => {
    const entry = names.entries.find(e => e.id === after.id);
    const stage = names.stages.find(s => s.id === after.stageId);
    const day = dayOf(entry?.scheduledAt ?? null);
    const when = day ? `${dayShort(day)} ${timeOf(entry!.scheduledAt)}` : "";
    const where = [
      matchWhere(category(after.categoryId), stage, entry?.zone ?? null),
      when,
    ]
      .filter(Boolean)
      .join(" · ");
    if (!entry) return where;
    return `${where}, ${entry.sideA?.name ?? A_DEFINIR} contra ${entry.sideB?.name ?? A_DEFINIR}`;
  };
  return problems.map(problem =>
    describeFinishedProblem(problem, { category, match })
  );
}
