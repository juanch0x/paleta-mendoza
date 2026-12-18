import {
  describeFinishedProblem,
  finishedChangeProblems,
  type FinishedChange,
  type FinishedMatch,
  type FinishedProblem,
} from "../../domain/finished-tournament";
import { dayOf, dayShort, timeOf } from "../../domain/match-schedule";
import { scoringRuleOf } from "../../domain/tournament-scoring";
import type {
  FinishedWrite,
  MatchAdminEntry,
  TournamentAdminRecord,
} from "../../data/repositories/types";
import { tournamentLock } from "../access/permissions";
import { A_DEFINIR, matchWhere } from "./match-row";
import {
  defaultLog,
  errorKind,
  TOURNAMENT_FAILURES,
  type PlayPageOptions,
  kindOf,
} from "./tournaments";

// Every save on a finished tournament (issue 30) runs through here: the
// pairs, matches and results screens describe their change, this reads the
// tournament as the finish checks see it (one batch), checks it as it
// would be after the change, and either refuses the save with the problems
// in plain words or hands back the stamp the write must carry. The store
// writes only while that stamp still holds, so a correction saved in
// between (another tab) makes the write change nothing: check and write
// never race. A tournament that is not finished is not read at all.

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
  // A finished evento is not corrected yet (issue 39): the permissions
  // already refuse it; this keeps the write closed should one get here.
  const lock = tournamentLock(tournament, kindOf(tournament));
  if (tournament.kind === "evento" && lock)
    return { ok: false, problems: [lock] };
  const log = options.log ?? defaultLog;
  if (!tournament.scoring)
    return { ok: false, problems: [TOURNAMENT_FAILURES.scoringUnreadable] };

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

  const problems = finishedChangeProblems(
    state,
    change,
    scoringRuleOf(tournament.scoring)
  );
  if (!problems.length)
    return { ok: true, write: { finishedStamp: state.stamp } };

  log(
    `Tournaments admin: correction to finished ${tournament.slug} refused (${change.kind}, ${problems.map(p => p.kind).join(", ")}).`
  );
  return {
    ok: false,
    problems: await describeProblems(options, tournament.slug, problems),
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
