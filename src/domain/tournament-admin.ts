// A federation tournament as the admin lists it: its status in plain words
// and the list order. Pure, no database access.

/** A tournament's status (`tournaments.status`, src/db/schema.ts). */
export type TournamentStatus = "draft" | "in_progress" | "finished";

/** The status in plain words, as the admin reads it. */
export const TOURNAMENT_STATUS_LABELS: Record<TournamentStatus, string> = {
  draft: "Borrador",
  in_progress: "En curso",
  finished: "Terminado",
};

/** The list order of each status: the one in progress, drafts, finished. */
const STATUS_ORDER: Record<TournamentStatus, number> = {
  in_progress: 0,
  draft: 1,
  finished: 2,
};

/**
 * The admin's list order: the tournament in progress first, then the
 * drafts, then the finished ones; within a status, in the order given (the
 * repository lists the newest first).
 */
export function sortForAdmin<T extends { status: TournamentStatus }>(
  tournaments: readonly T[]
): T[] {
  return tournaments
    .map((tournament, index) => ({ tournament, index }))
    .sort(
      (a, b) =>
        STATUS_ORDER[a.tournament.status] - STATUS_ORDER[b.tournament.status] ||
        a.index - b.index
    )
    .map(({ tournament }) => tournament);
}
